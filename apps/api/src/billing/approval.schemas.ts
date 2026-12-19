import { z } from 'zod';

export const approvalThresholdSchema = z.strictObject({
    thresholdLkr: z.string().regex(
        /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
    ),
});

export const approveOrderSchema = z.strictObject({
    expectedTotalLkr: z.string().regex(
        /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
    ),
    expectedTaxRateId: z.uuid(),
});

export type ApprovalThresholdInput =
    z.infer<typeof approvalThresholdSchema>;

export type ApproveOrderInput =
    z.infer<typeof approveOrderSchema>;