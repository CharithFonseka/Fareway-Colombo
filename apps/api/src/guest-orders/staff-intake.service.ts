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
import {
    queueCustomerOrderNotification,
} from '../notifications/order-notification.js';
import type { VerifyIntakeInput } from './staff-intake.schemas.js';
import { PhotoStorageService } from '../photos/photo-storage.service.js';

type ExistingItem = { id: string; declared_qty: number };

export function buildIntakePlan(
    existingItems: ExistingItem[],
    input: VerifyIntakeInput,
    receivedAt: Date,
    turnaroundHours: number,
) {
    const supplied = new Map(input.items.map((item) => [item.orderItemId, item]));

    if (
        supplied.size !== existingItems.length ||
        input.items.length !== existingItems.length
    ) {
        throw new BadRequestException('Every order item must be verified once');
    }

    const lines = existingItems.map((existing) => {
        const provided = supplied.get(existing.id);
        if (!provided) {
            throw new BadRequestException('Unknown or missing order item');
        }

        if (
            provided.verifiedQuantity !== existing.declared_qty &&
            !provided.correctionReason
        ) {
            throw new BadRequestException(
                'A count correction requires a reason',
            );
        }

        if (
            provided.verifiedQuantity < existing.declared_qty &&
            !provided.issues.some((issue) => issue.type === 'MISSING')
        ) {
            throw new BadRequestException(
                'A lower physical count requires a MISSING issue note',
            );
        }

        return {
            orderItemId: existing.id,
            declaredQuantity: existing.declared_qty,
            verifiedQuantity: provided.verifiedQuantity,
            correctionReason: provided.correctionReason,
            issues: provided.issues,
        };
    });

    if (!lines.some((line) => line.verifiedQuantity > 0)) {
        throw new BadRequestException(
            'An order with no physical items cannot be received',
        );
    }

    const dueTime = receivedAt.getTime() + turnaroundHours * 3_600_000;
    if (
        !Number.isSafeInteger(turnaroundHours) ||
        turnaroundHours <= 0 ||
        !Number.isFinite(dueTime) ||
        Math.abs(dueTime) > 8_640_000_000_000_000
    ) {
        throw new BadRequestException('Invalid tier turnaround time');
    }

    return { lines, dueAt: new Date(dueTime) };
}

function isSerializationConflict(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2034'
    );
}

export function isSupportedIntakeOrder(order: {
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
export class StaffIntakeService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly photoStorage: PhotoStorageService,
    ) {}

    private async requireIntakeStaff(
        tx: Prisma.TransactionClient,
        actorId: string,
    ): Promise<'ROOM_BOY' | 'CASHIER'> {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });

        if (
            !staff?.is_active ||
            (staff.role !== 'ROOM_BOY' && staff.role !== 'CASHIER')
        ) {
            throw new ForbiddenException('Active intake staff required');
        }

        return staff.role;
    }

    async queue(actor: StaffPrincipal) {
        const role = await this.requireIntakeStaff(this.prisma, actor.id);

        return this.prisma.laundry_order.findMany({
            where: {
                status: 'REQUESTED',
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
                ...(role === 'ROOM_BOY' ? { intake_staff_id: actor.id } : {}),
            },
            select: {
                id: true,
                order_ref: true,
                source: true,
                is_internal: true,
                guest_stay_id: true,
                customer: { select: { customer_type: true } },
                intake_staff_id: true,
                submitted_at: true,
                service_tier: {
                    select: { name: true, turnaround_hours: true },
                },
                order_item: {
                    select: {
                        id: true,
                        item_type_id: true,
                        service_type_id: true,
                        declared_qty: true,
                    },
                },
            },
            orderBy: { submitted_at: 'asc' },
        });
    }

    async detail(actor: StaffPrincipal, orderId: string) {
        const role = await this.requireIntakeStaff(this.prisma, actor.id);
        const order = await this.prisma.laundry_order.findUnique({
            where: { id: orderId },
            select: {
                id: true,
                order_ref: true,
                status: true,
                source: true,
                is_internal: true,
                guest_stay_id: true,
                intake_staff_id: true,
                qr_code: { select: { qr_kind: true } },
                customer: { select: { customer_type: true } },
                submitted_at: true,
                service_tier: {
                    select: { name: true, turnaround_hours: true },
                },
                order_item: {
                    select: {
                        id: true,
                        item_type_id: true,
                        service_type_id: true,
                        declared_qty: true,
                        verified_qty: true,
                    },
                },
            },
        });

        if (
            !order ||
            !isSupportedIntakeOrder(order) ||
            (role === 'ROOM_BOY' && order.intake_staff_id !== actor.id)
        ) {
            throw new NotFoundException('Order not found');
        }

        return order;
    }

    async receive(
        actor: StaffPrincipal,
        orderId: string,
        input: VerifyIntakeInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const role = await this.requireIntakeStaff(tx, actor.id);
                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            status: true,
                            source: true,
                            is_internal: true,
                            guest_stay_id: true,
                            intake_staff_id: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                            service_tier: {
                                select: { turnaround_hours: true },
                            },
                            order_item: {
                                select: { id: true, declared_qty: true },
                            },
                        },
                    });

                    if (
                        !order ||
                        !isSupportedIntakeOrder(order) ||
                        (role === 'ROOM_BOY' && order.intake_staff_id !== actor.id)
                    ) {
                        throw new NotFoundException('Order not found');
                    }
                    if (order.status !== 'REQUESTED') {
                        throw new ConflictException('Order is no longer awaiting intake');
                    }

                    const receivedAt = new Date();
                    const plan = buildIntakePlan(
                        order.order_item,
                        input,
                        receivedAt,
                        order.service_tier.turnaround_hours,
                    );

                    for (const line of plan.lines) {
                        for (const issue of line.issues) {
                            if (issue.photoObjectKey) {
                                await this.photoStorage.assertUploaded(
                                    orderId,
                                    line.orderItemId,
                                    issue.photoObjectKey,
                                );
                            }
                        }
                    }

                    // The conditional update locks the order and rejects a concurrent
                    // cancellation or second intake. Later failures roll back everything.
                    const changed = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'REQUESTED',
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
                            ...(role === 'ROOM_BOY'
                                ? { intake_staff_id: actor.id }
                                : {}),
                        },
                        data: {
                            status: 'RECEIVED',
                            received_at: receivedAt,
                            due_at: plan.dueAt,
                            intake_staff_id: actor.id,
                        },
                    });
                    if (changed.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    for (const line of plan.lines) {
                        const verified = await tx.order_item.updateMany({
                            where: {
                                id: line.orderItemId,
                                order_id: orderId,
                                verified_qty: null,
                            },
                            data: {
                                verified_qty: line.verifiedQuantity,
                                verified_by_staff_id: actor.id,
                                verified_at: receivedAt,
                            },
                        });
                        if (verified.count !== 1) {
                            throw new ConflictException('Order item changed; retry');
                        }

                        if (line.verifiedQuantity !== line.declaredQuantity) {
                            await tx.item_count_change.create({
                                data: {
                                    order_item_id: line.orderItemId,
                                    old_qty: line.declaredQuantity,
                                    new_qty: line.verifiedQuantity,
                                    reason: line.correctionReason!,
                                    changed_by_staff_id: actor.id,
                                },
                            });
                        }

                        if (line.issues.length > 0) {
                            await tx.item_issue.createMany({
                                data: line.issues.map((issue) => ({
                                    order_item_id: line.orderItemId,
                                    issue_type: issue.type,
                                    note: issue.note,
                                    photo_object_key: issue.photoObjectKey ?? null,
                                    reported_by_staff_id: actor.id,
                                })),
                            });
                        }
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'REQUESTED',
                            to_status: 'RECEIVED',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await queueCustomerOrderNotification(tx, orderId, 'RECEIVED');
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'VERIFY_GUEST_ORDER_INTAKE',
                            details: {
                                verifiedItems: plan.lines.length,
                                correctedItems: plan.lines.filter(
                                    (line) =>
                                        line.verifiedQuantity !== line.declaredQuantity,
                                ).length,
                                issues: plan.lines.reduce(
                                    (count, line) => count + line.issues.length,
                                    0,
                                ),
                            },
                        },
                    });

                    return {
                        orderId,
                        status: 'RECEIVED' as const,
                        receivedAt,
                        dueAt: plan.dueAt,
                        items: plan.lines.map((line) => ({
                            orderItemId: line.orderItemId,
                            verifiedQuantity: line.verifiedQuantity,
                        })),
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            if (isSerializationConflict(error)) {
                throw new ConflictException('Order changed; retry');
            }
            throw error;
        }
    }
}
