import { z } from 'zod';

const lkr = z.string().regex(
    /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
    'Enter an exact LKR amount with at most two decimal places',
);

const percent = z.string().regex(
    /^(0|[1-9]\d{0,3})(\.\d{1,2})?$/,
    'Enter a percentage with at most two decimal places',
);

const dateTime = z.iso.datetime({ offset: true });

export const itemSchema = z.strictObject({
    name: z.string().trim().min(1).max(100),
    handlingNote: z.string().trim().max(300).optional(),
});
export type ItemInput = z.infer<typeof itemSchema>;

export const serviceSchema = z.strictObject({
    name: z.string().trim().min(1).max(80),
});
export type ServiceInput = z.infer<typeof serviceSchema>;

export const tierSchema = z.strictObject({
    name: z.string().trim().min(1).max(30),
    turnaroundHours: z.number().int().positive(),
    surchargePercent: percent,
});
export type TierInput = z.infer<typeof tierSchema>;

export const priceRuleSchema = z.strictObject({
    customerType: z.enum(['GUEST', 'WALK_IN']),
    itemTypeId: z.uuid(),
    serviceTypeId: z.uuid(),
    unitPriceLkr: lkr,
    effectiveFrom: dateTime,
    effectiveUntil: dateTime.optional(),
}).refine(
    (value) =>
        !value.effectiveUntil ||
        Date.parse(value.effectiveUntil) > Date.parse(value.effectiveFrom),
    { path: ['effectiveUntil'], message: 'Must be after effectiveFrom' },
);
export type PriceRuleInput = z.infer<typeof priceRuleSchema>;

export const taxRateSchema = z.strictObject({
    percent,
    effectiveFrom: dateTime,
});
export type TaxRateInput = z.infer<typeof taxRateSchema>;

export const updateItemSchema = z.strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    handlingNote: z.string().trim().max(300).nullable().optional(),
    isActive: z.boolean().optional(),
}).refine((input) => Object.keys(input).length > 0, 'Provide at least one change');

export const updateServiceSchema = serviceSchema.partial().extend({
    isActive: z.boolean().optional(),
}).refine((input) => Object.keys(input).length > 0, 'Provide at least one change');

export const updateTierSchema = tierSchema.partial().extend({
    isActive: z.boolean().optional(),
}).refine((input) => Object.keys(input).length > 0, 'Provide at least one change');

export const replacePriceRuleSchema = z.strictObject({
    unitPriceLkr: lkr,
    effectiveFrom: dateTime.optional(),
});

export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type UpdateTierInput = z.infer<typeof updateTierSchema>;
export type ReplacePriceRuleInput = z.infer<typeof replacePriceRuleSchema>;
