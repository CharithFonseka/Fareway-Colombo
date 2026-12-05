import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type { CollectInternalOrderInput } from './internal-completion.schemas.js';

type ReadyItem = {
    verified_qty: number | null;
    is_free: boolean;
    unit_price_lkr: { isZero(): boolean };
    item_issue: { resolved_at: Date | null }[];
};

export function assertInternalReady(
    order: {
        received_at: Date | null;
        due_at: Date | null;
        order_item: ReadyItem[];
    },
): void {
    if (
        !order.received_at ||
        !order.due_at ||
        order.order_item.length === 0 ||
        order.order_item.some(
            (item) =>
                item.verified_qty === null ||
                !item.is_free ||
                !item.unit_price_lkr.isZero(),
        ) ||
        !order.order_item.some((item) => (item.verified_qty ?? 0) > 0)
    ) {
        throw new ConflictException(
            'Internal order intake or free pricing is incomplete',
        );
    }

    if (
        order.order_item.some((item) =>
            item.item_issue.some((issue) => issue.resolved_at === null),
        )
    ) {
        throw new ConflictException(
            'Resolve every item issue before marking ready',
        );
    }
}

type HandoffItem = {
    id: string;
    verified_qty: number | null;
    handoff_qty: number | null;
};

export function planInternalHandoff(
    existingItems: HandoffItem[],
    input: CollectInternalOrderInput,
) {
    const supplied = new Map(input.items.map((item) => [item.orderItemId, item]));

    if (
        supplied.size !== existingItems.length ||
        input.items.length !== existingItems.length
    ) {
        throw new BadRequestException(
            'Every order item needs one final count',
        );
    }

    return existingItems.map((existing) => {
        const provided = supplied.get(existing.id);
        if (!provided) {
            throw new BadRequestException('Unknown or missing order item');
        }
        if (
            existing.verified_qty === null ||
            existing.handoff_qty !== null
        ) {
            throw new ConflictException('Item is not ready for handoff');
        }
        if (provided.handoffQuantity !== existing.verified_qty) {
            throw new ConflictException(
                'Final count differs from verified count',
            );
        }

        return {
            orderItemId: existing.id,
            handoffQuantity: provided.handoffQuantity,
        };
    });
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
export class InternalCompletionService {
    constructor(private readonly prisma: PrismaService) { }

    private async requireRole(
        tx: Prisma.TransactionClient,
        actorId: string,
        requiredRole: 'CASHIER' | 'LAUNDRY_STAFF',
    ): Promise<void> {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });
        if (!staff?.is_active || staff.role !== requiredRole) {
            throw new ForbiddenException(`Active ${requiredRole} required`);
        }
    }

    async ready(actor: StaffPrincipal, orderId: string) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireRole(tx, actor.id, 'LAUNDRY_STAFF');

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            source: true,
                            is_internal: true,
                            status: true,
                            intake_staff_id: true,
                            processing_staff_id: true,
                            received_at: true,
                            due_at: true,
                            order_item: {
                                select: {
                                    verified_qty: true,
                                    is_free: true,
                                    unit_price_lkr: true,
                                    item_issue: {
                                        select: { resolved_at: true },
                                    },
                                },
                            },
                        },
                    });

                    if (
                        !order ||
                        order.source !== 'STAFF' ||
                        !order.is_internal ||
                        order.processing_staff_id !== actor.id
                    ) {
                        throw new NotFoundException('Assigned internal order not found');
                    }
                    if (order.status !== 'PROCESSING') {
                        throw new ConflictException(
                            'Internal order is not processing',
                        );
                    }
                    assertInternalReady(order);

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            source: 'STAFF',
                            is_internal: true,
                            status: 'PROCESSING',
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
                    if (order.intake_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'INTERNAL_ORDER_READY',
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
                            action: 'MARK_INTERNAL_ORDER_READY',
                            details: {},
                        },
                    });

                    return { orderId, status: 'READY' as const };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async collect(
        actor: StaffPrincipal,
        orderId: string,
        input: CollectInternalOrderInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireRole(tx, actor.id, 'CASHIER');

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            source: true,
                            is_internal: true,
                            status: true,
                            processing_staff_id: true,
                            order_item: {
                                select: {
                                    id: true,
                                    verified_qty: true,
                                    handoff_qty: true,
                                },
                            },
                        },
                    });

                    if (
                        !order ||
                        order.source !== 'STAFF' ||
                        !order.is_internal
                    ) {
                        throw new NotFoundException('Internal order not found');
                    }
                    if (order.status !== 'READY') {
                        throw new ConflictException('Internal order is not ready');
                    }

                    const handoff = planInternalHandoff(order.order_item, input);
                    const completedAt = new Date();

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            source: 'STAFF',
                            is_internal: true,
                            status: 'READY',
                        },
                        data: {
                            status: 'COLLECTED',
                            completed_at: completedAt,
                        },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    for (const item of handoff) {
                        const checked = await tx.order_item.updateMany({
                            where: {
                                id: item.orderItemId,
                                order_id: orderId,
                                handoff_qty: null,
                            },
                            data: {
                                handoff_qty: item.handoffQuantity,
                                handoff_checked_by_staff_id: actor.id,
                                handoff_checked_at: completedAt,
                            },
                        });
                        if (checked.count !== 1) {
                            throw new ConflictException('Item changed; retry');
                        }
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'READY',
                            to_status: 'COLLECTED',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    if (order.processing_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'INTERNAL_ORDER_COLLECTED',
                                channel: 'IN_APP',
                                recipient: order.processing_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'COLLECT_INTERNAL_ORDER',
                            details: { checkedItems: handoff.length },
                        },
                    });

                    return {
                        orderId,
                        status: 'COLLECTED' as const,
                        completedAt,
                        items: handoff,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}