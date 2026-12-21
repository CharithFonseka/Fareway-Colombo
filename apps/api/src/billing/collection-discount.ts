import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { ApplyDiscountInput } from './discount.schemas.js';

export async function collectionDiscount(
    tx: Prisma.TransactionClient,
    actorId: string,
    gross: Prisma.Decimal,
    at: Date,
    input?: ApplyDiscountInput,
) {
    if (!input) return { discount: new Prisma.Decimal(0), couponId: null };
    const grant = await tx.staff_permission_grant.findFirst({
        where: { staff_user_id: actorId, permission_code: 'APPLY_DISCOUNTS', revoked_at: null },
        select: { id: true },
    });
    if (!grant) throw new ForbiddenException('APPLY_DISCOUNTS permission required');
    if (!gross.eq(input.expectedPayableLkr)) throw new ConflictException('Invoice amount changed; reload');
    let discount: Prisma.Decimal;
    let couponId: string | null = null;
    if (input.type === 'MANUAL_DISCOUNT') discount = new Prisma.Decimal(input.amountLkr);
    else {
        const coupon = await tx.coupon.findUnique({
            where: { code: input.couponCode },
            include: { invoice_adjustment: { select: { id: true } } },
        });
        if (
            !coupon?.is_active ||
            coupon.valid_from > at ||
            coupon.valid_until <= at ||
            coupon.invoice_adjustment
        )
            throw new ConflictException('Coupon unavailable');
        couponId = coupon.id;
        discount =
            coupon.discount_type === 'FIXED'
                ? coupon.discount_value
                : gross
                      .times(coupon.discount_value)
                      .div(100)
                      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    }
    if (discount.lte(0) || discount.gt(gross)) throw new ConflictException('Invalid discount amount');
    return { discount, couponId };
}
