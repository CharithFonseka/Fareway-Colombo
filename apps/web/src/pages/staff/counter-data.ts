import type { OrderRecord } from './operations-data'

export interface CounterOrder extends OrderRecord {
    guestBill?: {invoice_no:string;total_lkr:string;folio_posting_folio_posting_invoice_idToinvoice:{status:string;amount_lkr:string}|null}|null
    staff_user_laundry_order_processing_staff_idTostaff_user?: { display_name: string } | null
    staff_user_laundry_order_intake_staff_idTostaff_user?: { display_name: string } | null
    order_status_event?: { occurred_at: string; to_status?: string; from_status?: string | null }[]
    intakeDetails?: {
        id: string
        countChanges: { old_qty: number; new_qty: number; reason: string; changed_at: string }[]
        issues: { id: string; hasPhoto: boolean }[]
    }[]
}
export interface CounterSummary {
    statuses: Record<string, number>
    newQr: number
    walkIn: number
    corporate: number
    guestInternal: number
}
export interface CounterCustomer {
    id: string
    name: string
    customer_type: 'WALK_IN' | 'CORPORATE'
    mobile: string | null
    email: string | null
    is_active: boolean
    notification_channel: string | null
    corporate_account: {
        id: string
        registered_email: string
        billing_cycle: string
        credit_days: number
        is_active: boolean
    } | null
}
export interface CounterItem {
    id: string
    name: string
    handling_note?: string | null
}
export interface CounterTier {
    id: string
    name: string
    turnaround_hours: number
    surcharge_percent: string
}
export interface OrderLine {
    itemTypeId: string
    serviceTypeId: string
    quantity: number
}
export interface CounterQuote {
    lines: (OrderLine & { unitPriceLkr: string; amountLkr: string })[]
    subtotalLkr: string
    surchargeLkr: string
    taxLkr: string | null
    totalBeforeTaxLkr: string
    totalLkr: string | null
    turnaroundHours: number
}
export type CounterIdentity =
    | { type: 'GUEST'; name: string; stayId: string }
    | { type: 'WALK_IN'; name: string; mobile: string; id?: string }
    | { type: 'CORPORATE'; name: string; email: string; id: string; accountId: string }
    | { type: 'INTERNAL' }
export const counterCategories = [
    { value: '', label: 'All types' },
    { value: 'WALK_IN', label: 'Walk-in' },
    { value: 'CORPORATE', label: 'Corporate' },
    { value: 'GUEST', label: 'Guest' },
    { value: 'INTERNAL', label: 'Internal' },
]
export const counterDate = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)
export function normalizedMobile(value: string) {
    return value.replace(/[\s().-]/g, '')
}
export function validMobile(value: string) {
    return /^\+[1-9]\d{7,14}$/.test(normalizedMobile(value))
}
export function maskMobile(value: string | null) {
    return value ? '•••• ' + value.slice(-4) : '—'
}
