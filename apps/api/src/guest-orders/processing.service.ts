import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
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
    return (
        (order.source === 'QR' &&
            !!order.guest_stay_id &&
            !order.is_internal) ||
        (order.source === 'STAFF' && order.is_internal) ||
        (order.source === 'QR' &&
            !order.guest_stay_id &&
            !order.is_internal &&
            order.qr_code?.qr_kind === 'COUNTER' &&
            order.customer?.customer_type === 'WALK_IN') ||
        (order.source === 'STAFF' &&
            !order.guest_stay_id &&
            !order.is_internal &&
            order.customer?.customer_type === 'CORPORATE')
    );
}

@Injectable()
export class ProcessingService {
    constructor(private readonly prisma: PrismaService) { }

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

    async queue(actor: StaffPrincipal) {
        const role = await this.requireProcessingRole(this.prisma, actor.id);

        return this.prisma.laundry_order.findMany({
            where: {
                OR: [
                    {
                        source: 'QR',
                        guest_stay_id: { not: null },
                        is_internal: false,
                    },
                    {
                        source: 'STAFF',
                        is_internal: true,
                    },
                    {
                        source: 'QR',
                        guest_stay_id: null,
                        is_internal: false,
                        qr_code: { is: { qr_kind: 'COUNTER' } },
                        customer: { is: { customer_type: 'WALK_IN' } },
                    },
                    {
                        source: 'STAFF',
                        guest_stay_id: null,
                        is_internal: false,
                        customer: { is: { customer_type: 'CORPORATE' } },
                    },
                ],
                status: { in: ['RECEIVED', 'PROCESSING'] },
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
                        (await this.requireProcessingRole(tx, actor.id)) !== 'ADMIN'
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
                        throw new NotFoundException('Active laundry staff not found');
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
                    if (
                        !order ||
                        !isSupportedProcessingOrder(order)
                    ) {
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
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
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
                    await queueCustomerOrderNotification(tx, orderId, 'PROCESSING');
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
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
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
                            details: { orderId, resolutionNote: input.resolutionNote },
                        },
                    });

                    return { issueId, orderId, resolvedAt };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}
