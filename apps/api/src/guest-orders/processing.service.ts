import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { isSupportedOrder, supportedOrderWhere } from './order-channel.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { PhotoStorageService } from '../photos/photo-storage.service.js';
import type { issueSchema } from './staff-intake.schemas.js';
import type { z } from 'zod';
import {
    queueCustomerOrderNotification,
} from '../notifications/order-notification.js';
import type {
    AssignProcessingInput,
    ResolveIssueInput,
} from './processing.schemas.js';

type StartableOrder = {
    received_at: Date | null;
    due_at: Date | null;
    order_item: { verified_qty: number | null }[];
};

export function assertStartable(order: StartableOrder): void {
    if (
        !order.received_at ||
        !order.due_at ||
        order.order_item.length === 0 ||
        order.order_item.some((item) => item.verified_qty === null) ||
        !order.order_item.some((item) => (item.verified_qty ?? 0) > 0)
    ) {
        throw new ConflictException('Physical intake is incomplete');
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

export function isSupportedProcessingOrder(order: {
    source: string;
    guest_stay_id: string | null;
    is_internal: boolean;
    qr_code?: { qr_kind: string } | null;
    customer?: { customer_type: string } | null;
}): boolean {
    return isSupportedOrder(order);
}

@Injectable()
export class ProcessingService {
    constructor(private readonly prisma: PrismaService, private readonly photos: PhotoStorageService) {}

    async logIssue(actor: StaffPrincipal, orderId: string, itemId: string, input: z.infer<typeof issueSchema>) {
        try {
            return await this.prisma.$transaction(async tx => {
                const role = await this.requireProcessingRole(tx, actor.id);
                if (role !== 'LAUNDRY_STAFF') throw new ForbiddenException('Laundry staff required');
                const item = await tx.order_item.findFirst({
                    where: { id: itemId, order_id: orderId, laundry_order: { status: 'PROCESSING', processing_staff_id: actor.id } },
                    select: { id: true },
                });
                if (!item) throw new NotFoundException('Assigned processing item unavailable');
                if (input.photoObjectKey) await this.photos.assertUploaded(orderId, itemId, input.photoObjectKey);
                const issue = await tx.item_issue.create({ data: {
                    order_item_id: itemId, issue_type: input.type, note: input.note,
                    photo_object_key: input.photoObjectKey, reported_by_staff_id: actor.id,
                }, select: { id: true, issue_type: true, note: true, reported_at: true } });
                await tx.audit_event.create({ data: {
                    actor_staff_id: actor.id, entity_name: 'item_issue', entity_id: issue.id,
                    action: 'REPORT_PROCESSING_ITEM_ISSUE', details: { orderId, itemId, issueType: input.type },
                } });
                return issue;
            }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        } catch (error) { rethrowWriteConflict(error); }
    }

    private async requireProcessingRole(
        tx: Prisma.TransactionClient,
        actorId: string,
    ): Promise<'ADMIN' | 'LAUNDRY_STAFF'> {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });

        if (
            !staff?.is_active ||
            (staff.role !== 'ADMIN' && staff.role !== 'LAUNDRY_STAFF')
        ) {
            throw new ForbiddenException('Active processing staff required');
        }

        return staff.role;
    }

    async queue(actor: StaffPrincipal, status?: string) {
        const role = await this.requireProcessingRole(this.prisma, actor.id);
        if (
            status &&
            ![
                'RECEIVED',
                'PROCESSING',
                'READY',
                'DELIVERED',
                'COLLECTED',
                'ALL',
            ].includes(status)
        )
            throw new BadRequestException('Invalid status');

        return this.prisma.laundry_order.findMany({
            where: {
                OR: supportedOrderWhere,
                status:
                    status && status !== 'ALL'
                        ? status
                        : {
                              in:
                                  status === 'ALL'
                                      ? [
                                            'RECEIVED',
                                            'PROCESSING',
                                            'READY',
                                            'DELIVERED',
                                            'COLLECTED',
                                        ]
                                      : ['RECEIVED', 'PROCESSING'],
                          },
                ...(role === 'LAUNDRY_STAFF'
                    ? { processing_staff_id: actor.id }
                    : {}),
            },
            select: {
                id: true,
                order_ref: true,
                source: true,
                is_internal: true,
                customer: { select: { customer_type: true } },
                status: true,
                received_at: true,
                due_at: true,
                intake_staff_id: true,
                processing_staff_id: true,
                order_item: {
                    select: {
                        id: true,
                        item_type_id: true,
                        service_type_id: true,
                        verified_qty: true,
                        item_issue: {
                            select: {
                                id: true,
                                issue_type: true,
                                note: true,
                                photo_object_key: true,
                                resolution_note: true,
                                resolved_at: true,
                            },
                        },
                    },
                },
            },
            orderBy: { due_at: 'asc' },
            take: 100,
        });
    }

    async assign(
        actor: StaffPrincipal,
        orderId: string,
        input: AssignProcessingInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    if (
                        (await this.requireProcessingRole(tx, actor.id)) !==
                        'ADMIN'
                    ) {
                        throw new ForbiddenException('Admin required');
                    }

                    const assignee = await tx.staff_user.findUnique({
                        where: { id: input.staffId },
                        select: { role: true, is_active: true },
                    });
                    if (
                        !assignee?.is_active ||
                        assignee.role !== 'LAUNDRY_STAFF'
                    ) {
                        throw new NotFoundException(
                            'Active laundry staff not found',
                        );
                    }

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            source: true,
                            is_internal: true,
                            guest_stay_id: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                            status: true,
                            processing_staff_id: true,
                        },
                    });
                    if (!order || !isSupportedProcessingOrder(order)) {
                        throw new NotFoundException('Order not found');
                    }
                    if (
                        order.status !== 'RECEIVED' ||
                        order.processing_staff_id
                    ) {
                        throw new ConflictException(
                            'Order is not awaiting assignment',
                        );
                    }

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'RECEIVED',
                            processing_staff_id: null,
                        },
                        data: { processing_staff_id: input.staffId },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    await tx.notification.create({
                        data: {
                            order_id: orderId,
                            event_name: 'ORDER_ASSIGNED',
                            channel: 'IN_APP',
                            recipient: input.staffId,
                            status: 'PENDING',
                        },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'ASSIGN_PROCESSING_STAFF',
                            details: { processingStaffId: input.staffId },
                        },
                    });

                    return {
                        orderId,
                        status: 'RECEIVED' as const,
                        processingStaffId: input.staffId,
                    };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async start(actor: StaffPrincipal, orderId: string) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    if (
                        (await this.requireProcessingRole(tx, actor.id)) !==
                        'LAUNDRY_STAFF'
                    ) {
                        throw new ForbiddenException('Laundry staff required');
                    }

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            source: true,
                            is_internal: true,
                            guest_stay_id: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                            status: true,
                            intake_staff_id: true,
                            processing_staff_id: true,
                            received_at: true,
                            due_at: true,
                            order_item: {
                                select: { verified_qty: true },
                            },
                        },
                    });
                    if (
                        !order ||
                        !isSupportedProcessingOrder(order) ||
                        order.processing_staff_id !== actor.id
                    ) {
                        throw new NotFoundException('Assigned order not found');
                    }
                    if (order.status !== 'RECEIVED') {
                        throw new ConflictException(
                            'Order is no longer awaiting processing',
                        );
                    }
                    assertStartable(order);

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'RECEIVED',
                            processing_staff_id: actor.id,
                        },
                        data: { status: 'PROCESSING' },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'RECEIVED',
                            to_status: 'PROCESSING',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await queueCustomerOrderNotification(
                        tx,
                        orderId,
                        'PROCESSING',
                    );
                    if (order.intake_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'ORDER_PROCESSING',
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
                            action: 'START_ORDER_PROCESSING',
                            details: {},
                        },
                    });

                    return { orderId, status: 'PROCESSING' as const };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async resolveIssue(
        actor: StaffPrincipal,
        orderId: string,
        issueId: string,
        input: ResolveIssueInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    if (
                        (await this.requireProcessingRole(tx, actor.id)) !==
                        'LAUNDRY_STAFF'
                    ) {
                        throw new ForbiddenException('Laundry staff required');
                    }

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            source: true,
                            is_internal: true,
                            guest_stay_id: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                            status: true,
                            processing_staff_id: true,
                        },
                    });
                    if (
                        !order ||
                        !isSupportedProcessingOrder(order) ||
                        order.processing_staff_id !== actor.id
                    ) {
                        throw new NotFoundException('Assigned order not found');
                    }
                    if (order.status !== 'PROCESSING') {
                        throw new ConflictException(
                            'Issues can only be resolved during processing',
                        );
                    }

                    const issue = await tx.item_issue.findUnique({
                        where: { id: issueId },
                        select: {
                            id: true,
                            order_item_id: true,
                            resolved_at: true,
                            order_item: {
                                select: { order_id: true },
                            },
                        },
                    });
                    if (!issue || issue.order_item.order_id !== orderId) {
                        throw new NotFoundException('Issue not found');
                    }
                    if (issue.resolved_at) {
                        throw new ConflictException('Issue already resolved');
                    }

                    const resolvedAt = new Date();
                    const updated = await tx.item_issue.updateMany({
                        where: {
                            id: issueId,
                            order_item_id: issue.order_item_id,
                            resolved_at: null,
                        },
                        data: {
                            resolution_note: input.resolutionNote,
                            resolved_by_staff_id: actor.id,
                            resolved_at: resolvedAt,
                        },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Issue changed; retry');
                    }

                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'item_issue',
                            entity_id: issueId,
                            action: 'RESOLVE_ITEM_ISSUE',
                            details: {
                                orderId,
                                resolutionNote: input.resolutionNote,
                            },
                        },
                    });

                    return { issueId, orderId, resolvedAt };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async freeReturn(
        actor: StaffPrincipal,
        orderId: string,
        itemId: string,
        reason: string,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const role = await this.requireProcessingRole(tx, actor.id);
                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            status: true,
                            is_internal: true,
                            processing_staff_id: true,
                        },
                    });
                    if (
                        !order ||
                        order.is_internal ||
                        (role !== 'ADMIN' &&
                            order.processing_staff_id !== actor.id)
                    ) {
                        throw new NotFoundException(
                            'Assigned billable order not found',
                        );
                    }
                    if (!['RECEIVED', 'PROCESSING'].includes(order.status))
                        throw new ConflictException(
                            'Order must be received or processing',
                        );
                    const grant = await tx.staff_permission_grant.findFirst({
                        where: {
                            staff_user_id: actor.id,
                            permission_code: 'APPLY_DISCOUNTS',
                            revoked_at: null,
                        },
                        select: { id: true },
                    });
                    if (!grant)
                        throw new ForbiddenException(
                            'APPLY_DISCOUNTS permission required',
                        );
                    const item = await tx.order_item.findFirst({
                        where: { id: itemId, order_id: orderId },
                        select: {
                            id: true,
                            is_free: true,
                            unit_price_lkr: true,
                        },
                    });
                    if (!item)
                        throw new NotFoundException('Order item not found');
                    if (item.is_free)
                        throw new ConflictException('Item is already free');
                    const changed = await tx.order_item.updateMany({
                        where: {
                            id: itemId,
                            order_id: orderId,
                            is_free: false,
                        },
                        data: {
                            is_free: true,
                            unit_price_lkr: new Prisma.Decimal(0),
                        },
                    });
                    if (changed.count !== 1)
                        throw new ConflictException(
                            'Order item changed; retry',
                        );
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'order_item',
                            entity_id: itemId,
                            action: 'MARK_RETURN_WITHOUT_CHARGE',
                            details: {
                                orderId,
                                reason,
                                previousUnitPriceLkr:
                                    item.unit_price_lkr.toFixed(2),
                            },
                        },
                    });
                    return {
                        orderItemId: itemId,
                        isFree: true,
                        unitPriceLkr: '0.00',
                    };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}
