import { z } from 'zod';
import { submitGuestOrderSchema } from '../guest-orders/guest-orders.schemas.js';
import { submitWalkInOrderSchema } from '../walk-in-orders/walk-in-orders.schemas.js';

export const staffGuestOrderSchema =
    submitGuestOrderSchema.omit({ qrToken: true }).extend({
        guestStayId: z.uuid(),
    });

export const staffWalkInOrderSchema =
    submitWalkInOrderSchema.omit({ qrToken: true });

export type StaffGuestOrderInput =
    z.infer<typeof staffGuestOrderSchema>;

export type StaffWalkInOrderInput =
    z.infer<typeof staffWalkInOrderSchema>;

export const notificationPreferenceSchema = z.strictObject({
    channel: z.enum(['EMAIL', 'WHATSAPP']).nullable(),
});
export type NotificationPreferenceInput = z.infer<typeof notificationPreferenceSchema>;

export const updateCustomerSchema = z.strictObject({
    name: z.string().trim().min(1).max(120),
    mobile: z.string().trim().max(20).nullable(),
    email: z.email().max(160).nullable(),
    channel: z.enum(['EMAIL', 'WHATSAPP']).nullable(),
});
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
