export const staffRoles = ['ADMIN', 'ROOM_BOY', 'CASHIER', 'LAUNDRY_STAFF'] as const;
export type StaffRole = (typeof staffRoles)[number];
export interface StaffProfile {
  id: string;
  username: string;
  displayName: string;
  role: StaffRole;
  permissions: string[];
}
export interface StaffSession { accessToken: string; expiresAt: number }
export interface LoginResponse { accessToken: string; expiresIn: number }

export function isProfile(value: unknown): value is StaffProfile {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<StaffProfile>;
  return typeof p.id === 'string' && !!p.id && typeof p.username === 'string' &&
    typeof p.displayName === 'string' && staffRoles.includes(p.role as StaffRole) &&
    Array.isArray(p.permissions) && p.permissions.every(code => typeof code === 'string');
}
