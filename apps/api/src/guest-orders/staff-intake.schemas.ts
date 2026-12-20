import { z } from 'zod';

export const issueSchema = z
    .strictObject({
        type: z.enum(['DAMAGED', 'STAINED', 'MISSING', 'OTHER']),
        note: z.string().trim().min(1).max(500),
        photoObjectKey: z.string().trim().min(1).max(500).optional(),
    })
    .superRefine((issue, context) => {
        if (
            (issue.type === 'DAMAGED' || issue.type === 'STAINED') &&
            !issue.photoObjectKey
        ) {
            context.addIssue({
                code: 'custom',
                path: ['photoObjectKey'],
                message: 'A photo object key is required for damage or stains',
            });
        }
    });

const verifiedLineSchema = z.strictObject({
    orderItemId: z.uuid(),
    verifiedQuantity: z.number().int().min(0).max(2_147_483_647),
    correctionReason: z.string().trim().min(1).max(300).optional(),
    issues: z.array(issueSchema).default([]),
});

export const verifyIntakeSchema = z.strictObject({
    items: z.array(verifiedLineSchema).min(1).superRefine((items, context) => {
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

export type VerifyIntakeInput = z.infer<typeof verifyIntakeSchema>;
