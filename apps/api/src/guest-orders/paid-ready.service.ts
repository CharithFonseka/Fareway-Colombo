import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { readReadyEstimate } from '../billing/ready-preview.js';
import {
    queueCustomerOrderNotification,
} from '../notifications/order-notification.js';
import { isSupportedProcessingOrder } from './processing.service.js';

type PaidReadyItem = {
    verified_qty: number | null;
    is_free: boolean;
    unit_price_lkr: Prisma.Decimal;
    item_issue: { resolved_at: Date | null }[];
};

export function assertPaidReady(order: {
    received_at: Date | null;
    due_at: Date | null;
    order_item: PaidReadyItem[];
}): void {
    if (
        !order.received_at ||
        !order.due_at ||
        order.order_item.length === 0 ||
        order.order_item.some(
            (item) =>
                item.verified_qty === null ||
                (item.is_free && !item.unit_price_lkr.isZero()),
        ) ||
        !order.order_item.some((item) => (item.verified_qty ?? 0) > 0)
    ) {
        throw new ConflictException('Paid order intake is incomplete');
    }
    if (
        order.order_item.some((item) =>
            item.item_issue.some((issue) => issue.resolved_at === null),
        )
    ) {
        throw new ConflictException('Resolve every item issue before marking ready');
    }
}

function rethrowWriteConflict(error: unknown): never {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2034'
    ) {
        throw new ConflictException('Order changed; retry');
    }
    throw error;
}

@Injectable()
export class PaidReadyService {
    constructor(private readonly prisma: PrismaService) {}

    private async activeRole(db: Prisma.TransactionClient, actorId: string) {
        const actor = await db.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });
        if (!actor?.is_active) throw new ForbiddenException('Active staff required');
        return actor.role;
    }

    private loadOrder(db: Prisma.TransactionClient, orderId: string) {
        return db.laundry_order.findUnique({
            where: { id: orderId },
            select: {
                id: true,
                order_ref: true,
                status: true,
                source: true,
                guest_stay_id: true,
                is_internal: true,
                qr_code: { select: { qr_kind: true } },
                customer: { select: { customer_type: true } },
                intake_staff_id: true,
                processing_staff_id: true,
                received_at: true,
                due_at: true,
                tier_surcharge_percent: true,
                service_tier: {
                    select: { name: true, turnaround_hours: true },
                },
                order_item: {
                    select: {
                        id: true,
                        item_type_id: true,
                        service_type_id: true,
                        item_type: { select: { name: true } },
                        service_type: { select: { name: true } },
                        verified_qty: true,
                        unit_price_lkr: true,
                        is_free: true,
                        item_issue: { select: { resolved_at: true } },
                    },
                    orderBy: { id: 'asc' as const },
                },
            },
        });
    }

    async markReady(actor: StaffPrincipal, orderId: string) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    if ((await this.activeRole(tx, actor.id)) !== 'LAUNDRY_STAFF') {
                        throw new ForbiddenException('Laundry staff required');
                    }

                    const order = await this.loadOrder(tx, orderId);
                    if (
                        !order ||
                        !isSupportedProcessingOrder(order) ||
                        order.is_internal ||
                        order.processing_staff_id !== actor.id
                    ) {
                        throw new NotFoundException('Assigned paid order not found');
                    }
                    if (order.status !== 'PROCESSING') {
                        throw new ConflictException('Paid order is not processing');
                    }
                    assertPaidReady(order);
                    const preview = await readReadyEstimate(tx, order);

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'PROCESSING',
                            is_internal: false,
                            processing_staff_id: actor.id,
                        },
                        data: { status: 'READY' },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'PROCESSING',
                            to_status: 'READY',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await queueCustomerOrderNotification(tx, orderId, 'READY');
                    if (order.intake_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'ORDER_READY',
                                channel: 'IN_APP',
                                recipient: order.intake_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'MARK_PAID_ORDER_READY',
                            details: {
                                subtotalLkr: preview.subtotalLkr,
                                tierSurchargeLkr: preview.tierSurchargeLkr,
                            },
                        },
                    });

                    return {
                        orderId,
                        orderRef: order.order_ref,
                        status: 'READY' as const,
                        pricePreview: preview,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async preview(actor: StaffPrincipal, orderId: string) {
        const role = await this.activeRole(this.prisma, actor.id);
        const order = await this.loadOrder(this.prisma, orderId);
        if (!order || !isSupportedProcessingOrder(order) || order.is_internal) {
            throw new NotFoundException('Paid order not found');
        }
        if (
            role !== 'ADMIN' &&
            !(role === 'LAUNDRY_STAFF' && order.processing_staff_id === actor.id) &&
            !(
                (role === 'ROOM_BOY' || role === 'CASHIER') &&
                order.intake_staff_id === actor.id
            )
        ) {
            throw new NotFoundException('Paid order not found');
        }
        if (order.status !== 'READY') {
            throw new ConflictException('Price preview is available at READY');
        }

        return {
            orderId,
            orderRef: order.order_ref,
            status: 'READY' as const,
            pricePreview: await readReadyEstimate(this.prisma, order),
        };
    }
}
