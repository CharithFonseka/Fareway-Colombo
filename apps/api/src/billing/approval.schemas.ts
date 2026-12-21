import { z } from 'zod';
import { applyDiscountSchema } from './discount.schemas.js';
export const billingPreviewSchema = z.strictObject({ discount: applyDiscountSchema.optional() });
export const requestApprovalSchema = z
    .strictObject({ reason: z.string().trim().min(1).max(300).optional() })
    .default({});

export const approvalThresholdSchema = z.strictObject({
    thresholdLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/),
});

export const approveOrderSchema = z.strictObject({
    expectedTotalLkr: z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/),
    expectedTaxRateId: z.uuid(),
});

export type ApprovalThresholdInput = z.infer<typeof approvalThresholdSchema>;

export type ApproveOrderInput = z.infer<typeof approveOrderSchema>;
