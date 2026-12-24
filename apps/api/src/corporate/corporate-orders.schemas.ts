import { z } from 'zod';
import { corporateEmailSchema } from './corporate.schemas.js';

const lineSchema = z.strictObject({
  itemTypeId: z.uuid(),
  serviceTypeId: z.uuid(),
  quantity: z.number().int().positive().max(2_147_483_647),
});

export const submitCorporateOrderSchema = z.strictObject({
  registeredEmail: corporateEmailSchema,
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

export type SubmitCorporateOrderInput = z.infer<
  typeof submitCorporateOrderSchema
>;

export const submitCorporateQrOrderSchema = submitCorporateOrderSchema.extend({
  qrToken: z.string().min(1).max(128),
});
export type SubmitCorporateQrOrderInput = z.infer<typeof submitCorporateQrOrderSchema>;
