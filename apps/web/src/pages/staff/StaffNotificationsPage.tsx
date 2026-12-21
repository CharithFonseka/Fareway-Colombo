import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { AdminDialog } from '../../components/AdminDialog'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { QueryView, Tabs } from './ConfigurationShared'
import { displayLabel, formatDateTime, useOperationsQuery, type OrderDetail } from './operations-data'
import { eventLabel } from './NotificationMonitorPage'

interface InboxRecord {
    id: string
    order_id: string | null
    invoice_id: string | null
    event_name: string
    status: 'PENDING' | 'SENT'
    created_at: string
    sent_at: string | null
    laundry_order: {
        order_ref: string
        is_internal: boolean
        customer: { customer_type: string } | null
        guest_stay_laundry_order_guest_stay_idToguest_stay: { room: { room_no: string } } | null
    } | null
    invoice: { invoice_no: string; invoice_type: string } | null
}
interface InboxSummary {
    unread: number
    total: number
    actionNeeded: number
}
const pageSize = 20
const tabs = [
    { value: 'all', label: 'All' },
    { value: 'unread', label: 'Unread' },
    { value: 'action', label: 'Action needed' },
]

export function StaffNotificationsPage() {
    const { request, state } = useAuth()
    const summary = useOperationsQuery<InboxSummary>('/staff/notifications/summary')
    const [tab, setTab] = useState('all'),
        [offset, setOffset] = useState(0),
        [busy, setBusy] = useState(false),
        [notice, setNotice] = useState(''),
        [error, setError] = useState(''),
        [selected, setSelected] = useState<InboxRecord>()
    const inbox = useOperationsQuery<InboxRecord[]>(
        '/staff/notifications?limit=' +
            pageSize +
            '&offset=' +
            offset +
            (tab === 'unread' ? '&status=PENDING' : tab === 'action' ? '&actionNeeded=true' : ''),
    )
    const rows = inbox.result.status === 'success' ? inbox.result.data : []
    const pending = rows.filter((row) => row.status === 'PENDING')
    const counts = summary.result.status === 'success' ? summary.result.data : undefined
    const total = tab === 'all' ? counts?.total : tab === 'unread' ? counts?.unread : counts?.actionNeeded
    async function acknowledge(ids: string[]) {
        if (!ids.length || busy) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
            const result = await request<{ acknowledged: number }>('/staff/notifications/acknowledge', {
                method: 'POST',
                body: JSON.stringify({ ids }),
            })
            setNotice(result.acknowledged + ' updates acknowledged.')
            summary.reload()
            inbox.reload()
            if (tab !== 'all') setOffset(0)
            setSelected(undefined)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to acknowledge notifications.')
        } finally {
            setBusy(false)
        }
    }
    const role = state.status === 'signed-in' ? state.user.role : undefined
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Notifications</h1>
                    <p>{counts ? counts.unread + ' unread updates' : 'Your staff updates'}</p>
                </div>
                <Button
                    disabled={busy || !pending.length}
                    onClick={() => void acknowledge(pending.map((row) => row.id))}
                >
                    {busy ? 'Acknowledging…' : 'Acknowledge updates'}
                </Button>
            </header>
            <Tabs
                values={tabs}
                current={tab}
                onChange={(value) => {
                    setTab(value)
                    setOffset(0)
                }}
            />
            {notice && (
                <p role="status" className="inline-notice success">
                    {notice}
                </p>
            )}
            {error && (
                <p role="alert" className="error-message">
                    {error}
                </p>
            )}
            <QueryView query={inbox}>
                {(data) => (
                    <Card title="Recent notifications">
                        <DataTable caption="Staff notifications">
                            <thead>
                                <tr>
                                    <th>Event</th>
                                    <th>Reference</th>
                                    <th>Room / type</th>
                                    <th>Time</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((row) => {
                                    const room =
                                        row.laundry_order?.guest_stay_laundry_order_guest_stay_idToguest_stay
                                            ?.room.room_no
                                    const reference =
                                        row.laundry_order?.order_ref ?? row.invoice?.invoice_no ?? '—'
                                    return (
                                        <tr key={row.id}>
                                            <td>
                                                <strong>{eventLabel(row.event_name)}</strong>
                                            </td>
                                            <td>{reference}</td>
                                            <td>
                                                {room
                                                    ? 'Room ' + room
                                                    : row.laundry_order?.is_internal
                                                      ? 'Internal'
                                                      : displayLabel(
                                                            row.laundry_order?.customer?.customer_type ??
                                                                row.invoice?.invoice_type ??
                                                                '',
                                                        )}
                                            </td>
                                            <td>{formatDateTime(row.created_at)}</td>
                                            <td>
                                                <Badge
                                                    variant={row.status === 'PENDING' ? 'info' : 'neutral'}
                                                >
                                                    {row.status === 'PENDING' ? 'New' : 'Read'}
                                                </Badge>
                                            </td>
                                            <td>
                                                <div className="action-group">
                                                    <button
                                                        className="plain-action table-action"
                                                        onClick={() => setSelected(row)}
                                                    >
                                                        Open →
                                                    </button>
                                                    {row.status === 'PENDING' && (
                                                        <button
                                                            className="plain-action table-action"
                                                            disabled={busy}
                                                            onClick={() => void acknowledge([row.id])}
                                                        >
                                                            Acknowledge
                                                        </button>
                                                    )}
                                                </div>
                                            </td>
                                        </tr>
                                    )
                                })}
                                {!data.length && (
                                    <tr>
                                        <td colSpan={6}>No matching notifications.</td>
                                    </tr>
                                )}
                            </tbody>
                        </DataTable>
                        <footer className="table-footer">
                            Showing {data.length}
                            {total !== undefined ? ' of ' + total : ''} records{' '}
                            <div className="action-group">
                                <Button
                                    variant="secondary"
                                    onClick={() => {
                                        summary.reload()
                                        inbox.reload()
                                    }}
                                >
                                    Refresh
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={offset === 0}
                                    onClick={() => setOffset((value) => Math.max(0, value - pageSize))}
                                >
                                    Previous
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={
                                        total !== undefined
                                            ? offset + pageSize >= total
                                            : data.length < pageSize
                                    }
                                    onClick={() => setOffset((value) => value + pageSize)}
                                >
                                    Next
                                </Button>
                            </div>
                        </footer>
                    </Card>
                )}
            </QueryView>
            {selected && (
                <AdminDialog title={eventLabel(selected.event_name)} onClose={() => setSelected(undefined)}>
                    <p>{formatDateTime(selected.created_at)}</p>
                    {selected.order_id && <OrderPreview id={selected.order_id} />}{' '}
                    {selected.order_id && (role === 'ADMIN' || role === 'CASHIER') && (
                        <Link
                            className="button button--secondary full-width"
                            to={'/staff/'+(role==='ADMIN'?'orders':'intake')+'/' + selected.order_id}
                        >
                            Open order
                        </Link>
                    )}
                    {selected.invoice_id && (role === 'ADMIN' || role === 'CASHIER') && (
                        <Link
                            className="button button--secondary full-width"
                            to={
                                '/staff/billing?search=' +
                                encodeURIComponent(selected.invoice?.invoice_no ?? '')
                            }
                        >
                            Open invoice
                        </Link>
                    )}
                    {selected.event_name === 'HIGH_VALUE_ORDER_APPROVAL_REQUESTED' && role === 'ADMIN' && (
                        <Link className="button button--secondary full-width" to="/staff/approvals">
                            Approval centre
                        </Link>
                    )}
                    <div className="dialog-actions">
                        <Button variant="secondary" onClick={() => setSelected(undefined)}>
                            Close
                        </Button>
                        {selected.status === 'PENDING' && (
                            <Button disabled={busy} onClick={() => void acknowledge([selected.id])}>
                                Acknowledge
                            </Button>
                        )}
                    </div>
                </AdminDialog>
            )}
        </section>
    )
}

function OrderPreview({ id }: { id: string }) {
    const query = useOperationsQuery<OrderDetail>('/staff/workspace/orders/' + id)
    return (
        <QueryView query={query}>
            {(order) => (
                <>
                    <h3>{order.order_ref}</h3>
                    <dl className="record-details">
                        <div>
                            <dt>Status</dt>
                            <dd>{displayLabel(order.status)}</dd>
                        </div>
                        <div>
                            <dt>Service tier</dt>
                            <dd>{order.service_tier?.name ?? '—'}</dd>
                        </div>
                        <div>
                            <dt>Due</dt>
                            <dd>{formatDateTime(order.due_at)}</dd>
                        </div>
                    </dl>
                    <h3>Items</h3>
                    {order.order_item.map((item) => (
                        <p key={item.id}>
                            {item.item_type.name} · {item.service_type.name} ×{' '}
                            {item.verified_qty ?? item.declared_qty}
                        </p>
                    ))}
                </>
            )}
        </QueryView>
    )
}
