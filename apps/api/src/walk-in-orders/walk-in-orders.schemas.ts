import { z } from 'zod';

const lineSchema = z.strictObject({
    itemTypeId: z.uuid(),
    serviceTypeId: z.uuid(),
    quantity: z.number().int().positive().max(2_147_483_647),
});

export const submitWalkInOrderSchema = z.strictObject({
    qrToken: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(120),
    mobile: z.string().trim().min(8).max(30),
    serviceTierId: z.uuid(),
    handlingNote: z.string().trim().min(1).max(300).optional(),
    items: z.array(lineSchema).min(1).max(100).superRefine((items, context) => {
        const seen = new Set<string>();

        items.forEach((item, index) => {
            const key = `${item.itemTypeId}:${item.serviceTypeId}`;
            if (seen.has(key)) {
                context.addIssue({
                    code: 'custom',
                    path: [index],
                    message: 'Duplicate item and service line',
                });
            }
            seen.add(key);
        });
    }),
});

export type SubmitWalkInOrderInput = z.infer<
    typeof submitWalkInOrderSchema
>;

export const trackWalkInOrderSchema = z.strictObject({
    trackingToken: z.string().min(20).max(128),
});
export type TrackWalkInOrderInput = z.infer<
    typeof trackWalkInOrderSchema
>;