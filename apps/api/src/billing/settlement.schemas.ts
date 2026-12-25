import { z } from 'zod';

const lkr = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/);

export const confirmFolioSchema = z.strictObject({
    externalReference: z.string().trim().min(1).max(100).optional(),
    expectedAmountLkr: lkr.optional(),
    expectedStayId: z.uuid().optional(),
});
export const folioDirectorySchema = z
    .object({
        search: z.string().trim().max(120).optional(),
        status: z.enum(['PENDING', 'POSTED', 'FAILED']).optional(),
        offset: z.coerce.number().int().min(0).default(0),
        limit: z.coerce.number().int().min(1).max(100).default(30),
        from: z.iso.date().optional(),
        to: z.iso.date().optional(),
    })
    .refine((input) => !input.from || !input.to || input.from <= input.to, 'Invalid date range');
export type FolioDirectoryInput = z.infer<typeof folioDirectorySchema>;

export type ConfirmFolioInput = z.infer<typeof confirmFolioSchema>;

export const corporateSettlementSchema = z.strictObject({
    expectedOutstandingLkr: lkr,
    payment: z
        .discriminatedUnion('method', [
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
        ])
        .optional(),
});

export type CorporateSettlementInput = z.infer<typeof corporateSettlementSchema>;
