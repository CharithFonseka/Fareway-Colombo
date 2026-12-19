import { z } from 'zod';

const lkr = z.string().regex(
    /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
);

export const confirmFolioSchema = z.strictObject({
    externalReference: z.string().trim().min(1).max(100).optional(),
});

export type ConfirmFolioInput = z.infer<typeof confirmFolioSchema>;

export const corporateSettlementSchema = z.strictObject({
    expectedOutstandingLkr: lkr,
    payment: z.discriminatedUnion('method', [
        z.strictObject({
            method: z.literal('CASH'),
            amountLkr: lkr,
        }),
        z.strictObject({
            method: z.literal('CARD'),
            amountLkr: lkr,
            cardLast4: z.string().regex(/^\d{4}$/),
        }),
        z.strictObject({
            method: z.literal('BANK_TRANSFER'),
            amountLkr: lkr,
            bankReference: z.string().trim().min(1).max(100),
        }),
    ]).optional(),
});

export type CorporateSettlementInput =
    z.infer<typeof corporateSettlementSchema>;