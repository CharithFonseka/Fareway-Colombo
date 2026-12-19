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
