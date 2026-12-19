import { z } from 'zod';

export const issueCorporateInvoiceSchema = z.strictObject({
    // DAILY: the day being billed.
    // MONTHLY: the first day of the month being billed.
    periodStart: z.iso.date(),
});

export type IssueCorporateInvoiceInput =
    z.infer<typeof issueCorporateInvoiceSchema>;
