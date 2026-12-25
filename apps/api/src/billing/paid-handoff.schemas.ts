import { z } from 'zod';

export const paidHandoffSchema = z.strictObject({
    items: z
        .array(
            z.strictObject({
                orderItemId: z.uuid(),
                handoffQuantity: z.number().int().nonnegative(),
            }),
        )
        .min(1),
    expectedTotalLkr: z
        .string()
        .regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/)
        .optional(),
    expectedTaxRateId: z.uuid().optional(),
});
export type PaidHandoffInput = z.infer<typeof paidHandoffSchema>;
