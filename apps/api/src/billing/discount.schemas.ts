import { z } from 'zod';

const lkr = z.string().regex(
    /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
);

const couponCode = z.string().trim().min(1).max(40).toUpperCase();

export const createCouponSchema = z.strictObject({
    code: couponCode,
    discountType: z.enum(['FIXED', 'PERCENT']),
    discountValue: lkr,
    validFrom: z.iso.datetime({ offset: true }),
    validUntil: z.iso.datetime({ offset: true }),
});

export const applyDiscountSchema = z.discriminatedUnion('type', [
    z.strictObject({
        type: z.literal('MANUAL_DISCOUNT'),
        amountLkr: lkr,
        expectedPayableLkr: lkr,
        reason: z.string().trim().min(1).max(300),
    }),
    z.strictObject({
        type: z.literal('COUPON'),
        couponCode,
        expectedPayableLkr: lkr,
        reason: z.string().trim().min(1).max(300),
    }),
]);

export type CreateCouponInput = z.infer<typeof createCouponSchema>;
export type ApplyDiscountInput = z.infer<typeof applyDiscountSchema>;

export const adjustInvoiceSchema = z.discriminatedUnion('type', [
    z.strictObject({
        type: z.literal('PRICE_CHANGE'),
        expectedPayableLkr: lkr,
        correctedPayableLkr: lkr,
        reason: z.string().trim().min(1).max(300),
    }),
    z.strictObject({
        type: z.literal('CANCELLATION'),
        expectedPayableLkr: lkr,
        reason: z.string().trim().min(1).max(300),
    }),
]);

export type AdjustInvoiceInput =
    z.infer<typeof adjustInvoiceSchema>;