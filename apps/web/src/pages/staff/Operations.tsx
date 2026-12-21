import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { categoryOf, displayLabel, formatDate, formatDateTime, formatDeadline, formatLkr, formatTime, useOperationsQuery, type Category } from './operations-data'
import './operations.css'

export { Orders } from './OrderManagement'

interface DashboardData {
    statuses: { status: string; _count: { _all: number } }[]
    overdue: number
    unassigned: number
    processingOverdue: number
    approvalRequests: number
    pendingFolios: number
    undelivered: number
    businessDate: string | null
    reportCutoff: string | null
    updatedAt: string
    exceptions: {
        id: string; order_ref: string; status: string; is_internal: boolean; due_at: string | null
        customer: { customer_type: Category } | null
        kind: 'overdue' | 'approval' | 'unassigned'
        staff_user_laundry_order_processing_staff_idTostaff_user: { display_name: string } | null
        staff_user_laundry_order_intake_staff_idTostaff_user: { display_name: string } | null
    }[]
    pendingFolioRows: {
        id: string; status: string; amount_lkr: string; guest_stay: { room: { room_no: string } }
        invoice_folio_posting_invoice_idToinvoice: { invoice_no: string; invoice_line: { laundry_order: { id: string; order_ref: string } }[] }
    }[]
    failedNotificationRows: {
        id: string; event_name: string; channel: string; attempt_count: number; created_at: string
        laundry_order: { id: string; order_ref: string } | null
        invoice: { invoice_no: string } | null
    }[]
}

const exceptionLabels = { overdue: 'Overdue', approval: 'Approval requested', unassigned: 'Awaiting assignment' }

export function Dashboard() {
    const { result, reload } = useOperationsQuery<DashboardData>('/staff/workspace/dashboard')
    const [preview, setPreview] = useState<'orders' | 'folios' | 'notifications'>('orders')
    const data = result.status === 'success' ? result.data : null

    return (
        <section className="operations dashboard-page">
            <header className="operation-heading">
                <div>
                    <h1>Operations dashboard</h1>
                    <p>{data
                        ? (data.businessDate ? 'Business date: ' + formatDate(data.businessDate) : 'No open business day') + ' · Updated ' + formatTime(data.updatedAt)
                        : 'Live laundry operations'}</p>
                </div>
                <div className="action-group">
                    <Button variant="secondary" disabled={result.status === 'loading'} onClick={reload}>Refresh</Button>
                    <Link className="button button--primary" to="/staff/orders?attention=all">Review exceptions</Link>
                </div>
            </header>
            {result.status === 'loading' && <FeedbackState kind="loading" title="Loading" description="Fetching live operations." />}
            {result.status === 'error' && <FeedbackState kind={result.code === 403 ? 'denied' : 'offline'}
                title="Unable to load dashboard" description={result.message} actions={<Button onClick={reload}>Retry</Button>} />}
            {data && <DashboardContent data={data} preview={preview} setPreview={setPreview} />}
        </section>
    )
}

function DashboardContent({ data, preview, setPreview }: {
    data: DashboardData
    preview: 'orders' | 'folios' | 'notifications'
    setPreview: (value: 'orders' | 'folios' | 'notifications') => void
}) {
    const counts = new Map(data.statuses.map(entry => [entry.status, entry._count._all]))
    const count = (status: string) => counts.get(status) ?? 0
    const completed = count('DELIVERED') + count('COLLECTED')
    const metrics = [
        { label: 'Requests', status: 'REQUESTED', value: count('REQUESTED'), note: 'Awaiting physical receipt' },
        { label: 'Received', status: 'RECEIVED', value: count('RECEIVED'), note: data.unassigned + ' unassigned' },
        { label: 'In processing', status: 'PROCESSING', value: count('PROCESSING'), note: data.processingOverdue + ' overdue' },
        { label: 'Ready', status: 'READY', value: count('READY'), note: 'Delivery / collection' },
    ]
    const workload = [
        ...metrics.map(metric => ({ ...metric, label: metric.status === 'REQUESTED' ? 'Requested' : displayLabel(metric.status) })),
        { label: 'Completed', status: 'COMPLETED', value: completed, note: '' },
    ]
    const maximum = Math.max(1, ...workload.map(item => item.value))
    return (
        <>
            <div className="metrics-grid">
                {metrics.map(metric => <Link key={metric.status}
                    className={'metric-card' + (metric.status === 'READY' ? ' metric-ready' : '')}
                    to={'/staff/orders?status=' + metric.status}>
                    <span>{metric.label}</span>
                    <strong>{metric.value}</strong>
                    <small>{metric.note}</small>
                </Link>)}
            </div>

            <div className="dashboard-grid">
                <Card title="Order workload">
                    <div className="workload">
                        {workload.map(item => <Link key={item.status} className="workload-row"
                            to={'/staff/orders?status=' + item.status}>
                            <span>{item.label}</span>
                            <span className="workload-track" aria-hidden="true">
                                <span className={item.status === 'READY' || item.status === 'COMPLETED' ? 'workload-fill success' : 'workload-fill'}
                                    style={{ width: (item.value / maximum * 100) + '%' }} />
                            </span>
                            <strong>{item.value}</strong>
                        </Link>)}
                    </div>
                </Card>

                <Card title="Needs attention">
                    <div className="attention-list">
                        <Link to="/staff/orders?attention=overdue"><span>Overdue orders</span><Badge variant="warning">{data.overdue}</Badge><b aria-hidden="true">→</b></Link>
                        <Link to="/staff/orders?attention=unassigned"><span>Unassigned orders</span><Badge variant="info">{data.unassigned}</Badge><b aria-hidden="true">→</b></Link>
                        <Link to="/staff/orders?attention=approval"><span>High-value approvals</span><Badge variant="warning">{data.approvalRequests}</Badge><b aria-hidden="true">→</b></Link>
                        <button type="button" onClick={() => setPreview('folios')} aria-pressed={preview === 'folios'}><span>Pending folio charges</span><Badge variant="warning">{data.pendingFolios}</Badge><b aria-hidden="true">→</b></button>
                        <button type="button" onClick={() => setPreview('notifications')} aria-pressed={preview === 'notifications'}><span>Failed notifications</span><Badge variant="danger">{data.undelivered}</Badge><b aria-hidden="true">→</b></button>
                    </div>
                </Card>
            </div>

            {preview === 'orders' ? <Card title="Priority exceptions">
                {data.exceptions.length ? <DataTable caption="Priority order exceptions">
                    <thead><tr><th>Order</th><th>Issue</th><th>Type</th><th>Owner</th><th>Deadline</th><th>Action</th></tr></thead>
                    <tbody>{data.exceptions.map(order => <tr key={order.id + order.kind}>
                        <td><strong>{order.order_ref}</strong></td><td>{exceptionLabels[order.kind]}</td>
                        <td>{categoryOf(order)}</td>
                        <td>{order.kind === 'unassigned' ? 'Admin' : order.staff_user_laundry_order_processing_staff_idTostaff_user?.display_name ??
                            order.staff_user_laundry_order_intake_staff_idTostaff_user?.display_name ?? 'Unassigned'}</td>
                        <td>{formatDeadline(order.due_at)}</td>
                        <td><Link className="table-action" to={order.kind === 'unassigned'
                            ? '/staff/orders?attention=unassigned&selected=' + order.id
                            : '/staff/orders/' + order.id}>{order.kind === 'unassigned' ? 'Assign' : 'Review'} →</Link></td>
                    </tr>)}</tbody>
                </DataTable> : <p className="empty-inline">No priority order exceptions.</p>}
            </Card> : <Card title={preview === 'folios' ? 'Pending folio charges' : 'Failed notifications'}>
                <div className="preview-toolbar">
                    <Button variant="secondary" onClick={() => setPreview('orders')}>Back to priority exceptions</Button>
                    <span className="text-muted">Showing up to 10 records</span>
                </div>
                {preview === 'folios' ? <DataTable caption="Pending folio charges">
                    <thead><tr><th>Invoice</th><th>Room</th><th>Amount</th><th>Status</th><th>Orders</th></tr></thead>
                    <tbody>{data.pendingFolioRows.map(folio => <tr key={folio.id}>
                        <td>{folio.invoice_folio_posting_invoice_idToinvoice.invoice_no}</td>
                        <td>{folio.guest_stay.room.room_no}</td><td>{formatLkr(folio.amount_lkr)}</td>
                        <td><Badge variant="warning">{displayLabel(folio.status)}</Badge></td>
                        <td>{folio.invoice_folio_posting_invoice_idToinvoice.invoice_line.map(line => <Link key={line.laundry_order.id}
                            className="table-action related-link" to={'/staff/orders/' + line.laundry_order.id}>{line.laundry_order.order_ref} →</Link>)}</td>
                    </tr>)}
                    {!data.pendingFolioRows.length && <tr><td colSpan={5}>No pending folio charges.</td></tr>}</tbody>
                </DataTable> : <DataTable caption="Failed notifications">
                    <thead><tr><th>Event</th><th>Channel</th><th>Attempts</th><th>Created</th><th>Reference</th></tr></thead>
                    <tbody>{data.failedNotificationRows.map(row => <tr key={row.id}>
                        <td>{displayLabel(row.event_name)}</td><td>{displayLabel(row.channel)}</td><td>{row.attempt_count}</td>
                        <td>{formatDateTime(row.created_at)}</td><td>{row.laundry_order ? <Link className="table-action" to={'/staff/orders/' + row.laundry_order.id}>{row.laundry_order.order_ref} →</Link> : row.invoice?.invoice_no ?? '—'}</td>
                    </tr>)}
                    {!data.failedNotificationRows.length && <tr><td colSpan={5}>No failed notifications.</td></tr>}</tbody>
                </DataTable>}
            </Card>}
            <p className="report-cutoff">{data.reportCutoff
                ? 'Reports through ' + formatDate(data.reportCutoff) + ' · Last closed day'
                : 'No closed business day yet · Reports unavailable'}</p>
        </>
    )
}
