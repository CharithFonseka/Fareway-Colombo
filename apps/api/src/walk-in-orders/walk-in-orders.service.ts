import { randomBytes } from 'node:crypto';
import {
    BadRequestException,
    ConflictException,
    Injectable,
    ServiceUnavailableException,
    UnauthorizedException,
    UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import { readCustomerOrderEstimate } from '../billing/ready-preview.js';
import { createWalkInTracking } from '../notifications/tracking-link.js';
import { queueCustomerOrderNotification } from '../notifications/order-notification.js';
import type {
    SubmitWalkInOrderInput,
    TrackWalkInOrderInput,
} from './walk-in-orders.schemas.js';

export function normalizeWalkInMobile(value: string): string {
    const normalized = value.replace(/[\s().-]/g, '');

    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
        throw new BadRequestException(
            'Use an international mobile number beginning with +',
        );
    }

    return normalized;
}

export function requireOnePriceRule<T>(rules: T[]): T {
    if (rules.length !== 1) {
        throw new UnprocessableEntityException(
            'Exactly one current walk-in price is required per line',
        );
    }
    return rules[0];
}

function hasWriteConflict(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'P2002' || error.code === 'P2034')
    );
}

export function assertWalkInCancelable(
    order: {
        status: string;
        tracking_expires_at: Date | null;
    },
    now: Date,
): void {
    if (order.tracking_expires_at && order.tracking_expires_at <= now) {
        throw new UnauthorizedException('Invalid tracking token');
    }
    if (order.status !== 'REQUESTED') {
        throw new ConflictException(
            'Only a requested order can be cancelled',
        );
    }
}

@Injectable()
export class WalkInOrdersService {
    constructor(private readonly prisma: PrismaService) { }

    async submit(input: SubmitWalkInOrderInput) {
        const mobile = normalizeWalkInMobile(input.mobile);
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
                        qr.qr_kind !== 'COUNTER' ||
                        qr.room_id ||
                        qr.revoked_at
                    ) {
                        throw new UnauthorizedException('Invalid counter QR');
                    }

                    const cashiers = await tx.staff_user.findMany({
                        where: { role: 'CASHIER', is_active: true },
                        select: { id: true },
                    });
                    if (cashiers.length === 0) {
                        throw new ServiceUnavailableException(
                            'Counter intake staff is unavailable',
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
                                customer_type: 'WALK_IN',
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
                        const rule = requireOnePriceRule(rules);

                        pricedLines.push({
                            item_type_id: requested.itemTypeId,
                            service_type_id: requested.serviceTypeId,
                            declared_qty: requested.quantity,
                            price_rule_id: rule.id,
                            unit_price_lkr: rule.unit_price_lkr,
                        });
                    }

                    const existingCustomer = await tx.customer.findFirst({
                        where: {
                            customer_type: 'WALK_IN',
                            mobile,
                        },
                        select: { id: true, is_active: true },
                    });
                    if (existingCustomer && !existingCustomer.is_active) {
                        throw new ConflictException(
                            'This walk-in customer is inactive',
                        );
                    }

                    const customer =
                        existingCustomer ??
                        (await tx.customer.create({
                            data: {
                                customer_type: 'WALK_IN',
                                name: input.name,
                                mobile,
                            },
                            select: { id: true, is_active: true },
                        }));

                    const orderRef = `FW-${randomBytes(12).toString('hex').toUpperCase()}`;
                    const tracking = createWalkInTracking(orderRef);
                    const trackingToken = tracking.token;
                    const order = await tx.laundry_order.create({
                        data: {
                            order_ref: orderRef,
                            customer_id: customer.id,
                            qr_code_id: qr.id,
                            service_tier_id: tier.id,
                            ...(input.handlingNote ? { handling_note: input.handlingNote } : {}),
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
                    if (tracking.deliveryEnabled) await queueCustomerOrderNotification(tx, order.id, 'TRACKING_LINK');
                    await tx.notification.createMany({
                        data: cashiers.map((cashier) => ({
                            order_id: order.id,
                            event_name: 'WALK_IN_ORDER_REQUESTED',
                            channel: 'IN_APP',
                            recipient: cashier.id,
                            status: 'PENDING',
                        })),
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: null,
                            entity_name: 'laundry_order',
                            entity_id: order.id,
                            action: 'SUBMIT_WALK_IN_QR_ORDER',
                            details: {
                                customerId: customer.id,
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
                        trackingToken,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            if (hasWriteConflict(error)) {
                throw new ConflictException(
                    'Customer or order changed; retry submission',
                );
            }
            throw error;
        }
    }

    async track(input: TrackWalkInOrderInput) {
        const order = await this.prisma.laundry_order.findUnique({
            where: {
                tracking_token_hash: hashQrToken(input.trackingToken),
            },
            select: {
                id: true,
                order_ref: true,
                handling_note: true,
                source: true,
                is_internal: true,
                guest_stay_id: true,
                status: true,
                submitted_at: true,
                received_at: true,
                due_at: true,
                completed_at: true,
                tracking_expires_at: true,
                tier_surcharge_percent: true,
                service_tier: {
                    select: { name: true, turnaround_hours: true },
                },
                customer: {
                    select: { customer_type: true },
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
        });

        if (
            !order ||
            !['QR', 'STAFF'].includes(order.source) ||
            order.is_internal ||
            order.guest_stay_id ||
            order.customer?.customer_type !== 'WALK_IN' ||
            (order.tracking_expires_at &&
                order.tracking_expires_at <= new Date())
        ) {
            throw new UnauthorizedException('Invalid tracking token');
        }

        const invoice=order.status==='COLLECTED'?await this.prisma.invoice.findFirst({where:{invoice_type:'WALK_IN',invoice_line:{some:{order_id:order.id}}},select:{invoice_no:true,status:true,total_lkr:true,tax_lkr:true,invoice_adjustment:{select:{signed_amount_lkr:true}},payment:{where:{status:'SETTLED'},select:{amount_lkr:true}}}}):null;
        const payable=invoice?.invoice_adjustment.reduce((sum,row)=>sum.plus(row.signed_amount_lkr),invoice.total_lkr);
        const paid=invoice?.payment.reduce((sum,row)=>sum.plus(row.amount_lkr),new Prisma.Decimal(0));

        return {
            orderId: order.id,
            orderRef: order.order_ref,
            handlingNote: order.handling_note,
            status: order.status,
            submittedAt: order.submitted_at,
            receivedAt: order.received_at,
            dueAt: order.due_at,
            completedAt: order.completed_at,
            serviceTier: order.service_tier,
            items: order.order_item.map((item) => ({
                item_type_id: item.item_type_id,
                service_type_id: item.service_type_id,
                item_type: item.item_type,
                service_type: item.service_type,
                declared_qty: item.declared_qty,
                verified_qty: item.verified_qty,
            })),
            ...(order.status==='READY'?{pricePreview:await readCustomerOrderEstimate(this.prisma,order)}:['REQUESTED','RECEIVED','PROCESSING'].includes(order.status)?{orderEstimate:await readCustomerOrderEstimate(this.prisma,order)}:{}),
            ...(invoice&&payable&&paid?{receipt:{...invoice,payableLkr:payable.toFixed(2),paidLkr:paid.toFixed(2),outstandingLkr:payable.minus(paid).toFixed(2)}}:{}),
        };
    }

    async cancel(input: TrackWalkInOrderInput) {
        const tokenHash = hashQrToken(input.trackingToken);

        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const order = await tx.laundry_order.findUnique({
                        where: { tracking_token_hash: tokenHash },
                        select: {
                            id: true,
                            source: true,
                            is_internal: true,
                            guest_stay_id: true,
                            status: true,
                            tracking_expires_at: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                        },
                    });

                    if (
                        !order ||
                        !['QR', 'STAFF'].includes(order.source) ||
                        order.is_internal ||
                        order.guest_stay_id ||
                        (order.source === 'QR' && order.qr_code?.qr_kind !== 'COUNTER') ||
                        order.customer?.customer_type !== 'WALK_IN'
                    ) {
                        throw new UnauthorizedException('Invalid tracking token');
                    }

                    assertWalkInCancelable(order, new Date());

                    const updated = await tx.laundry_order.updateMany({
                        where: {
                            id: order.id,
                            tracking_token_hash: tokenHash,
                            status: 'REQUESTED',
                        },
                        data: { status: 'CANCELLED' },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: order.id,
                            from_status: 'REQUESTED',
                            to_status: 'CANCELLED',
                            actor_type: 'CUSTOMER',
                        },
                    });

                    const cashiers = await tx.staff_user.findMany({
                        where: { role: 'CASHIER', is_active: true },
                        select: { id: true },
                    });
                    if (cashiers.length > 0) {
                        await tx.notification.createMany({
                            data: cashiers.map((cashier) => ({
                                order_id: order.id,
                                event_name: 'WALK_IN_ORDER_CANCELLED',
                                channel: 'IN_APP',
                                recipient: cashier.id,
                                status: 'PENDING',
                            })),
                        });
                    }

                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: null,
                            entity_name: 'laundry_order',
                            entity_id: order.id,
                            action: 'CANCEL_WALK_IN_ORDER',
                            details: {},
                        },
                    });

                    return {
                        orderId: order.id,
                        status: 'CANCELLED' as const,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            if (hasWriteConflict(error)) {
                throw new ConflictException('Order changed; retry');
            }
            throw error;
        }
    }
}
