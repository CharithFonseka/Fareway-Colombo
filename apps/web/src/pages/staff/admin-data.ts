import type { PermissionCode, StaffRole } from '../../auth/types'
import type { StaffRecord } from './operations-data'

export interface AdminStaff extends StaffRecord {
    username: string
    role: StaffRole
    created_at: string
    permissions: PermissionCode[]
}

export const permissionOptions: ReadonlyArray<{ code: PermissionCode; label: string }> = [
    { code: 'APPLY_DISCOUNTS', label: 'Apply discounts' },
    { code: 'ADJUST_INVOICES', label: 'Adjust invoices' },
    { code: 'CLOSE_DAY', label: 'Close day' },
    { code: 'EDIT_PRICES', label: 'Edit prices' },
    { code: 'APPROVE_HIGH_VALUE_ORDER', label: 'Approve high-value orders' },
    { code: 'MANAGE_QR', label: 'Manage QR' },
]

export interface Room {
    id: string
    room_no: string
    assigned_room_boy_id: string | null
    is_active: boolean
}

export interface Guest {
    id: string
    name: string
    mobile: string | null
    email: string | null
}

export interface ActiveStay {
    id: string
    checked_in_at: string
    room: Room
    customer: Guest
    laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay: {
        id: string; order_ref: string; status: string; due_at: string | null
    }[]
    pendingFolioTotalLkr: string
    folio_posting: {
        id: string; status: string; amount_lkr: string
        invoice_folio_posting_invoice_idToinvoice: { invoice_no: string }
    }[]
}

export interface QrEntry {
    kind: 'ROOM' | 'COUNTER'
    roomId: string | null
    label: string
    enabled: boolean
    code: { id: string; created_at: string; revoked_at: string | null } | null
}

export function qrStatus(entry: QrEntry): 'Active' | 'Revoked' | 'Missing' {
    return entry.code ? entry.code.revoked_at ? 'Revoked' : 'Active' : 'Missing'
}

export function qrKey(entry: QrEntry) { return entry.roomId ?? 'counter' }

export function isCheckoutBlocked(stay: ActiveStay) {
    return stay.laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay.length > 0 || stay.folio_posting.length > 0
}
