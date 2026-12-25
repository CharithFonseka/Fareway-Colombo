import { z } from 'zod';

export const issueCorporateInvoiceSchema = z
    .strictObject({
        // DAILY: the day being billed.
        // MONTHLY: the first day of the month being billed.
        periodStart: z.iso.date(),
        expectedTotalLkr: z
            .string()
            .regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/)
            .optional(),
        expectedTaxRateId: z.uuid().optional(),
        expectedOrderIds: z.array(z.uuid()).min(1).optional(),
    })
    .refine((input) => {
        const provided = [
            input.expectedTotalLkr,
            input.expectedTaxRateId,
            input.expectedOrderIds,
        ].filter((value) => value !== undefined).length;
        return provided === 0 || provided === 3;
    }, 'Provide the complete invoice preview when confirming');

export type IssueCorporateInvoiceInput = z.infer<
    typeof issueCorporateInvoiceSchema
>;
