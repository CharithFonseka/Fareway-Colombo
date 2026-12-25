import { randomBytes } from 'node:crypto';
import {
    ConflictException,
    ForbiddenException,
    Injectable,
    UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type { CreateInternalOrderInput } from './internal-orders.schemas.js';

export function assertInternalCatalogActive(
    input: CreateInternalOrderInput,
    activeItemIds: Set<string>,
    activeServiceIds: Set<string>,
): void {
    if (
        input.items.some(
            (line) =>
                !activeItemIds.has(line.itemTypeId) ||
                !activeServiceIds.has(line.serviceTypeId),
        )
    ) {
        throw new UnprocessableEntityException(
            'Active item and service types are required',
        );
    }
}

function hasWriteConflict(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'P2002' || error.code === 'P2034')
    );
}

@Injectable()
export class InternalOrdersService {
    constructor(private readonly prisma: PrismaService) { }

    async create(actor: StaffPrincipal, input: CreateInternalOrderInput) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const staff = await tx.staff_user.findUnique({
                        where: { id: actor.id },
                        select: { role: true, is_active: true },
                    });
                    if (!staff?.is_active || staff.role !== 'CASHIER') {
                        throw new ForbiddenException('Active cashier required');
                    }

                    const tier = await tx.service_tier.findUnique({
                        where: { id: input.serviceTierId },
                        select: { id: true, is_active: true },
                    });
                    if (!tier?.is_active) {
                        throw new UnprocessableEntityException(
                            'Active service tier required',
                        );
                    }

                    const itemIds = [...new Set(input.items.map((x) => x.itemTypeId))];
                    const serviceIds = [
                        ...new Set(input.items.map((x) => x.serviceTypeId)),
                    ];
                    const [items, services] = await Promise.all([
                        tx.item_type.findMany({
                            where: { id: { in: itemIds }, is_active: true },
                            select: { id: true },
                        }),
                        tx.service_type.findMany({
                            where: { id: { in: serviceIds }, is_active: true },
                            select: { id: true },
                        }),
                    ]);

                    assertInternalCatalogActive(
                        input,
                        new Set(items.map((item) => item.id)),
                        new Set(services.map((service) => service.id)),
                    );

                    const submittedAt = new Date();

                    // The SQL requires a tracking hash. Internal orders have no
                    // customer tracking flow; the random raw value is discarded.
                    const order = await tx.laundry_order.create({
                        data: {
                            order_ref: `FW-${randomBytes(12).toString('hex').toUpperCase()}`,
                            service_tier_id: tier.id,
                            ...(input.handlingNote ? { handling_note: input.handlingNote } : {}),
                            submitted_by_staff_id: actor.id,
                            intake_staff_id: actor.id,
                            source: 'STAFF',
                            is_internal: true,
                            status: 'REQUESTED',
                            tracking_token_hash: hashQrToken(
                                randomBytes(32).toString('base64url'),
                            ),
                            tier_surcharge_percent: new Prisma.Decimal(0),
                            submitted_at: submittedAt,
                        },
                        select: {
                            id: true,
                            order_ref: true,
                            submitted_at: true,
                        },
                    });

                    await tx.order_item.createMany({
                        data: input.items.map((line) => ({
                            order_id: order.id,
                            item_type_id: line.itemTypeId,
                            service_type_id: line.serviceTypeId,
                            declared_qty: line.quantity,
                            unit_price_lkr: new Prisma.Decimal(0),
                            is_free: true,
                        })),
                    });

                    await tx.order_status_event.create({
                        data: {
                            order_id: order.id,
                            from_status: null,
                            to_status: 'REQUESTED',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await tx.notification.create({
                        data: {
                            order_id: order.id,
                            event_name: 'INTERNAL_ORDER_REQUESTED',
                            channel: 'IN_APP',
                            recipient: actor.id,
                            status: 'PENDING',
                        },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: order.id,
                            action: 'CREATE_INTERNAL_ORDER',
                            details: { itemLines: input.items.length },
                        },
                    });

                    return {
                        orderId: order.id,
                        orderRef: order.order_ref,
                        status: 'REQUESTED' as const,
                        submittedAt: order.submitted_at,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            if (hasWriteConflict(error)) {
                throw new ConflictException('Order changed or exists; retry');
            }
            throw error;
        }
    }
}