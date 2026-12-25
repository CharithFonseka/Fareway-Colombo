import { z } from 'zod';

const qrToken = z.string().min(1).max(128);
const accessCode = z.string().min(1).max(128);

const line = z.strictObject({
    itemTypeId: z.uuid(),
    serviceTypeId: z.uuid(),
    quantity: z.number().int().positive().max(2_147_483_647),
});

export const submitGuestOrderSchema = z.strictObject({
    qrToken,
    serviceTierId: z.uuid(),
    handlingNote: z.string().trim().min(1).max(300).optional(),
    items: z.array(line).min(1).superRefine((items, context) => {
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
export type SubmitGuestOrderInput = z.infer<typeof submitGuestOrderSchema>;

export const guestAccessSchema = z.strictObject({
    qrToken,
    accessCode,
});
export type GuestAccessInput = z.infer<typeof guestAccessSchema>;
