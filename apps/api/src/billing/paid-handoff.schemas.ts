import { z } from 'zod';

export const paidHandoffSchema = z.strictObject({
    items: z.array(z.strictObject({
        orderItemId: z.uuid(),
        handoffQuantity: z.number().int().nonnegative(),
    })).min(1),
});
export type PaidHandoffInput = z.infer<typeof paidHandoffSchema>;
