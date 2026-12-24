import { randomBytes } from 'node:crypto';
import {
    BadRequestException,
    ConflictException,
    Injectable,
    NotFoundException,
    ServiceUnavailableException,
    UnauthorizedException,
    UnprocessableEntityException,
} from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import { readCustomerOrderEstimate } from '../billing/ready-preview.js';
import { queueCustomerOrderNotification } from '../notifications/order-notification.js';
import type {
    GuestAccessInput,
    SubmitGuestOrderInput,
} from './guest-orders.schemas.js';

function hasCode(error: unknown, code: string): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === code
    );
}

function newOrderRef(): string {
    return `FW-${randomBytes(12).toString('hex').toUpperCase()}`;
}

@Injectable()
export class GuestOrdersService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly passwords: PasswordHasher,
    ) { }

    async submit(input: SubmitGuestOrderInput) {
        const submittedAt = new Date();

        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const qr = await tx.qr_code.findUnique({
                        where: { token_hash: hashQrToken(input.qrToken) },
                        select: {
                            id: true,
                            qr_kind: true,
                            room_id: true,
                            revoked_at: true,
                        },
                    });
                    if (
                        !qr ||
                        qr.qr_kind !== 'ROOM' ||
                        !qr.room_id ||
                        qr.revoked_at
                    ) {
                        throw new UnauthorizedException('Invalid room QR');
                    }

                    const room = await tx.room.findUnique({
                        where: { id: qr.room_id },
                        select: {
                            id: true,
                            is_active: true,
                            assigned_room_boy_id: true,
                        },
                    });
                    if (!room?.is_active) {
                        throw new BadRequestException('Guest ordering unavailable');
                    }
                    if (!room.assigned_room_boy_id) {
                        throw new ServiceUnavailableException(
                            'Room intake staff is not configured',
                        );
                    }

                    const roomBoy = await tx.staff_user.findUnique({
                        where: { id: room.assigned_room_boy_id },
                        select: { role: true, is_active: true },
                    });
                    if (!roomBoy?.is_active || roomBoy.role !== 'ROOM_BOY') {
                        throw new ServiceUnavailableException(
                            'Room intake staff is not available',
                        );
                    }

                    const stay = await tx.guest_stay.findFirst({
                        where: {
                            room_id: room.id,
                            checked_out_at: null,
                            checked_in_at: { lte: submittedAt },
                        },
                        select: {
                            id: true,
                            customer_id: true,
                            customer: {
                                select: {
                                    customer_type: true,
                                    is_active: true,
                                },
                            },
                        },
                    });
                    if (
                        !stay ||
                        !stay.customer.is_active ||
                        stay.customer.customer_type !== 'GUEST'
                    ) {
                        throw new BadRequestException('Guest ordering unavailable');
                    }

                    const unresolved = await tx.laundry_order.findFirst({
                        where: {
                            guest_stay_id: stay.id,
                            status: {
                                in: ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'],
                            },
                            duplicate_override_by_staff_id: null,
                        },
                        select: { id: true },
                    });
                    if (unresolved) {
                        throw new ConflictException(
                            'This stay already has an unresolved order',
                        );
                    }

                    const tier = await tx.service_tier.findUnique({
                        where: { id: input.serviceTierId },
                        select: {
                            id: true,
                            is_active: true,
                            turnaround_hours: true,
                            surcharge_percent: true,
                        },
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
                    if (
                        items.length !== itemIds.length ||
                        services.length !== serviceIds.length
                    ) {
                        throw new UnprocessableEntityException(
                            'Active item and service types are required',
                        );
                    }

                    const pricedLines = [];
                    for (const requested of input.items) {
                        const rules = await tx.price_rule.findMany({
                            where: {
                                customer_type: 'GUEST',
                                corporate_account_id: null,
                                item_type_id: requested.itemTypeId,
                                service_type_id: requested.serviceTypeId,
                                effective_from: { lte: submittedAt },
                                OR: [
                                    { effective_until: null },
                                    { effective_until: { gt: submittedAt } },
                                ],
                            },
                            select: {
                                id: true,
                                unit_price_lkr: true,
                            },
                            take: 2,
                        });
                        if (rules.length !== 1) {
                            throw new UnprocessableEntityException(
                                'Exactly one current guest price is required per line',
                            );
                        }

                        pricedLines.push({
                            item_type_id: requested.itemTypeId,
                            service_type_id: requested.serviceTypeId,
                            declared_qty: requested.quantity,
                            price_rule_id: rules[0].id,
                            unit_price_lkr: rules[0].unit_price_lkr,
                        });
                    }

                    // Guest access uses the stay code. This random required SQL field
                    // does not grant access by itself and its raw value is discarded.
                    const trackingToken = randomBytes(32).toString('base64url');

                    const order = await tx.laundry_order.create({
                        data: {
                            order_ref: newOrderRef(),
                            customer_id: stay.customer_id,
                            guest_stay_id: stay.id,
                            qr_code_id: qr.id,
                            service_tier_id: tier.id,
                            ...(input.handlingNote ? { handling_note: input.handlingNote } : {}),
                            intake_staff_id: room.assigned_room_boy_id,
                            source: 'QR',
                            is_internal: false,
                            status: 'REQUESTED',
                            tracking_token_hash: hashQrToken(trackingToken),
                            tier_surcharge_percent: tier.surcharge_percent,
                            submitted_at: submittedAt,
                        },
                        select: {
                            id: true,
                            order_ref: true,
                            submitted_at: true,
                        },
                    });

                    await tx.order_item.createMany({
                        data: pricedLines.map((line) => ({
                            ...line,
                            order_id: order.id,
                        })),
                    });
                    await tx.order_status_event.create({
                        data: {
                            order_id: order.id,
                            from_status: null,
                            to_status: 'REQUESTED',
                            actor_type: 'CUSTOMER',
                        },
                    });
                    await tx.notification.create({
                        data: {
                            order_id: order.id,
                            event_name: 'ORDER_REQUESTED',
                            channel: 'IN_APP',
                            recipient: room.assigned_room_boy_id,
                            status: 'PENDING',
                        },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: null,
                            entity_name: 'laundry_order',
                            entity_id: order.id,
                            action: 'SUBMIT_GUEST_QR_ORDER',
                            details: {
                                customerId: stay.customer_id,
                                guestStayId: stay.id,
                                qrCodeId: qr.id,
                            },
                        },
                    });

                    return {
                        orderId: order.id,
                        orderRef: order.order_ref,
                        status: 'REQUESTED' as const,
                        submittedAt: order.submitted_at,
                        turnaroundHours: tier.turnaround_hours,
                        items: input.items,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            // The SQL partial unique index also protects against simultaneous
            // submissions for the same active stay.
            if (hasCode(error, 'P2002') || hasCode(error, 'P2034')) {
                throw new ConflictException(
                    'An unresolved order exists or submission changed; retry',
                );
            }
            throw error;
        }
    }

    private async activeAccess(input: GuestAccessInput) {
        const qr = await this.prisma.qr_code.findUnique({
            where: { token_hash: hashQrToken(input.qrToken) },
            select: {
                id: true,
                qr_kind: true,
                room_id: true,
                revoked_at: true,
            },
        });
        const validQr =
            qr?.qr_kind === 'ROOM' && qr.room_id && !qr.revoked_at;

        const stay = validQr
            ? await this.prisma.guest_stay.findFirst({
                where: {
                    room_id: qr.room_id!,
                    checked_out_at: null,
                    checked_in_at: { lte: new Date() },
                    room:{is_active:true},
                    customer:{is_active:true,customer_type:'GUEST'},
                },
                select: {
                    id: true,
                    room_id: true,
                    access_code_hash: true,
                },
            })
            : null;

        // An unknown stay gets the package's dummy hash check.
        const validCode = await this.passwords.verify(
            input.accessCode,
            stay?.access_code_hash,
        );
        if (!validQr || !stay || !validCode) {
            throw new UnauthorizedException('Invalid guest access');
        }

        return {
            stayId: stay.id,
            roomId: stay.room_id,
            accessCodeHash: stay.access_code_hash,
            qrId: qr.id,
        };
    }

    async history(input: GuestAccessInput) {
        const access = await this.activeAccess(input);

        const stillActive = await this.prisma.guest_stay.findFirst({
            where: {
                id: access.stayId,
                checked_out_at: null,
                access_code_hash: access.accessCodeHash,
                room:{is_active:true},
                customer:{is_active:true,customer_type:'GUEST'},
            },
            select: { id: true },
        });
        if (!stillActive) {
            throw new UnauthorizedException('Invalid guest access');
        }

        const orders = await this.prisma.laundry_order.findMany({
            where: { guest_stay_id: access.stayId },
            select: {
                id: true,
                handling_note: true,
                order_ref: true,
                status: true,
                submitted_at: true,
                received_at: true,
                due_at: true,
                completed_at: true,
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
                        declared_qty: true,
                        verified_qty: true,
                        unit_price_lkr: true,
                    },
                },
            },
            orderBy: { submitted_at: 'desc' },
        });

        return Promise.all(orders.map(async (order) => ({
            id: order.id,
            order_ref: order.order_ref,
            handling_note: order.handling_note,
            status: order.status,
            submitted_at: order.submitted_at,
            received_at: order.received_at,
            due_at: order.due_at,
            completed_at: order.completed_at,
            service_tier: order.service_tier,
            order_item: order.order_item.map((item) => ({
                item_type_id: item.item_type_id,
                service_type_id: item.service_type_id,
                item_type: item.item_type,
                service_type: item.service_type,
                declared_qty: item.declared_qty,
                verified_qty: item.verified_qty,
                unit_price_lkr: item.unit_price_lkr,
            })),
            ...(order.status==='READY'?{pricePreview:await readCustomerOrderEstimate(this.prisma,order)}:['REQUESTED','RECEIVED','PROCESSING'].includes(order.status)?{orderEstimate:await readCustomerOrderEstimate(this.prisma,order)}:{}),
            ...(order.status==='DELIVERED'?{folio:await this.prisma.folio_posting.findFirst({where:{guest_stay_id:access.stayId,invoice_folio_posting_invoice_idToinvoice:{invoice_line:{some:{order_id:order.id}}}},select:{status:true,amount_lkr:true}})}:{}),
        })));
    }

    async cancel(orderId: string, input: GuestAccessInput) {
        const access = await this.activeAccess(input);

        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const [qr, stay] = await Promise.all([
                        tx.qr_code.findUnique({
                            where: { id: access.qrId },
                            select: { room_id: true, revoked_at: true },
                        }),
                        tx.guest_stay.findUnique({
                            where: { id: access.stayId },
                            select: {
                                room_id: true,
                                checked_out_at: true,
                                access_code_hash: true,
                            },
                        }),
                    ]);
                    if (
                        !qr ||
                        qr.revoked_at ||
                        qr.room_id !== access.roomId ||
                        !stay ||
                        stay.checked_out_at ||
                        stay.room_id !== access.roomId ||
                        stay.access_code_hash !== access.accessCodeHash
                    ) {
                        throw new UnauthorizedException('Invalid guest access');
                    }

                    const order = await tx.laundry_order.findFirst({
                        where: {
                            id: orderId,
                            guest_stay_id: access.stayId,
                        },
                        select: {
                            id: true,
                            status: true,
                            intake_staff_id: true,
                        },
                    });
                    if (!order) throw new NotFoundException('Order not found');
                    if (order.status !== 'REQUESTED') {
                        throw new ConflictException(
                            'Only a requested order can be cancelled',
                        );
                    }

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            guest_stay_id: access.stayId,
                            status: 'REQUESTED',
                        },
                        data: { status: 'CANCELLED' },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'REQUESTED',
                            to_status: 'CANCELLED',
                            actor_type: 'CUSTOMER',
                        },
                    });
                    if (order.intake_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'ORDER_CANCELLED',
                                channel: 'IN_APP',
                                recipient: order.intake_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }
                    await queueCustomerOrderNotification(tx, orderId, 'CANCELLED');
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: null,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'CANCEL_GUEST_ORDER',
                            details: { guestStayId: access.stayId },
                        },
                    });

                    return { orderId, status: 'CANCELLED' as const };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            if (hasCode(error, 'P2034')) {
                throw new ConflictException('Order changed; retry');
            }
            throw error;
        }
    }
}
