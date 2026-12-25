import { z } from 'zod';
import { corporateEmailSchema } from '../corporate/corporate.schemas.js';

export const searchSchema = z.object({
    search: z.string().trim().max(120).optional(),
    offset: z.coerce.number().int().min(0).max(1000000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    status: z.string().trim().max(30).optional(),
});
export type SearchInput = z.infer<typeof searchSchema>;
const datedSearchSchema = searchSchema.extend({ from: z.iso.date().optional(), to: z.iso.date().optional() });
export const auditSearchSchema = datedSearchSchema.extend({
    action: z.string().trim().max(80).optional(),
    entity: z.string().trim().max(60).optional(),
    role: z.enum(['ADMIN','CASHIER','ROOM_BOY','LAUNDRY_STAFF','SYSTEM']).optional(),
}).refine(input => !input.from || !input.to || input.from <= input.to, 'Invalid date range');
export type AuditSearchInput = z.infer<typeof auditSearchSchema>;
export const deliverySearchSchema = datedSearchSchema.extend({
    scope: z.literal('all').optional(),
    channel: z.enum(['EMAIL','WHATSAPP','SMS','IN_APP']).optional(),
    event: z.string().trim().max(60).optional(),
    recipientType: z.enum(['GUEST','WALK_IN','CORPORATE','STAFF']).optional(),
}).refine(input => !input.from || !input.to || input.from <= input.to, 'Invalid date range');
export type DeliverySearchInput = z.infer<typeof deliverySearchSchema>;
export const customerSearchSchema = searchSchema.extend({
    category: z.enum(['WALK_IN', 'CORPORATE']).optional(),
    mobile: z.string().trim().max(30).optional(),
});
export type CustomerSearchInput = z.infer<typeof customerSearchSchema>;
export const invoiceSearchSchema = searchSchema.extend({
    invoiceType: z.enum(['GUEST','WALK_IN','CORPORATE']).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    adjustmentsOnly: z.literal('true').optional(),
    orderId:z.uuid().optional(),
    periodDate:z.iso.date().optional(),
}).refine(input => !input.from || !input.to || input.from <= input.to, 'Invalid date range');
export type InvoiceSearchInput = z.infer<typeof invoiceSearchSchema>;
export const orderSearchSchema = searchSchema.extend({
    status: z.enum(['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY', 'WORKING',
        'DELIVERED', 'COLLECTED', 'CANCELLED', 'COMPLETED']).optional(),
    category: z.enum(['GUEST', 'WALK_IN', 'CORPORATE', 'INTERNAL']).optional(),
    staffId: z.uuid().optional(),
    tierId: z.uuid().optional(),
    customerId: z.uuid().optional(),
    source: z.enum(['QR','STAFF']).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    readyFrom: z.iso.date().optional(),
    active: z.literal('true').optional(),
    sort: z.enum(['due','submitted']).optional(),
    attention: z.enum(['overdue', 'unassigned', 'approval', 'duplicates', 'issues', 'all']).optional(),
}).refine(input=>!input.from||!input.to||input.from<=input.to,'Invalid date range');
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
const availabilitySchema = z.strictObject({
    customerType: z.enum(['GUEST', 'WALK_IN', 'CORPORATE']),
    corporateAccountId: z.uuid().optional(),
});
function validAccount(input: z.infer<typeof availabilitySchema>) {
    return (input.customerType === 'CORPORATE') === !!input.corporateAccountId;
}
export const staffAvailabilitySchema = availabilitySchema.refine(
    validAccount,
    'Corporate account required only for corporate orders',
);
export const staffQuoteSchema = quoteItemsSchema.extend(availabilitySchema.shape).refine(
    validAccount,
    'Corporate account required only for corporate quotes',
);
