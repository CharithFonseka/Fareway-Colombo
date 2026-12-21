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
import { colomboBusinessDate } from './business-date.js';
import type {
    CreateCouponInput,
    ApplyDiscountInput,
    AdjustInvoiceInput,
} from './discount.schemas.js';

@Injectable()
export class DiscountService {
    constructor(private readonly prisma: PrismaService) { }

    private async transaction<T>(
        work: (tx: Prisma.TransactionClient) => Promise<T>,
    ): Promise<T> {
        try {
            return await this.prisma.$transaction(work, {
                isolationLevel:
                    Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch (error) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                ['P2002', 'P2034'].includes(String(error.code))
            ) {
                throw new ConflictException(
                    'Discount or coupon changed; reload and retry',
                );
            }
            throw error;
        }
    }

    private async requirePermission(
        tx: Prisma.TransactionClient,
        actorId: string,
        adminOnly: boolean,
        permission: 'APPLY_DISCOUNTS' | 'ADJUST_INVOICES' =
            'APPLY_DISCOUNTS',
    ) {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });

        if (
            !staff?.is_active ||
            !['ADMIN', 'CASHIER'].includes(staff.role) ||
            (adminOnly && staff.role !== 'ADMIN')
        ) {
            throw new ForbiddenException(
                'Authorized billing staff required',
            );
        }

        const grant = await tx.staff_permission_grant.findFirst({
            where: {
                staff_user_id: actorId,
                permission_code: permission,
                revoked_at: null,
            },
            select: { id: true },
        });

        if (!grant) {
            throw new ForbiddenException(
                `${permission} permission required`,
            );
        }
    }

    async createCoupon(
        actor: StaffPrincipal,
        input: CreateCouponInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requirePermission(tx, actor.id, true);

            const value = new Prisma.Decimal(input.discountValue);
            const validFrom = new Date(input.validFrom);
            const validUntil = new Date(input.validUntil);

            if (
                value.lte(0) ||
                (input.discountType === 'PERCENT' && value.gt(100))
            ) {
                throw new BadRequestException(
                    'Invalid discount value',
                );
            }

            if (validUntil <= validFrom) {
                throw new BadRequestException(
                    'Invalid coupon validity period',
                );
            }

            const coupon = await tx.coupon.create({
                data: {
                    code: input.code,
                    discount_type: input.discountType,
                    discount_value: value,
                    valid_from: validFrom,
                    valid_until: validUntil,
                },
            });

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'coupon',
                    entity_id: coupon.id,
                    action: 'CREATE_COUPON',
                    details: {
                        code: coupon.code,
                        discountType: input.discountType,
                        discountValue: value.toFixed(2),
                    },
                },
            });

            return coupon;
        });
    }

    async listCoupons(actor: StaffPrincipal) {
        const staff = await this.prisma.staff_user.findUnique({ where: { id: actor.id }, select: { role: true, is_active: true } });
        if (!staff?.is_active || staff.role !== 'ADMIN') throw new ForbiddenException('Active Admin required');
        return this.prisma.coupon.findMany({
            orderBy: { valid_from: 'desc' },
            select: { id: true, code: true, discount_type: true, discount_value: true, valid_from: true, valid_until: true, is_active: true,
                invoice_adjustment: { select: { invoice_id: true } } },
        });
    }

    async applyDiscount(
        actor: StaffPrincipal,
        invoiceId: string,
        input: ApplyDiscountInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requirePermission(tx, actor.id, false);

            const invoice = await tx.invoice.findUnique({
                where: { id: invoiceId },
                select: {
                    id: true,
                    invoice_type: true,
                    total_lkr: true,
                    status: true,
                    invoice_adjustment: {
                        select: { signed_amount_lkr: true },
                    },
                    payment: {
                        where: { status: 'SETTLED' },
                        select: { amount_lkr: true },
                    },
                },
            });

            if (!invoice) {
                throw new NotFoundException('Invoice not found');
            }

            if (!['ISSUED', 'PART_PAID'].includes(invoice.status)) {
                throw new ConflictException(
                    'Invoice is unavailable for discounts',
                );
            }

            if (!['GUEST', 'CORPORATE'].includes(invoice.invoice_type)) {
                throw new ConflictException(
                    'Discounts at walk-in collection require a separate flow',
                );
            }

            const now = new Date();

            const dayEnd = await tx.day_end_close.findUnique({
                where: {
                    business_date: colomboBusinessDate(now),
                },
                select: { status: true },
            });

            if (dayEnd?.status === 'CLOSED') {
                throw new ConflictException(
                    'Business date is already closed',
                );
            }

            const payable = invoice.invoice_adjustment.reduce(
                (sum, adjustment) =>
                    sum.plus(adjustment.signed_amount_lkr),
                invoice.total_lkr,
            );

            const paid = invoice.payment.reduce(
                (sum, payment) => sum.plus(payment.amount_lkr),
                new Prisma.Decimal(0),
            );

            if (!payable.eq(input.expectedPayableLkr)) {
                throw new ConflictException(
                    'Invoice balance changed; reload invoice',
                );
            }

            let discount: Prisma.Decimal;
            let couponId: string | null = null;

            if (input.type === 'MANUAL_DISCOUNT') {
                discount = new Prisma.Decimal(input.amountLkr);
            } else {
                const coupon = await tx.coupon.findUnique({
                    where: { code: input.couponCode },
                    include: {
                        invoice_adjustment: {
                            select: { id: true },
                        },
                    },
                });

                if (
                    !coupon ||
                    !coupon.is_active ||
                    coupon.valid_from > now ||
                    coupon.valid_until <= now ||
                    coupon.invoice_adjustment
                ) {
                    throw new ConflictException(
                        'Coupon is invalid, expired or already used',
                    );
                }

                couponId = coupon.id;

                discount = coupon.discount_type === 'FIXED'
                    ? coupon.discount_value
                    : payable
                        .times(coupon.discount_value)
                        .div(100)
                        .toDecimalPlaces(
                            2,
                            Prisma.Decimal.ROUND_HALF_UP,
                        );
            }

            const outstanding = payable.minus(paid);

            if (discount.lte(0) || discount.gt(outstanding)) {
                throw new ConflictException(
                    'Discount exceeds the outstanding balance',
                );
            }

            const newPayable = payable.minus(discount);
            const newOutstanding = newPayable.minus(paid);

            if (invoice.invoice_type === 'GUEST') {
                const folio = await tx.folio_posting.findUnique({
                    where: { invoice_id: invoiceId },
                    select: {
                        id: true,
                        status: true,
                        method: true,
                    },
                });

                if (
                    !folio ||
                    folio.method !== 'MANUAL' ||
                    folio.status !== 'PENDING'
                ) {
                    throw new ConflictException(
                        'Guest folio must be awaiting manual posting',
                    );
                }

                const changed = await tx.folio_posting.updateMany({
                    where: {
                        id: folio.id,
                        status: 'PENDING',
                    },
                    data: { amount_lkr: newPayable },
                });

                if (changed.count !== 1) {
                    throw new ConflictException('Folio changed; retry');
                }
            }

            const adjustment = await tx.invoice_adjustment.create({
                data: {
                    invoice_id: invoiceId,
                    coupon_id: couponId,
                    adjustment_type: input.type,
                    signed_amount_lkr: discount.negated(),
                    reason: input.reason,
                    authorized_by_staff_id: actor.id,
                },
            });

            const status =
                invoice.invoice_type === 'CORPORATE' &&
                    newOutstanding.isZero()
                    ? 'PAID'
                    : invoice.status;

            const changed = await tx.invoice.updateMany({
                where: {
                    id: invoiceId,
                    status: invoice.status,
                },
                data: { status },
            });

            if (changed.count !== 1) {
                throw new ConflictException('Invoice changed; retry');
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'invoice_adjustment',
                    entity_id: adjustment.id,
                    action: 'APPLY_INVOICE_DISCOUNT',
                    details: {
                        invoiceId,
                        couponId,
                        discountLkr: discount.toFixed(2),
                        payableLkr: newPayable.toFixed(2),
                        reason: input.reason,
                    },
                },
            });

            return {
                invoiceId,
                adjustmentId: adjustment.id,
                discountLkr: discount.toFixed(2),
                payableLkr: newPayable.toFixed(2),
                outstandingLkr: newOutstanding.toFixed(2),
                status,
            };
        });
    }

    async adjustInvoice(
        actor: StaffPrincipal,
        invoiceId: string,
        input: AdjustInvoiceInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requirePermission(
                tx,
                actor.id,
                true,
                'ADJUST_INVOICES',
            );

            const invoice = await tx.invoice.findUnique({
                where: { id: invoiceId },
                select: {
                    id: true,
                    invoice_type: true,
                    status: true,
                    total_lkr: true,
                    invoice_adjustment: {
                        select: { signed_amount_lkr: true },
                    },
                    payment: {
                        where: { status: 'SETTLED' },
                        select: { amount_lkr: true },
                    },
                },
            });

            if (!invoice) {
                throw new NotFoundException('Invoice not found');
            }

            if (!['ISSUED', 'PART_PAID'].includes(invoice.status)) {
                throw new ConflictException(
                    'Invoice is unavailable for adjustment',
                );
            }

            const now = new Date();

            const dayEnd = await tx.day_end_close.findUnique({
                where: {
                    business_date: colomboBusinessDate(now),
                },
                select: { status: true },
            });

            if (dayEnd?.status === 'CLOSED') {
                throw new ConflictException(
                    'Business date is already closed',
                );
            }

            const payable = invoice.invoice_adjustment.reduce(
                (sum, entry) => sum.plus(entry.signed_amount_lkr),
                invoice.total_lkr,
            );

            const paid = invoice.payment.reduce(
                (sum, payment) => sum.plus(payment.amount_lkr),
                new Prisma.Decimal(0),
            );

            if (!payable.eq(input.expectedPayableLkr)) {
                throw new ConflictException(
                    'Invoice balance changed; reload invoice',
                );
            }

            if (input.type === 'CANCELLATION' && paid.gt(0)) {
                throw new ConflictException(
                    'Received payments require refund reconciliation',
                );
            }

            const correctedPayable =
                input.type === 'CANCELLATION'
                    ? new Prisma.Decimal(0)
                    : new Prisma.Decimal(input.correctedPayableLkr);

            if (correctedPayable.lt(paid)) {
                throw new ConflictException(
                    'Corrected amount is below received payments',
                );
            }

            const adjustmentAmount = correctedPayable.minus(payable);

            if (adjustmentAmount.isZero()) {
                throw new ConflictException('No monetary change');
            }

            if (invoice.invoice_type === 'GUEST') {
                const folio = await tx.folio_posting.findUnique({
                    where: { invoice_id: invoiceId },
                    select: {
                        id: true,
                        status: true,
                        method: true,
                    },
                });

                if (
                    !folio ||
                    folio.method !== 'MANUAL' ||
                    folio.status !== 'PENDING'
                ) {
                    throw new ConflictException(
                        'Guest folio requires manual reconciliation',
                    );
                }

                const updated = await tx.folio_posting.updateMany({
                    where: {
                        id: folio.id,
                        status: 'PENDING',
                    },
                    data: { amount_lkr: correctedPayable },
                });

                if (updated.count !== 1) {
                    throw new ConflictException('Folio changed');
                }
            }

            const adjustment = await tx.invoice_adjustment.create({
                data: {
                    invoice_id: invoiceId,
                    adjustment_type: input.type,
                    signed_amount_lkr: adjustmentAmount,
                    reason: input.reason,
                    authorized_by_staff_id: actor.id,
                    created_at: now,
                },
            });

            const outstanding = correctedPayable.minus(paid);

            const status =
                input.type === 'CANCELLATION'
                    ? 'CANCELLED'
                    : invoice.invoice_type !== 'GUEST' &&
                        outstanding.isZero()
                        ? 'PAID'
                        : invoice.status;

            const updated = await tx.invoice.updateMany({
                where: {
                    id: invoiceId,
                    status: invoice.status,
                },
                data: { status },
            });

            if (updated.count !== 1) {
                throw new ConflictException('Invoice changed');
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'invoice_adjustment',
                    entity_id: adjustment.id,
                    action: 'ADJUST_INVOICE',
                    details: {
                        invoiceId,
                        adjustmentType: input.type,
                        previousPayableLkr: payable.toFixed(2),
                        correctedPayableLkr:
                            correctedPayable.toFixed(2),
                        reason: input.reason,
                    },
                },
            });

            return {
                invoiceId,
                adjustmentId: adjustment.id,
                adjustmentLkr: adjustmentAmount.toFixed(2),
                payableLkr: correctedPayable.toFixed(2),
                outstandingLkr: outstanding.toFixed(2),
                status,
            };
        });
    }
}
