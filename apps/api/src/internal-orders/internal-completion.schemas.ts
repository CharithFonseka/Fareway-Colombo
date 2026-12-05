
import { z } from 'zod';

export const collectInternalOrderSchema = z.strictObject({
    items: z
        .array(
            z.strictObject({
                orderItemId: z.uuid(),
                handoffQuantity: z.number().int().min(0).max(2_147_483_647),
            }),
        )
        .min(1)
        .superRefine((items, context) => {
            const seen = new Set<string>();

            items.forEach((item, index) => {
                if (seen.has(item.orderItemId)) {
                    context.addIssue({
                        code: 'custom',
                        path: [index, 'orderItemId'],
                        message: 'Duplicate order item',
                    });
                }
                seen.add(item.orderItemId);
            });
        }),
});

export type CollectInternalOrderInput = z.infer<
    typeof collectInternalOrderSchema
>;