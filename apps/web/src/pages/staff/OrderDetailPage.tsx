import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { AssignmentPanel } from './AssignmentPanel'
import {
    categoryOf, customerLabel, displayLabel, formatDateTime, formatLkr, isOverdue, totalItems,
    useOperationsQuery, type ApprovalPreview, type OrderDetail, type StaffRecord,
} from './operations-data'

export function OrderDetailPage({ id, backQuery }: { id: string; backQuery: string }) {
    const [revision, setRevision] = useState(0)
    const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
    const { result, reload } = useOperationsQuery<OrderDetail>('/staff/workspace/orders/' + encodeURIComponent(id), revision)
    const staff = useOperationsQuery<StaffRecord[]>('/staff')
    const order = result.status === 'success' ? result.data : null
    const back = '/staff/orders' + (backQuery ? '?' + backQuery : '')

    return (
        <section className="operations">
            <header className="operation-heading">
                <div>
                    <Link className="table-action" to={back}>← Back to orders</Link>
                    <h1>{order ? 'Order ' + order.order_ref : 'Order detail'}</h1>
                    {order && <p>{categoryOf(order)} · {customerLabel(order)} · {order.service_tier?.name ?? '—'}</p>}
                </div>
                <div className="action-group">
                    {order && <OrderStatusBadge status={order.status} />}
                    <Button variant="secondary" disabled={result.status === 'loading'} onClick={reload}>Refresh</Button>
                </div>
            </header>
            {message && <div role={message.failed ? "alert" : "status"} className={message.failed ? "inline-notice error" : "inline-notice success"}>{message.text}</div>}
            {result.status === 'loading' && <FeedbackState kind="loading" title="Loading order" description="Fetching order details." />}
            {result.status === 'error' && <FeedbackState kind={result.code === 403 || result.code === 404 ? 'denied' : 'offline'}
                title="Order unavailable" description={result.message} actions={<><Button onClick={reload}>Retry</Button>
                    <Link to={back} className="button button--secondary">Return to orders</Link></>} />}
            {order && <>
                <OrderProgress status={order.status} />
                {order.handling_note && <Card title="Special handling"><p className="order-handling-note">{order.handling_note}</p></Card>}
                <div className="order-workspace detail-workspace">
                    <div className="detail-column">
                        <OrderItems order={order} />
                        <OrderHistory order={order} />
                    </div>
                    <div className="detail-column">
                        <AssignmentPanel key={order.id} order={order} staff={staff}
                            onAssigned={text => { setMessage({ text, failed: false }); setRevision(value => value + 1) }}
                            onConflict={text => { setMessage({ text, failed: true }); setRevision(value => value + 1); staff.reload() }} />
                        <Card title="Order details">
                            <dl className="record-details">
                                <div><dt>Submitted</dt><dd>{formatDateTime(order.submitted_at)}</dd></div>
                                <div><dt>Received</dt><dd>{formatDateTime(order.received_at)}</dd></div>
                                <div><dt>Deadline</dt><dd className={isOverdue(order) ? 'overdue-text' : undefined}>{formatDateTime(order.due_at)}</dd></div>
                                <div><dt>Completed</dt><dd>{formatDateTime(order.completed_at)}</dd></div>
                                <div><dt>Tier</dt><dd>{order.service_tier?.name ?? '—'}</dd></div>
                                <div><dt>Items</dt><dd>{totalItems(order)}</dd></div>
                                <div><dt>Source</dt><dd>{displayLabel(order.source)}</dd></div>
                                <div><dt>Intake staff</dt><dd>{staff.result.status === 'success'
                                    ? staff.result.data.find(person => person.id === order.intake_staff_id)?.display_name ?? '—' : '—'}</dd></div>
                            </dl>
                            {isOverdue(order) && <div className="inline-notice warning">Order has exceeded its deadline.</div>}
                        </Card>
                        <OrderBilling order={order} />
                    </div>
                </div>
            </>}
        </section>
    )
}

function OrderProgress({ status }: { status: string }) {
    const steps = [
        { key: 'REQUESTED', label: 'Requested' }, { key: 'RECEIVED', label: 'Verified' },
        { key: 'PROCESSING', label: 'Processing' }, { key: 'READY', label: 'Ready' },
        { key: 'COMPLETED', label: 'Completed' },
    ]
    const lifecycle = status === 'DELIVERED' || status === 'COLLECTED' ? 'COMPLETED' : status
    const active = steps.findIndex(step => step.key === lifecycle)
    return <Card title="Order progress">
        {status === 'CANCELLED' ? <div className="inline-notice warning">Order cancelled. See the status history below.</div> :
            <ol className="order-progress" aria-label="Order progress">
                {steps.map((step, index) => <li key={step.key} className={index <= active ? 'progress-step reached' : 'progress-step'}
                    aria-current={index === active ? 'step' : undefined}>
                    <span aria-hidden="true">{index < active ? '✓' : index + 1}</span>
                    <strong>{step.label}</strong>
                </li>)}
            </ol>}
    </Card>
}

function OrderItems({ order }: { order: OrderDetail }) {
    return <Card title="Order items">
        <DataTable caption="Declared, verified and returned garments">
            <thead><tr><th>Item / service</th><th>Declared</th><th>Verified</th><th>Returned</th><th>Condition</th>
                {!order.is_internal && <th>Captured unit rate</th>}</tr></thead>
            <tbody>{order.order_item.map(item => {
                const meta = order.adminDetails?.items.find(row => row.id === item.id)
                return <tr key={item.id}>
                    <td><strong>{item.item_type.name}</strong><small className="table-secondary">{item.service_type.name}</small>
                        {item.item_type.handling_note && <small className="table-secondary">{item.item_type.handling_note}</small>}</td>
                    <td>{item.declared_qty}</td><td>{item.verified_qty ?? '—'}</td><td>{item.handoff_qty ?? '—'}</td>
                    <td>{item.item_issue.length ? <Badge variant={item.item_issue.some(issue => !issue.resolved_at) ? 'warning' : 'success'}>
                        {item.item_issue.some(issue => !issue.resolved_at) ? 'Open issue' : 'Resolved'}
                    </Badge> : <Badge>No issue</Badge>}</td>
                    {!order.is_internal && <td>{item.is_free ? 'Free return' : meta ? formatLkr(meta.unitPriceLkr) : '—'}</td>}
                </tr>
            })}</tbody>
        </DataTable>
        {order.order_item.some(item => item.item_issue.length > 0 || order.adminDetails?.items.find(row => row.id === item.id)?.countChanges.length) && (
            <section className="item-evidence">
                <h3>Item evidence and count corrections</h3>
                {order.order_item.map(item => {
                    const meta = order.adminDetails?.items.find(row => row.id === item.id)
                    return <div key={item.id}>
                        {item.item_issue.map(issue => <article className="issue-record" key={issue.id}>
                            <div className="action-group"><strong>{item.item_type.name} · {displayLabel(issue.issue_type)}</strong>
                                <Badge variant={issue.resolved_at ? 'success' : 'warning'}>{issue.resolved_at ? 'Resolved' : 'Open'}</Badge></div>
                            <p>{issue.note}</p><small>Reported {formatDateTime(issue.reported_at)}</small>
                            {issue.resolution_note && <p>Resolution: {issue.resolution_note}</p>}
                            {meta?.issues.find(row => row.id === issue.id)?.hasPhoto && <EvidencePhoto issueId={issue.id} />}
                        </article>)}
                        {meta?.countChanges.map(change => <article className="issue-record" key={change.id}>
                            <strong>{item.item_type.name} · {change.old_qty} → {change.new_qty}</strong><p>{change.reason}</p>
                            <small>{change.staff_user.display_name} · {formatDateTime(change.changed_at)}</small>
                        </article>)}
                    </div>
                })}
            </section>
        )}
        {order.is_internal && <div className="inline-notice">Internal laundry · Non-billable</div>}
    </Card>
}

function EvidencePhoto({ issueId }: { issueId: string }) {
    const { request } = useAuth()
    const [open, setOpen] = useState(false)
    const [result, setResult] = useState<{ url: string } | { error: true }>()
    useEffect(() => {
        if (!open) return
        const controller = new AbortController()
        let url: string | undefined
        request<Blob>('/staff/photos/issues/' + encodeURIComponent(issueId), { signal: controller.signal, responseType: 'blob' })
            .then(blob => {
                if (!controller.signal.aborted) {
                    url = URL.createObjectURL(blob)
                    setResult({ url })
                }
            }).catch(() => {
                if (!controller.signal.aborted) setResult({ error: true })
            })
        return () => {
            controller.abort()
            if (url) URL.revokeObjectURL(url)
        }
    }, [open, issueId, request])

    return <div className="evidence-photo">
        <Button variant="secondary" onClick={() => { setResult(undefined); setOpen(value => !value) }}>
            {open ? 'Hide photo' : 'View photo evidence'}
        </Button>
        {open && (!result ? <p role="status">Loading photo…</p> : 'error' in result
            ? <p role="alert">Photo unavailable. Close and retry.</p>
            : <img src={result.url} alt="Recorded garment issue evidence" />)}
    </div>
}

function OrderHistory({ order }: { order: OrderDetail }) {
    return <Card title="Status history">
        {order.order_status_event.length ? <ol className="order-history">
            {order.order_status_event.map((event, index) => <li key={event.occurred_at + index}>
                <OrderStatusBadge status={event.to_status} />
                <span>{formatDateTime(event.occurred_at)}</span>
                <small>{displayLabel(event.actor_type)}</small>
            </li>)}
        </ol> : <p>No status events recorded.</p>}
    </Card>
}

function OrderBilling({ order }: { order: OrderDetail }) {
    if (order.is_internal) return <Card title="Billing"><Badge variant="neutral">Non-billable</Badge></Card>
    const invoices = order.adminDetails?.invoices ?? []
    return <Card title="Billing">
        {invoices.length > 0 ? <div className="related-invoices">
            {invoices.map(invoice => <div key={invoice.id}>
                <strong>{invoice.invoice_no}</strong><Badge>{displayLabel(invoice.status)}</Badge>
                <p>Invoice total: {formatLkr(invoice.total_lkr)}</p>
            </div>)}
        </div> : ['READY', 'COLLECTED'].includes(order.status) ? <ApprovalDetails id={order.id} /> :
            <p>Final billing is completed at the applicable handoff or corporate billing cycle.</p>}
    </Card>
}

function ApprovalDetails({ id }: { id: string }) {
    const { result, reload } = useOperationsQuery<ApprovalPreview>('/staff/billing/orders/' + encodeURIComponent(id) + '/approval')
    if (result.status === 'loading') return <p role="status">Loading billing preview…</p>
    if (result.status === 'error') return <><p role="alert">Current approval preview is unavailable. Check billing configuration.</p>
        <Button variant="secondary" onClick={reload}>Retry</Button></>
    const data = result.data
    return <>
        <Badge variant={data.required && !data.approved ? 'warning' : 'success'}> {data.required ? data.approved ? 'Approved' : 'Approval required' : 'Approval not required'} </Badge>
        <dl className="record-details"><div><dt>Subtotal</dt><dd>{formatLkr(data.subtotalLkr)}</dd></div>
            <div><dt>Estimated tax</dt><dd>{formatLkr(data.taxLkr)}</dd></div>
            <div><dt>Estimated total</dt><dd>{formatLkr(data.totalLkr)}</dd></div>
            <div><dt>Approval threshold</dt><dd>{formatLkr(data.thresholdLkr)}</dd></div>
        </dl>
        <p>Server-calculated estimate · Final invoice not issued.</p>
    </>
}
