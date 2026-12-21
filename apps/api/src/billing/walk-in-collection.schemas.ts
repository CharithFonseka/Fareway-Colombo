import { z } from 'zod';
import { paidHandoffSchema } from './paid-handoff.schemas.js';
import { applyDiscountSchema } from './discount.schemas.js';

const paymentSchema = z.discriminatedUnion('method', [
    z.strictObject({ method: z.literal('CASH') }),
    z.strictObject({
        method: z.literal('CARD'),
        cardLast4: z.string().regex(/^\d{4}$/, 'Enter the card last four digits'),
    }),
    z.strictObject({
        method: z.literal('BANK_TRANSFER'),
        bankReference: z.string().trim().min(1).max(100),
    }),
]);

export const walkInCollectionSchema = paidHandoffSchema.extend({
    payment: paymentSchema.optional(),
    payments: z.array(z.discriminatedUnion('method', [
        z.strictObject({ method: z.literal('CASH'), amountLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/) }),
        z.strictObject({ method: z.literal('CARD'), cardLast4: z.string().regex(/^\d{4}$/), amountLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/) }),
        z.strictObject({ method: z.literal('BANK_TRANSFER'), bankReference: z.string().trim().min(1).max(100), amountLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/) }),
    ])).min(1).max(20).optional(),
    discount: applyDiscountSchema.optional(),
    expectedPayableLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/).optional(),
}).refine((value) => !(value.payment && value.payments), 'Choose a single payment or split payments');
export type WalkInCollectionInput = z.infer<typeof walkInCollectionSchema>;
