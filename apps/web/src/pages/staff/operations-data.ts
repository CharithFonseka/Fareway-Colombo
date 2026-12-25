import { useEffect, useState } from 'react'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'

export type Category = 'GUEST' | 'WALK_IN' | 'CORPORATE' | 'INTERNAL'
export type Attention = 'overdue' | 'unassigned' | 'approval' | 'all'

export interface OrderRecord {
    id: string
    order_ref: string
    handling_note?: string | null
    status: string
    source: string
    is_internal: boolean
    submitted_at: string
    received_at: string | null
    due_at: string | null
    completed_at: string | null
    intake_staff_id: string | null
    processing_staff_id: string | null
    requiresApprovalReview?: boolean
    customer: { name: string; customer_type: Category } | null
    guest_stay_laundry_order_guest_stay_idToguest_stay: { room: { room_no: string } } | null
    service_tier: { id: string; name: string; turnaround_hours: number } | null
    order_item: OrderItem[]
}

export interface OrderItem {
    id: string
    item_type: { name: string; handling_note: string | null }
    service_type: { name: string }
    declared_qty: number
    verified_qty: number | null
    handoff_qty: number | null
    is_free: boolean
    item_issue: {
        id: string; issue_type: string; note: string; resolved_at: string | null
        resolution_note: string | null; reported_at: string
    }[]
}

export interface OrderDetail extends OrderRecord {
    order_status_event: { occurred_at: string; from_status: string | null; to_status: string; actor_type: string }[]
    adminDetails: {
        tierSurchargePercent: string
        items: {
            id: string; unitPriceLkr: string
            countChanges: { id: string; old_qty: number; new_qty: number; reason: string; changed_at: string; staff_user: { display_name: string } }[]
            issues: { id: string; hasPhoto: boolean }[]
        }[]
        invoices: { id: string; invoice_no: string; status: string; total_lkr: string; invoice_type: string }[]
    } | null
}

export interface StaffRecord {
    id: string; display_name: string; role: string; is_active: boolean
}

export interface CatalogLookup {
    tiers: { id: string; name: string; is_active: boolean }[]
}

export interface ApprovalPreview {
    required: boolean
    approved: { approvedByStaffId: string; approvedAt: string } | null
    totalLkr: string
    taxLkr: string
    subtotalLkr: string
    thresholdLkr: string
    taxRateId: string
}

export const statuses = ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY', 'DELIVERED', 'COLLECTED', 'CANCELLED'] as const

export const categoryLabels: Record<Category, string> = {
    GUEST: 'Guest', WALK_IN: 'Walk-in', CORPORATE: 'Corporate', INTERNAL: 'Internal',
}

export function categoryOf(order: { is_internal: boolean; customer: { customer_type: Category } | null }) {
    return order.is_internal ? 'Internal' : order.customer ? categoryLabels[order.customer.customer_type] : '—'
}

export function displayLabel(value: string) {
    return value ? value[0] + value.slice(1).toLowerCase().replaceAll('_', ' ') : '—'
}

export function customerLabel(order: OrderRecord) {
    if (order.is_internal) return 'Internal · Non-billable'
    const room = order.guest_stay_laundry_order_guest_stay_idToguest_stay?.room.room_no
    return [order.customer?.name, room && 'Room ' + room].filter(Boolean).join(' · ') || categoryOf(order)
}

export function totalItems(order: OrderRecord) {
    return order.order_item.reduce((sum, item) => sum + (item.verified_qty ?? item.declared_qty), 0)
}

export function canAssign(order: OrderRecord) {
    return order.status === 'RECEIVED' && !order.processing_staff_id
}

export function isOverdue(order: Pick<OrderRecord, 'status' | 'due_at'>) {
    return !!order.due_at && ['RECEIVED', 'PROCESSING', 'READY'].includes(order.status) &&
        new Date(order.due_at).getTime() < Date.now()
}

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'Asia/Colombo' })
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' })
export function formatDate(value: string | null) { return value ? date.format(new Date(value)) : '—' }
export function formatTime(value: string | null) { return value ? time.format(new Date(value)) : '—' }
export function formatDateTime(value: string | null) {
    return value ? formatDate(value) + ' · ' + formatTime(value) : '—'
}
export function formatDeadline(value: string | null) {
    return value ? formatDate(value) === date.format(new Date()) ? formatTime(value) : formatDateTime(value) : 'Awaiting receipt'
}
export function formatLkr(value: string) {
    return 'LKR ' + new Intl.NumberFormat('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))
}

type QueryResult<T> =
    | { status: 'loading' }
    | { status: 'success'; data: T }
    | { status: 'error'; message: string; code: number }

export function useOperationsQuery<T>(path: string, revision = 0) {
    const { request } = useAuth()
    const [attempt, setAttempt] = useState(0)
    const key = path + '|' + revision + '|' + attempt
    const [result, setResult] = useState<{ key: string; value: QueryResult<T> }>()
    useEffect(() => {
        const controller = new AbortController()
        request<T>(path, { signal: controller.signal }).then(data => {
            if (!controller.signal.aborted) setResult({ key, value: { status: 'success', data } })
        }).catch((error: unknown) => {
            if (!controller.signal.aborted) {
                const code = error instanceof ApiError ? error.status : 0
                setResult({ key, value: { status: 'error', code,
                    message: code === 403 ? 'Your account cannot access this information.' :
                        code === 404 ? 'The requested record is unavailable.' : 'Unable to load data. Please retry.',
                } })
            }
        })
        return () => controller.abort()
    }, [key, path, request])

    const value: QueryResult<T> = result?.key === key ? result.value : { status: 'loading' }
    return { result: value, reload: () => setAttempt(current => current + 1) }
}
