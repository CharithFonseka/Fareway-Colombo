import { z } from 'zod';

export const staffRoleSchema = z.enum([
    'ADMIN',
    'ROOM_BOY',
    'CASHIER',
    'LAUNDRY_STAFF',
]);
export type StaffRole = z.infer<typeof staffRoleSchema>;

export const permissionCodeSchema = z.enum([
    'EDIT_PRICES',
    'APPLY_DISCOUNTS',
    'CLOSE_DAY',
    'ADJUST_INVOICES',
    'APPROVE_HIGH_VALUE_ORDER',
    'MANAGE_QR',
]);
export type PermissionCode = z.infer<typeof permissionCodeSchema>;

const usernameSchema = z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9._-]+$/);

export const loginSchema = z
    .object({
        username: usernameSchema,
        password: z.string().min(1).max(128),
    })
    .strict();
export type LoginInput = z.infer<typeof loginSchema>;

export const createStaffSchema = z
    .object({
        username: usernameSchema,
        displayName: z.string().trim().min(1).max(120),
        password: z.string().min(12).max(128),
        role: staffRoleSchema,
    })
    .strict();
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export const updateStaffSchema = createStaffSchema.partial().extend({ isActive: z.literal(true).optional() })
    .refine((input) => Object.keys(input).length > 0, 'Provide a change');
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;

export const grantPermissionSchema = z
    .object({ permissionCode: permissionCodeSchema })
    .strict();
export type GrantPermissionInput = z.infer<typeof grantPermissionSchema>;

const permissionSetSchema = z.array(permissionCodeSchema).max(6)
    .refine(codes => new Set(codes).size === codes.length, 'Duplicate permission code');

export const replacePermissionsSchema = z.strictObject({
    expectedPermissions: permissionSetSchema,
    permissions: permissionSetSchema,
});
export type ReplacePermissionsInput = z.infer<typeof replacePermissionsSchema>;
