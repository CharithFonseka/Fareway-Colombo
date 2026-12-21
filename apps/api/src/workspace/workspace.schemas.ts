import { z } from 'zod';
import { corporateEmailSchema } from '../corporate/corporate.schemas.js';

export const searchSchema = z.object({
    search: z.string().trim().max(120).optional(),
    offset: z.coerce.number().int().min(0).max(1000000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.string().trim().max(30).optional(),
});
export type SearchInput = z.infer<typeof searchSchema>;
export const customerSearchSchema = searchSchema.extend({
    category: z.enum(['WALK_IN', 'CORPORATE']).optional(),
});
export type CustomerSearchInput = z.infer<typeof customerSearchSchema>;
export const invoiceSearchSchema = searchSchema.extend({
    invoiceType: z.enum(['GUEST','WALK_IN','CORPORATE']).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    adjustmentsOnly: z.literal('true').optional(),
}).refine(input => !input.from || !input.to || input.from <= input.to, 'Invalid date range');
export type InvoiceSearchInput = z.infer<typeof invoiceSearchSchema>;
export const orderSearchSchema = searchSchema.extend({
    status: z.enum(['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY',
        'DELIVERED', 'COLLECTED', 'CANCELLED', 'COMPLETED']).optional(),
    category: z.enum(['GUEST', 'WALK_IN', 'CORPORATE', 'INTERNAL']).optional(),
    staffId: z.uuid().optional(),
    tierId: z.uuid().optional(),
    attention: z.enum(['overdue', 'unassigned', 'approval', 'duplicates', 'issues', 'all']).optional(),
});
export type OrderSearchInput = z.infer<typeof orderSearchSchema>;

export const qrSchema = z.strictObject({ qrToken: z.string().min(1).max(128) });
export const corporateIdentitySchema = qrSchema.extend({
    registeredEmail: corporateEmailSchema,
});
const quoteItemsSchema = z.strictObject({
    serviceTierId: z.uuid(),
    items: z
        .array(
            z.strictObject({
                itemTypeId: z.uuid(),
                serviceTypeId: z.uuid(),
                quantity: z.number().int().min(1).max(100000),
            }),
        )
        .min(1)
        .max(100)
        .refine(
            (items) =>
                new Set(
                    items.map(
                        (item) => `${item.itemTypeId}:${item.serviceTypeId}`,
                    ),
                ).size === items.length,
            'Duplicate item and service',
        ),
});
export const quoteSchema = quoteItemsSchema.extend({
    qrToken: qrSchema.shape.qrToken,
    customerType: z.enum(['GUEST', 'WALK_IN']),
});
export const staffQuoteSchema = quoteItemsSchema
    .extend({
        customerType: z.enum(['GUEST', 'WALK_IN', 'CORPORATE']),
        corporateAccountId: z.uuid().optional(),
    })
    .refine(
        (input) =>
            (input.customerType === 'CORPORATE') === !!input.corporateAccountId,
        'Corporate account required only for corporate quotes',
    );
