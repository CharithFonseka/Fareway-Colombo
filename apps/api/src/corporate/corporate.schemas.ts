import { z } from 'zod';

const dateTime = z.iso.datetime({ offset: true });
const lkr = z.string().regex(
  /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
  'Enter an exact LKR amount with at most two decimal places',
);

export const corporateEmailSchema = z.string().trim().toLowerCase().max(160).email();

export const createCorporateAccountSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  registeredEmail: corporateEmailSchema,
  billingCycle: z.enum(['DAILY', 'MONTHLY']),
  creditDays: z.number().int().min(0).max(2_147_483_647),
  mobile: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable().optional(),
  notificationChannel: z.enum(['EMAIL', 'WHATSAPP']).nullable().optional(),
});
export type CreateCorporateAccountInput = z.infer<
  typeof createCorporateAccountSchema
>;

export const updateCorporateAccountSchema = createCorporateAccountSchema.partial().extend({
  isActive: z.boolean().optional(),
  mobile: z.string().regex(/^\+[1-9]\d{7,14}$/).nullable().optional(),
  notificationChannel: z.enum(['EMAIL', 'WHATSAPP']).nullable().optional(),
}).refine(input => Object.keys(input).length > 0, 'Provide a change');
export type UpdateCorporateAccountInput = z.infer<typeof updateCorporateAccountSchema>;

export const corporatePriceRuleSchema = z
  .strictObject({
    itemTypeId: z.uuid(),
    serviceTypeId: z.uuid(),
    unitPriceLkr: lkr,
    effectiveFrom: dateTime,
    effectiveUntil: dateTime.optional(),
  })
  .refine(
    (value) =>
      !value.effectiveUntil ||
      Date.parse(value.effectiveUntil) > Date.parse(value.effectiveFrom),
    {
      path: ['effectiveUntil'],
      message: 'Must be after effectiveFrom',
    },
  );
export type CorporatePriceRuleInput = z.infer<
  typeof corporatePriceRuleSchema
>;
