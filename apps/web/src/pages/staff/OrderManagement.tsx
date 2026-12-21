import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import {
    canAssign, categoryLabels, categoryOf, displayLabel, formatDeadline, isOverdue, statuses, totalItems,
    useOperationsQuery, type CatalogLookup, type OrderDetail, type OrderRecord, type StaffRecord,
} from './operations-data'
import { OrderDetailPage } from './OrderDetailPage'
import { AssignmentPanel } from './AssignmentPanel'
import './operations.css'

const pageSize = 10
const validId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const attentionLabels = { overdue: 'Overdue orders', unassigned: 'Awaiting assignment', approval: 'High-value requests', all: 'Priority exceptions' }

function filterQuery(params: URLSearchParams) {
    const query = new URLSearchParams()
    const search = params.get('search')?.trim().slice(0, 120)
    if (search) query.set('search', search)
    const status = params.get('status')
    if (status && [...statuses, 'COMPLETED'].some(value => value === status)) query.set('status', status)
    const category = params.get('category')
    if (category && Object.keys(categoryLabels).includes(category)) query.set('category', category)
    const attention = params.get('attention')
    if (attention && Object.keys(attentionLabels).includes(attention)) query.set('attention', attention)
    for (const field of ['staffId', 'tierId']) {
        const value = params.get(field)
        if (value && validId.test(value)) query.set(field, value)
    }
    const offset = Number(params.get('offset'))
    if (Number.isInteger(offset) && offset > 0 && offset <= 1000000) query.set('offset', String(offset))
    return query
}

export function Orders() {
    const { id } = useParams()
    const [params] = useSearchParams()
    return id ? <OrderDetailPage key={id} id={id} backQuery={filterQuery(params).toString()} /> : <OrderList />
}

function OrderList() {
    const [params, setParams] = useSearchParams()
    const [revision, setRevision] = useState(0)
    const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
    const query = filterQuery(params)
    const suffix = query.toString()
    const offset = Number(query.get('offset') ?? 0)
    const { result, reload } = useOperationsQuery<{ rows: OrderRecord[]; total: number }>(
        '/staff/workspace/orders?' + new URLSearchParams({ ...Object.fromEntries(query), limit: String(pageSize) }), revision,
    )
    const staff = useOperationsQuery<StaffRecord[]>('/staff')
    const tiers = useOperationsQuery<CatalogLookup>('/catalog/admin')
    const selected = params.get('selected')
    const selectedId = selected && validId.test(selected) ? selected :
        result.status === 'success' ? result.data.rows.find(canAssign)?.id : undefined
    const attention = query.get('attention') as keyof typeof attentionLabels | null
    const pageLink = (newOffset: number) => {
        const next = new URLSearchParams(query)
        if (newOffset > 0) next.set('offset', String(newOffset))
        else next.delete('offset')
        return '/staff/orders?' + next.toString()
    }

    function setFilter(name: string, value: string, form?: HTMLFormElement | null) {
        const next = new URLSearchParams(query)
        const draftSearch = form ? String(new FormData(form).get('search') ?? '').trim().slice(0, 120) : null
        if (draftSearch !== null && name !== 'search') {
            if (draftSearch) next.set('search', draftSearch)
            else next.delete('search')
        }
        if (value) next.set(name, value)
        else next.delete(name)
        next.delete('offset')
        setParams(next)
        setMessage(null)
    }

    return (
        <section className="operations">
            <header className="operation-heading">
                <div><h1>Orders</h1><p>All authorized orders · Search, assign and monitor</p></div>
                <Link className="button button--primary" to="/staff/orders?attention=unassigned">Assign staff</Link>
            </header>

            <form key={suffix} className="order-filters" onSubmit={event => {
                event.preventDefault()
                setFilter('search', String(new FormData(event.currentTarget).get('search') ?? '').trim())
            }}>
                <div className="order-search">
                    <input className="form-control" aria-label="Search orders"
                        name="search" placeholder="Reference / room / customer" maxLength={120}
                        defaultValue={query.get('search') ?? ''} />
                    <Button type="submit" variant="secondary">Search</Button>
                </div>
                <select className="form-control" aria-label="Customer type"
                    value={query.get('category') ?? ''} onChange={event => setFilter('category', event.target.value, event.currentTarget.form)}>
                    <option value="">All types</option>
                    {Object.entries(categoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <select className="form-control" aria-label="Order status"
                    value={query.get('status') ?? ''} onChange={event => setFilter('status', event.target.value, event.currentTarget.form)}>
                    <option value="">All status</option>
                    {statuses.map(value => <option key={value} value={value}>{displayLabel(value)}</option>)}
                    <option value="COMPLETED">Completed</option>
                </select>
                <select className="form-control" aria-label="Filter by staff" disabled={staff.result.status !== 'success'}
                    value={query.get('staffId') ?? ''} onChange={event => setFilter('staffId', event.target.value, event.currentTarget.form)}>
                    <option value="">All staff</option>
                    {staff.result.status !== 'success' && query.has('staffId') && <option value={query.get('staffId') ?? ''}>Selected staff</option>}
                    {staff.result.status === 'success' && staff.result.data.map(person =>
                        <option key={person.id} value={person.id}>{person.display_name}{person.is_active ? '' : ' (inactive)'}</option>)}
                </select>
                <select className="form-control" aria-label="Service tier" disabled={tiers.result.status !== 'success'}
                    value={query.get('tierId') ?? ''} onChange={event => setFilter('tierId', event.target.value, event.currentTarget.form)}>
                    <option value="">All tiers</option>
                    {tiers.result.status !== 'success' && query.has('tierId') && <option value={query.get('tierId') ?? ''}>Selected tier</option>}
                    {tiers.result.status === 'success' && tiers.result.data.tiers.map(tier =>
                        <option key={tier.id} value={tier.id}>{tier.name}{tier.is_active ? '' : ' (inactive)'}</option>)}
                </select>
                {suffix && <Link to="/staff/orders" className="table-action" onClick={() => setMessage(null)}>Clear filters</Link>}
            </form>
            {(staff.result.status === 'error' || tiers.result.status === 'error') &&
                <div className="inline-notice" role="alert">Some filter options are unavailable. <Button variant="secondary" onClick={() => {
                    staff.reload(); tiers.reload()
                }}>Retry options</Button></div>}
            {attention && <div className="active-filter"><Badge variant="warning">{attentionLabels[attention]}</Badge>
                <button type="button" onClick={() => setFilter('attention', '')}>Remove attention filter</button></div>}
            {message && <p className={message.failed ? "inline-notice error" : "inline-notice success"} role={message.failed ? "alert" : "status"}>{message.text}</p>}

            <div className="order-workspace">
                <Card title="Order oversight">
                    {result.status === 'loading' && <FeedbackState kind="loading" title="Loading" description="Fetching orders." />}
                    {result.status === 'error' && <FeedbackState kind={result.code === 403 ? 'denied' : 'offline'}
                        title="Unable to load orders" description={result.message} actions={<Button onClick={reload}>Retry</Button>} />}
                    {result.status === 'success' && <>
                        {result.data.rows.length ? <DataTable caption="Order oversight">
                            <thead><tr><th>Reference</th><th>Type</th><th>Items</th><th>Deadline</th><th>Status</th><th>Action</th></tr></thead>
                            <tbody>{result.data.rows.map(order => {
                                const select = new URLSearchParams(query)
                                select.set('selected', order.id)
                                return <tr key={order.id} className={selectedId === order.id ? 'selected-order' : undefined}>
                                    <td><Link className="order-reference" to={'/staff/orders/' + order.id + (suffix ? '?' + suffix : '')}>{order.order_ref}</Link></td>
                                    <td>{categoryOf(order)}</td><td>{totalItems(order)}</td>
                                    <td className={isOverdue(order) ? 'overdue-text' : undefined}>{order.due_at ? formatDeadline(order.due_at) : order.status === 'REQUESTED' ? 'Awaiting receipt' : '—'}</td>
                                    <td><div className="status-stack"><OrderStatusBadge status={order.status} />
                                        {isOverdue(order) && <Badge variant="warning">Overdue</Badge>}
                                        {order.requiresApprovalReview && <Badge variant="warning">Approval</Badge>}</div></td>
                                    <td>{canAssign(order) ? <Link className="table-action" to={'/staff/orders?' + select} onClick={() => setMessage(null)}>Assign →</Link>
                                        : <Link className="table-action" to={'/staff/orders/' + order.id + (suffix ? '?' + suffix : '')}>{order.requiresApprovalReview ? 'Review' : 'View'} →</Link>}</td>
                                </tr>
                            })}</tbody>
                        </DataTable> : <FeedbackState kind="empty" title="No matching results" description="Try changing the filters."
                            actions={<Link className="button button--primary" to="/staff/orders">Clear filters</Link>} />}
                        <footer className="table-footer">
                            <span>{result.data.rows.length ? 'Showing ' + (offset + 1) + '–' + (offset + result.data.rows.length) + ' of ' + result.data.total : '0 records'}</span>
                            <div className="pagination">
                                {offset > 0 && <Link aria-label="Previous page" to={pageLink(Math.max(0, offset - pageSize))}>‹ Previous</Link>}
                                <span>Page {Math.floor(offset / pageSize) + 1}</span>
                                {offset + pageSize < result.data.total && <Link aria-label="Next page" to={pageLink(offset + pageSize)}>Next ›</Link>}
                            </div>
                        </footer>
                    </>}
                </Card>

                {selectedId ? <SelectedOrder key={selectedId} id={selectedId} revision={revision}
                    staff={staff}
                    onAssigned={label => {
                        const next = new URLSearchParams(query)
                        next.set('selected', selectedId)
                        setParams(next, { replace: true })
                        setMessage({ text: label, failed: false })
                        setRevision(value => value + 1)
                    }}
                    onConflict={label => {
                        const next = new URLSearchParams(query)
                        next.set('selected', selectedId)
                        setParams(next, { replace: true })
                        setMessage({ text: label, failed: true })
                        setRevision(value => value + 1)
                        staff.reload()
                    }} />
                    : <Card title="Assignment"><p>Select a received order awaiting assignment.</p>
                        <Link to="/staff/orders?attention=unassigned" className="button button--secondary full-width">Find unassigned orders</Link></Card>}
            </div>
        </section>
    )
}

function SelectedOrder({ id, revision, staff, onAssigned, onConflict }: {
    id: string; revision: number; staff: ReturnType<typeof useOperationsQuery<StaffRecord[]>>
    onAssigned: (message: string) => void
    onConflict: (message: string) => void
}) {
    const query = useOperationsQuery<OrderDetail>('/staff/workspace/orders/' + encodeURIComponent(id), revision)
    if (query.result.status === 'loading') return <FeedbackState kind="loading" title="Loading order" description="Fetching assignment details." />
    if (query.result.status === 'error') return <FeedbackState kind={query.result.code === 403 || query.result.code === 404 ? 'denied' : 'offline'} title="Order unavailable"
        description={query.result.message} actions={<Button onClick={query.reload}>Retry</Button>} />
    return <AssignmentPanel order={query.result.data} staff={staff} onAssigned={onAssigned} onConflict={onConflict} />
}

