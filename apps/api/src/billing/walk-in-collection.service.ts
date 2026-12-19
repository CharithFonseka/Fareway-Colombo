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
import { colomboBusinessDate } from './business-date.js';
import { calculateFinalInvoice } from './final-invoice.js';
import { requireHighValueApproval } from './approval-gate.js';
import { newInvoiceNo } from './invoice-number.js';
import { planPaidHandoff } from './paid-handoff.plan.js';
import type { WalkInCollectionInput } from './walk-in-collection.schemas.js';

function rethrowWriteConflict(error: unknown): never {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'P2002' || error.code === 'P2034')
    ) {
        throw new ConflictException('Collection changed; retry');
    }
    throw error;
}

@Injectable()
export class WalkInCollectionService {
    constructor(private readonly prisma: PrismaService) {}

    async collect(
        actor: StaffPrincipal,
        orderId: string,
        input: WalkInCollectionInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const cashier = await tx.staff_user.findUnique({
                        where: { id: actor.id },
                        select: { role: true, is_active: true },
                    });
                    if (!cashier?.is_active || cashier.role !== 'CASHIER') {
                        throw new ForbiddenException('Active cashier required');
                    }

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            order_ref: true,
                            status: true,
                            source: true,
                            is_internal: true,
                            customer_id: true,
                            guest_stay_id: true,
                            qr_code: { select: { qr_kind: true } },
                            customer: { select: { customer_type: true } },
                            processing_staff_id: true,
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
                                    handoff_qty: true,
                                    unit_price_lkr: true,
                                    is_free: true,
                                },
                                orderBy: { id: 'asc' },
                            },
                        },
                    });
                    if (
                        !order ||
                        order.is_internal ||
                        order.guest_stay_id ||
                        !order.customer_id ||
                        order.customer?.customer_type !== 'WALK_IN' ||
                        !(
                            (order.source === 'QR' && order.qr_code?.qr_kind === 'COUNTER') ||
                            order.source === 'STAFF'
                        )
                    ) {
                        throw new NotFoundException('Walk-in order not found');
                    }
                    if (order.status !== 'READY') {
                        throw new ConflictException('Walk-in order is not ready');
                    }

                    const handoff = planPaidHandoff(order.order_item, input);
                    if (order.order_item.some(
                        (item) => item.is_free && !item.unit_price_lkr.isZero(),
                    )) {
                        throw new ConflictException('Free item pricing is inconsistent');
                    }

                    const completedAt = new Date();
                    const businessDate = colomboBusinessDate(completedAt);
                    const close = await tx.day_end_close.findUnique({
                        where: { business_date: businessDate },
                        select: { id: true, status: true },
                    });
                    if (close?.status === 'CLOSED') {
                        throw new ConflictException('Business date is already closed');
                    }
                    const tax = await tx.tax_rate.findFirst({
                        where: { effective_from: { lte: completedAt } },
                        orderBy: { effective_from: 'desc' },
                        select: { id: true, percent: true },
                    });
                    if (!tax) {
                        throw new ConflictException('An effective Admin tax rate is required');
                    }
                    const existingInvoiceLine = await tx.invoice_line.findFirst({
                        where: { order_id: orderId },
                        select: { id: true },
                    });
                    if (existingInvoiceLine) {
                        throw new ConflictException('Order already has invoice lines');
                    }
                    const calculated = calculateFinalInvoice(order, tax.percent);
                    const approval = await requireHighValueApproval(
                        tx,
                        orderId,
                        calculated.totalLkr,
                        tax.id,
                    );
                    let discount = new Prisma.Decimal(0);
                    let couponId: string | null = null;
                    if (input.discount) {
                        const grant = await tx.staff_permission_grant.findFirst({ where: { staff_user_id: actor.id, permission_code: 'APPLY_DISCOUNTS', revoked_at: null }, select: { id: true } });
                        if (!grant) throw new ForbiddenException('APPLY_DISCOUNTS permission required');
                        if (!calculated.totalLkr.eq(input.discount.expectedPayableLkr)) throw new ConflictException('Invoice amount changed; reload');
                        if (input.discount.type === 'MANUAL_DISCOUNT') discount = new Prisma.Decimal(input.discount.amountLkr);
                        else {
                            const coupon = await tx.coupon.findUnique({ where: { code: input.discount.couponCode }, include: { invoice_adjustment: { select: { id: true } } } });
                            if (!coupon?.is_active || coupon.valid_from > completedAt || coupon.valid_until <= completedAt || coupon.invoice_adjustment) throw new ConflictException('Coupon unavailable');
                            couponId = coupon.id;
                            discount = coupon.discount_type === 'FIXED' ? coupon.discount_value : calculated.totalLkr.times(coupon.discount_value).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
                        }
                        if (discount.lte(0) || discount.gt(calculated.totalLkr)) throw new ConflictException('Invalid discount amount');
                    }
                    const payable = calculated.totalLkr.minus(discount);
                    const payments = input.payments?.map(payment => ({ ...payment, amount: new Prisma.Decimal(payment.amountLkr) })) ?? (input.payment ? [{ ...input.payment, amount: payable }] : []);
                    const paymentTotal = payments.reduce((sum, payment) => sum.plus(payment.amount), new Prisma.Decimal(0));
                    if (payments.some(payment => payment.amount.lte(0)) || !paymentTotal.eq(payable)) throw new ConflictException('Confirmed payments must equal the payable amount');

                    const changed = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'READY',
                            is_internal: false,
                            guest_stay_id: null,
                            customer_id: order.customer_id,
                        },
                        data: { status: 'COLLECTED', completed_at: completedAt },
                    });
                    if (changed.count !== 1) {
                        throw new ConflictException('Order changed; retry');
                    }
                    for (const item of handoff) {
                        const checked = await tx.order_item.updateMany({
                            where: {
                                id: item.orderItemId,
                                order_id: orderId,
                                verified_qty: item.handoffQuantity,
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

                    const invoice = await tx.invoice.create({
                        data: {
                            invoice_no: newInvoiceNo(),
                            customer_id: order.customer_id,
                            tax_rate_id: tax.id,
                            tax_percent: tax.percent,
                            invoice_type: 'WALK_IN',
                            subtotal_lkr: calculated.subtotalLkr,
                            tax_lkr: calculated.taxLkr,
                            total_lkr: calculated.totalLkr,
                            status: 'PAID',
                            approved_by_staff_id: approval?.approvedByStaffId,
                            approved_at: approval?.approvedAt,
                            issued_at: completedAt,
                        },
                        select: { id: true, invoice_no: true },
                    });
                    await tx.invoice_line.createMany({
                        data: calculated.lines.map((line) => ({
                            invoice_id: invoice.id,
                            order_id: orderId,
                            order_item_id: line.orderItemId,
                            line_type: line.lineType,
                            description: line.description,
                            quantity: line.quantity,
                            unit_price_lkr: line.unitPriceLkr,
                            source_amount_lkr: line.sourceAmountLkr,
                            amount_lkr: line.amountLkr,
                        })),
                    });
                    if (input.discount) {
                        const adjustment = await tx.invoice_adjustment.create({ data: {
                            invoice_id: invoice.id, coupon_id: couponId, adjustment_type: input.discount.type,
                            signed_amount_lkr: discount.negated(), reason: input.discount.reason, authorized_by_staff_id: actor.id,
                        } });
                        await tx.audit_event.create({ data: { actor_staff_id: actor.id, entity_name: 'invoice_adjustment', entity_id: adjustment.id, action: 'APPLY_INVOICE_DISCOUNT', details: { invoiceId: invoice.id, discountLkr: discount.toFixed(2) } } });
                    }
                    const paymentIds: string[] = [];
                    for (const supplied of payments) {
                        const payment = await tx.payment.create({
                            data: {
                                invoice_id: invoice.id,
                                received_by_staff_id: actor.id,
                                day_end_close_id: close?.id,
                                method: supplied.method,
                                status: 'SETTLED',
                                amount_lkr: supplied.amount,
                                card_last4: supplied.method === 'CARD'
                                    ? supplied.cardLast4 : null,
                                bank_reference: supplied.method === 'BANK_TRANSFER'
                                    ? supplied.bankReference : null,
                                business_date: businessDate,
                                recorded_at: completedAt,
                            },
                            select: { id: true },
                        });
                        paymentIds.push(payment.id);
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
                    await queueCustomerOrderNotification(tx, orderId, 'COLLECTED');
                    await queueCustomerOrderNotification(tx, orderId, 'INVOICE_GENERATED');
                    if (order.processing_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'WALK_IN_ORDER_COLLECTED',
                                channel: 'IN_APP',
                                recipient: order.processing_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'invoice',
                            entity_id: invoice.id,
                            action: 'COLLECT_WALK_IN_ORDER_AND_PAYMENT',
                            details: {
                                orderId,
                                taxRateId: tax.id,
                                paymentIds,
                                paymentMethod: input.payment?.method ?? null,
                                businessDate: businessDate.toISOString().slice(0, 10),
                                checkedItems: handoff.length,
                            },
                        },
                    });

                    return {
                        orderId,
                        orderRef: order.order_ref,
                        status: 'COLLECTED' as const,
                        completedAt,
                        invoiceId: invoice.id,
                        invoiceNo: invoice.invoice_no,
                        subtotalLkr: calculated.subtotalLkr.toFixed(2),
                        taxLkr: calculated.taxLkr.toFixed(2),
                        totalLkr: calculated.totalLkr.toFixed(2),
                        payableLkr: payable.toFixed(2),
                        discountLkr: discount.toFixed(2),
                        paymentId: paymentIds[0] ?? null,
                        paymentIds,
                        paymentStatus: 'PAID' as const,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}
