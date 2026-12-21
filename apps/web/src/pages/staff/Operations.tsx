import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { DataTable } from '../../components/DataTable'
import { Button } from '../../components/Button'
import { FeedbackState } from '../../components/FeedbackState'
import './operations.css'

interface Summary {
    statuses: { status: string, _count: { _all: number } }[]
    overdue: number
    unassigned: number
    pendingFolios: number
    undelivered: number
    reportCutoff: string | null
}

interface Order {
    id: string
    order_ref: string
    status: string
    source: string
    is_internal: boolean
    customer: { name: string } | null
    guest_stay_laundry_order_guest_stay_idToguest_stay: { room: { room_no: string } } | null
    service_tier: { name: string } | null
    due_at: string | null
    submitted_at: string
}

interface Detail extends Order {
    order_item: {
        id: string
        item_type: { name: string, handling_note: string | null }
        service_type: { name: string }
        declared_qty: number
        verified_qty: number | null
        handoff_qty: number | null
        is_free: boolean
        item_issue: { id: string, issue_type: string, note: string, resolved_at: string | null }[]
    }[]
    order_status_event: { occurred_at: string, to_status: string, actor_type: string }[]
}

const active = ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY']
const pageSize = 20
const clock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short',
})

function label(value: string) {
    return value[0] + value.slice(1).toLowerCase().replaceAll('_', ' ')
}

function Workspace<T>({ path, children }: { path: string, children: (data: T) => ReactNode }) {
    const { request } = useAuth()
    const [attempt, retry] = useState(0)
    const [result, setResult] = useState<{ data: T } | { error: string; denied: boolean }>()

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        request<T>('/staff/workspace/' + path, { signal }).then(data => {
            if (!signal.aborted) setResult({ data })
        }).catch(error => {
            if (signal.aborted) return
            const status = error instanceof ApiError ? error.status : 0
            setResult({
                error: status === 403 ? 'Your session cannot open this workspace.' :
                    status === 404 ? 'Order unavailable.' : 'Unable to load workspace data.',
                denied: status === 403 || status === 404,
            })
        })
        return () => controller.abort()
    }, [path, request, attempt])

    if (!result) return <FeedbackState kind="loading" title="Loading"
        description="Fetching workspace data."
        actions={<Button variant="secondary" disabled>Please wait</Button>} />
    if ('error' in result) return <FeedbackState
        kind={result.denied ? 'denied' : 'offline'}
        title={result.denied ? 'Access denied or unavailable' : 'Unable to load'}
        description={result.error}
        actions={<Button onClick={() => {
            setResult(undefined)
            retry(value => value + 1)
        }}>Retry</Button>} />
    return children(result.data)
}

export function Dashboard() {
    return <section className="operations">
        <header><h1>Operations</h1><Link className="button button--primary" to="/staff/orders">View all orders →</Link></header>
        <Workspace<Summary> path="dashboard">{summary => {
            const counts = new Map(summary.statuses.map(row => [row.status, row._count._all]))
            return <>
                <h2>Active orders</h2>
                <div className="order-counts">{active.map(status =>
                    <Link key={status} to={'/staff/orders?status=' + status}>
                        {label(status)} ↗<strong>{counts.get(status) ?? 0}</strong>
                    </Link>)}</div>
                <h2>Needs attention</h2>
                <dl className="order-panel">{Object.entries({
                    'Overdue orders': summary.overdue,
                    'Received without an assignee': summary.unassigned,
                    'Pending folio postings': summary.pendingFolios,
                    'Undelivered notifications': summary.undelivered,
                }).map(([name, count]) => <div key={name}><dt>{name}</dt>
                    <dd className={count ? 'attention' : ''}>{count}</dd></div>)}</dl>
                <p>Last closed business day · {summary.reportCutoff?.slice(0, 10) ?? 'No closed days yet'}</p>
            </>
        }}</Workspace>
    </section>
}

function customer(order: Order) {
    if (order.is_internal) return 'Internal · Non-billable'
    const room = order.guest_stay_laundry_order_guest_stay_idToguest_stay?.room.room_no
    return [order.customer?.name, room && 'Room ' + room].filter(Boolean).join(' · ') || label(order.source)
}

function Due({ order }: { order: Order }) {
    if (!order.due_at) return order.status === 'REQUESTED' ? 'Awaiting receipt' : '—'
    const date = new Date(order.due_at)
    const late = active.includes(order.status) && order.status !== 'REQUESTED' && date.getTime() < Date.now()
    return <span className={late ? 'attention' : ''}>{late && 'Overdue · '}{clock.format(date)}</span>
}

export function Orders() {
    const { id } = useParams()
    const [params, setParams] = useSearchParams()
    const search = params.get('search')?.trim().slice(0, 120) || ''
    const status = params.get('status') || ''
    const query = new URLSearchParams()
    if (search) query.set('search', search)
    if (active.includes(status)) query.set('status', status)
    const offset = Number(params.get('offset'))
    const start = Number.isInteger(offset) && offset > 0 && offset <= 1000000 ? offset : 0
    query.set('offset', String(start))
    const suffix = '?' + query.toString()
    const path = 'orders' + suffix + '&limit=' + pageSize

    if (id) return <section className="operations">
        <Link to={'/staff/orders' + suffix}>← Back to orders</Link>
        <Workspace<Detail> key={id} path={'orders/' + encodeURIComponent(id)}>
            {order => <OrderDetail order={order} />}
        </Workspace>
    </section>

    return <section className="operations">
        <Link to="/staff">← Dashboard</Link>
        <h1>Orders</h1>
        <form key={suffix} onSubmit={event => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            setParams({ search: String(fields.get('search')).trim(), status: String(fields.get('status')) })
        }}>
            <input aria-label="Search orders" name="search" placeholder="Order, customer, mobile or room" maxLength={120} defaultValue={search}/>
            <select aria-label="Order status" name="status" defaultValue={query.get('status') || ''}>
                <option value="">All statuses</option>
                {active.map(value => <option key={value} value={value}>{label(value)}</option>)}
            </select>
            <Button type="submit">Search</Button><Link to="/staff/orders">Clear</Link>
        </form>
        <Workspace<{ rows: Order[], total: number }> key={path} path={path}>{({ rows, total }) => <>
            {rows.length ? <div className="order-panel"><DataTable caption="Order oversight">
                <thead><tr><th>Order</th><th>Customer</th><th>Tier</th><th>Status</th><th>Due · Colombo</th></tr></thead>
                <tbody>{rows.map(order => <tr key={order.id}>
                    <td><Link to={'/staff/orders/' + order.id + suffix}>{order.order_ref}</Link></td>
                    <td>{customer(order)}</td><td>{order.service_tier?.name ?? '—'}</td>
                    <td>
                        <OrderStatusBadge status={order.status} />
                    </td><td><Due order={order}/></td>
                </tr>)}</tbody>
            </DataTable></div> : <FeedbackState kind="empty" title="No matching results"
                description="Try changing the filters."
                actions={<Link to="/staff/orders" className="button button--primary">Clear filters</Link>} />}
            <footer>
                {start > 0 && <Link to={'?'+ new URLSearchParams({...Object.fromEntries(query), offset: String(Math.max(0, start-pageSize))})}>← Previous</Link>}
                <span>{rows.length > 0 && (start+1) + '–' + (start+rows.length) + ' of '}{total} orders</span>
                {start + pageSize < total && <Link to={'?' + new URLSearchParams({...Object.fromEntries(query), offset: String(start+pageSize)})}>Next →</Link>}
            </footer>
        </>}</Workspace>
    </section>
}

function OrderDetail({ order }: { order: Detail }) {
    return <>
        <h1>{order.order_ref}</h1>
        <div><OrderStatusBadge status={order.status} /></div>
        <p>{customer(order)} · {order.service_tier?.name ?? label(order.source)}</p>
        <p>Submitted {clock.format(new Date(order.submitted_at))} · Due <Due order={order}/> (Colombo)</p>
        <h2>Items</h2>
        <div className="order-panel"><DataTable caption="Order items">
            <thead><tr><th>Item and service</th><th>Declared</th><th>Verified</th><th>Handoff</th></tr></thead>
            <tbody>{order.order_item.map(item => <tr key={item.id}>
                <td>{item.item_type.name} · {item.service_type.name}{item.is_free && ' · Free'}
                    <div>{item.item_type.handling_note}</div>
                    {item.item_issue.map(issue => <div key={issue.id}>
                        {label(issue.issue_type)} · {issue.note} · {issue.resolved_at ? 'Resolved' : 'Open'}
                    </div>)}
                </td>
                <td>{item.declared_qty}</td><td>{item.verified_qty ?? '—'}</td><td>{item.handoff_qty ?? '—'}</td>
            </tr>)}</tbody>
        </DataTable></div>
        <h2>Status history</h2>
        <ol>{order.order_status_event.map((event, index) => <li key={index}>
            {clock.format(new Date(event.occurred_at))} · {label(event.to_status)} · {label(event.actor_type)}
        </li>)}</ol>
    </>
}
