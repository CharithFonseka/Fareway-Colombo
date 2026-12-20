export type StaffRole =
    | 'ADMIN'
    | 'ROOM_BOY'
    | 'CASHIER'
    | 'LAUNDRY_STAFF'

export type PermissionCode =
    | 'EDIT_PRICES'
    | 'APPLY_DISCOUNTS'
    | 'CLOSE_DAY'
    | 'ADJUST_INVOICES'
    | 'APPROVE_HIGH_VALUE_ORDER'
    | 'MANAGE_QR'

export interface StaffProfile {
    id: string
    username: string
    displayName: string
    role: StaffRole
    permissions: PermissionCode[]
}

export interface LoginResponse {
    accessToken: string
    expiresIn: number
}

export interface StaffSession {
    accessToken: string
    expiresAt: number
}

export const roleLabels: Record<StaffRole, string> = {
    ADMIN: 'Administrator',
    ROOM_BOY: 'Room Boy',
    CASHIER: 'Cashier',
    LAUNDRY_STAFF: 'Laundry Staff',
}
