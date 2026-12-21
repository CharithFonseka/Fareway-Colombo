import { z } from 'zod';

export const createRoomSchema = z.strictObject({
    roomNo: z.string().trim().min(1).max(20),
    assignedRoomBoyId: z.uuid().optional(),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const assignRoomBoySchema = z.strictObject({
    roomBoyId: z.uuid().nullable(),
});
export type AssignRoomBoyInput = z.infer<typeof assignRoomBoySchema>;

const guestCustomerSchema = z.discriminatedUnion('kind', [
    z.strictObject({
        kind: z.literal('new'),
        name: z.string().trim().min(1).max(120),
        mobile: z.string().trim().min(1).max(20).optional(),
        email: z.email().max(160).optional(),
    }),
    z.strictObject({
        kind: z.literal('existing'),
        customerId: z.uuid(),
    }),
]);

export const createStaySchema = z.strictObject({
    roomId: z.uuid(),
    checkedInAt: z.iso.datetime({ offset: true }),
    customer: guestCustomerSchema,
});
export type CreateStayInput = z.infer<typeof createStaySchema>;

export const duplicateOverrideSchema = z.strictObject({ reason: z.string().trim().min(1).max(300) });
export type DuplicateOverrideInput = z.infer<typeof duplicateOverrideSchema>;

export const guestLookupSchema = z.object({
    search: z.string().trim().max(120).optional(),
});
export type GuestLookupInput = z.infer<typeof guestLookupSchema>;
