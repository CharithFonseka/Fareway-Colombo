import { z } from 'zod';
import { paidHandoffSchema } from './paid-handoff.schemas.js';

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
});
export type WalkInCollectionInput = z.infer<typeof walkInCollectionSchema>;
