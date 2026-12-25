import { lazy, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Badge } from '../../components/Badge'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { Filter, QueryView } from './ConfigurationShared'
import {
    categoryOf,
    customerLabel,
    displayLabel,
    formatDateTime,
    formatDeadline,
    isOverdue,
    totalItems,
    useOperationsQuery,
} from './operations-data'
import {
    counterCategories,
    counterDate,
    type CounterOrder,
    type CounterSummary,
    type CounterTier,
} from './counter-data'
import { StaffModulePage } from './StaffModulePage'

const CounterOrderDetail = lazy(() => import('./CounterOrderDetail').then(module => ({ default: module.CounterOrderDetail })))

const statuses = [
    { value: '', label: 'All statuses' },
    { value: 'active', label: 'Active orders' },
    ...['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY', 'COMPLETED', 'CANCELLED'].map((value) => ({
        value,
        label: displayLabel(value),
    })),
]
const pageSize = 15

export function CounterIntakePage() {
    const { state } = useAuth()
    const { id } = useParams()
    if (state.status !== 'signed-in' || !['CASHIER','ROOM_BOY'].includes(state.user.role))
        return <StaffModulePage title="Orders" />
    return id ? <CounterOrderDetail key={id} id={id} /> : <CounterQueuePage roomBoy={state.user.role==='ROOM_BOY'}/>
}
export function CounterHandoffPage() {
    const { state } = useAuth()
    const { id } = useParams()
    if (state.status !== 'signed-in' || !['CASHIER','ROOM_BOY'].includes(state.user.role))
        return <StaffModulePage title="Delivery & collection" />
    return id ? <CounterOrderDetail key={id} id={id} handoff /> : <CounterQueuePage ready roomBoy={state.user.role==='ROOM_BOY'} />
}

export function CounterQueuePage({ ready = false, roomBoy = false }: { ready?: boolean; roomBoy?: boolean }) {
    const [params, setParams] = useSearchParams()
    const [search, setSearch] = useState(params.get('search') ?? '')
    const [category, setCategory] = useState(roomBoy?'GUEST':params.get('category') ?? '')
    const [status, setStatus] = useState(params.get('status') ?? (roomBoy?'REQUESTED':'active'))
    const [source, setSource] = useState(params.get('source') ?? '')
    const [tier, setTier] = useState(''),
        [from, setFrom] = useState(''),
        [to, setTo] = useState(''),
        [overdue, setOverdue] = useState(false),
        [today, setToday] = useState(false),
        [offset, setOffset] = useState(0)
    const summary = useOperationsQuery<CounterSummary>('/staff/workspace/counter-summary')
    const tiers = useOperationsQuery<CounterTier[]>('/catalog/tiers')
    const filters = new URLSearchParams({
        limit: String(pageSize),
        offset: String(offset),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(category ? { category } : {}),
        ...(ready
            ? { status: 'READY' }
            : status === 'active'
              ? { active: 'true' }
              : status
                ? { status }
                : {}),
        ...(source ? { source } : {}),
        ...(tier ? { tierId: tier } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(overdue ? { attention: 'overdue' } : {}),
        ...(ready && today ? { readyFrom: counterDate() } : {}),
    })
    const queue = useOperationsQuery<{ rows: CounterOrder[]; total: number }>(
        '/staff/workspace/orders?' + filters,
    )
    function change(setter: (value: string) => void, value: string) {
        setter(value)
        setOffset(0)
    }
    function findQr() {
        setSource('QR')
        setStatus('REQUESTED')
        setOffset(0)
        setParams({ source: 'QR', status: 'REQUESTED' })
        document.getElementById('counter-search')?.focus()
    }
    const data = summary.result.status === 'success' ? summary.result.data : undefined
    const activeCount = data ? Object.values(data.statuses).reduce((sum, count) => sum + count, 0) : null
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>{roomBoy?(ready?'Ready for guest delivery':'My requests'):ready ? 'Ready for collection' : 'Orders'}</h1>
                    <p>
                        {roomBoy?(ready?'Confirm physical delivery to the assigned guest':'Manage assigned guest pickups, processing and deliveries'):ready
                            ? 'Confirm handoff before charging or closing'
                            : activeCount === null
                              ? 'Counter order queue'
                              : activeCount + ' active requests'}
                    </p>
                </div>
                <div className="action-group">
                    {!ready && (
                        <>
                            <Button variant="secondary" onClick={findQr}>
                                Find QR order
                            </Button>
                            <Link to={roomBoy?'/staff/new-guest-request':'/staff/new-order'} className="button button--primary">
                                {roomBoy?'New guest request':'New order'}
                            </Link>
                        </>
                    )}
                    <Button
                        variant="secondary"
                        onClick={() => {
                            queue.reload()
                            summary.reload()
                        }}
                    >
                        Refresh
                    </Button>
                </div>
            </header>
            <QueryView query={summary}>
                {(stats) => (
                    <div className={'metrics-grid ' + (ready ? 'three-metrics' : '')}>
                        {roomBoy?<><Link className="metric-card monitor-metric" to="/staff/intake?status=REQUESTED" onClick={()=>{setStatus('REQUESTED');setOffset(0)}}><span>Awaiting pickup</span><strong>{stats.statuses.REQUESTED??0}</strong></Link><Link className="metric-card monitor-metric" to="/staff/handoff"><span>Ready to deliver</span><strong>{stats.guestInternal}</strong></Link></>:ready
                            ? [
                                  {
                                      label: 'Walk-in orders',
                                      count: stats.walkIn,
                                      note: 'Payment required',
                                      value: 'WALK_IN',
                                  },
                                  {
                                      label: 'Corporate',
                                      count: stats.corporate,
                                      note: 'Account billing',
                                      value: 'CORPORATE',
                                  },
                                  {
                                      label: 'Guest / internal',
                                      count: stats.guestInternal,
                                      note: 'Handoff',
                                      value: '',
                                  },
                              ].map((metric) => (
                                  <button
                                      className="metric-card monitor-metric"
                                      key={metric.label}
                                      disabled={!metric.value}
                                      onClick={() => change(setCategory, metric.value)}
                                  >
                                      <span>{metric.label}</span>
                                      <strong>{metric.count}</strong>
                                      <small>{metric.note}</small>
                                  </button>
                              ))
                            : [
                                  {
                                      label: 'Awaiting handover',
                                      status: 'REQUESTED',
                                      note: stats.newQr + ' new QR requests',
                                  },
                                  { label: 'Received', status: 'RECEIVED', note: 'Verified physically' },
                                  { label: 'In processing', status: 'PROCESSING', note: 'Laundry work' },
                                  { label: 'Ready', status: 'READY', note: 'Ready to collect' },
                              ].map((metric) => (
                                  <button
                                      key={metric.status}
                                      className={
                                          'metric-card monitor-metric ' +
                                          (metric.status === 'READY' ? 'reconciled-metric' : '')
                                      }
                                      onClick={() => {
                                          setStatus(metric.status)
                                          setOffset(0)
                                      }}
                                  >
                                      <span>{metric.label}</span>
                                      <strong>{stats.statuses[metric.status] ?? 0}</strong>
                                      <small>{metric.note}</small>
                                  </button>
                              ))}
                    </div>
                )}
            </QueryView>
            <div className="admin-filters">
                <input
                    id="counter-search"
                    className="form-control search-input"
                    aria-label="Search orders"
                    placeholder="Order reference / mobile / company"
                    value={search}
                    onChange={(e) => change(setSearch, e.target.value)}
                />
                {!roomBoy&&<Filter
                    label="Customer type"
                    value={category}
                    onChange={(value) => change(setCategory, value)}
                    options={counterCategories}
                />}
                {!ready && (
                    <Filter
                        label="Status"
                        value={status}
                        onChange={(value) => change(setStatus, value)}
                        options={statuses}
                    />
                )}
                <Filter
                    label="Tier"
                    value={tier}
                    onChange={(value) => change(setTier, value)}
                    options={[
                        { value: '', label: 'All tiers' },
                        ...(tiers.result.status === 'success'
                            ? tiers.result.data.map((t) => ({ value: t.id, label: t.name }))
                            : []),
                    ]}
                />
                <Filter
                    label="Source"
                    value={source}
                    onChange={(value) => change(setSource, value)}
                    options={[
                        { value: '', label: 'All sources' },
                        { value: 'QR', label: 'QR' },
                        { value: 'STAFF', label: 'Staff' },
                    ]}
                />
                {ready ? (
                    <label className="check-filter">
                        <input
                            type="checkbox"
                            checked={today}
                            onChange={(e) => {
                                setToday(e.target.checked)
                                setOffset(0)
                            }}
                        />
                        Ready today
                    </label>
                ) : (
                    <>
                        <input
                            type="date"
                            className="form-control"
                            aria-label="Submitted from"
                            value={from}
                            onChange={(e) => change(setFrom, e.target.value)}
                        />
                        <input
                            type="date"
                            className="form-control"
                            aria-label="Submitted until"
                            value={to}
                            onChange={(e) => change(setTo, e.target.value)}
                        />
                    </>
                )}
                <label className="check-filter">
                    <input
                        type="checkbox"
                        checked={overdue}
                        onChange={(e) => {
                            setOverdue(e.target.checked)
                            setOffset(0)
                        }}
                    />
                    Overdue only
                </label>
            </div>
            <QueryView query={queue}>
                {(result) => (
                    <Card title={ready ? 'Ready orders' : 'Order queue'}>
                        <DataTable caption={ready ? 'Ready for collection' : 'Counter orders'}>
                            <thead>
                                <tr>
                                    <th>Reference</th>
                                    <th>Customer</th>
                                    {!ready && <th>Source</th>}
                                    <th>Items</th>
                                    <th>Tier</th>
                                    {ready && <th>Ready at</th>}
                                    <th>Due</th>
                                    <th>{ready ? 'Billing' : 'Status'}</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {result.rows.map((order) => (
                                    <tr key={order.id}>
                                        <td>
                                            <strong>{order.order_ref}</strong>
                                            <small>{formatDateTime(order.submitted_at)}</small>
                                        </td>
                                        <td>
                                            {customerLabel(order)}
                                            <small>{categoryOf(order)}</small>
                                        </td>
                                        {!ready && (
                                            <td>
                                                {order.source === 'QR' ? 'QR' : 'Staff'}
                                                {order.source === 'QR' && order.status === 'REQUESTED' && (
                                                    <small>New request</small>
                                                )}
                                            </td>
                                        )}
                                        <td>{totalItems(order)}</td>
                                        <td>{order.service_tier?.name ?? '—'}</td>
                                        {ready && (
                                            <td>
                                                {formatDateTime(
                                                    order.order_status_event?.[0]?.occurred_at ?? null,
                                                )}
                                            </td>
                                        )}
                                        <td className={isOverdue(order) ? 'overdue-text' : undefined}>
                                            {formatDeadline(order.due_at)}
                                            {isOverdue(order) && <small>Overdue</small>}
                                        </td>
                                        <td>
                                            {ready ? (
                                                <Badge variant={order.is_internal ? 'neutral' : 'info'}>
                                                    {order.is_internal
                                                        ? 'Non-billable'
                                                        : order.customer?.customer_type === 'CORPORATE'
                                                          ? 'Account billing'
                                                          : order.customer?.customer_type === 'GUEST'
                                                            ? 'Guest folio'
                                                            : 'Payment due'}
                                                </Badge>
                                            ) : (
                                                <OrderStatusBadge status={order.status} />
                                            )}
                                        </td>
                                        <td>
                                            <Link
                                                className="table-action"
                                                to={
                                                    '/staff/' +
                                                    (ready ? 'handoff' : 'intake') +
                                                    '/' +
                                                    order.id
                                                }
                                            >
                                                {ready
                                                    ? order.is_internal ? 'Collect' : order.customer?.customer_type === 'WALK_IN' ? 'Open bill' : order.customer?.customer_type === 'GUEST' ? 'Deliver' : 'Handover'
                                                    : order.status === 'REQUESTED'
                                                      ? 'Verify'
                                                      : 'View'}{' '}
                                                →
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                                {!result.rows.length && (
                                    <tr>
                                        <td colSpan={9}>No matching orders.</td>
                                    </tr>
                                )}
                            </tbody>
                        </DataTable>
                        <footer className="table-footer">
                            Showing {result.rows.length} of {result.total} records{' '}
                            <div className="action-group">
                                <Button
                                    variant="secondary"
                                    disabled={offset === 0}
                                    onClick={() => setOffset((value) => Math.max(0, value - pageSize))}
                                >
                                    Previous
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={offset + pageSize >= result.total}
                                    onClick={() => setOffset((value) => value + pageSize)}
                                >
                                    Next
                                </Button>
                            </div>
                        </footer>
                    </Card>
                )}
            </QueryView>
            {!ready && (
                <div className="action-group">
                    <Link className="button button--primary" to="/staff/new-order?type=WALK_IN">
                        New walk-in
                    </Link>
                    <Link className="button button--secondary" to="/staff/new-order?type=CORPORATE">
                        New corporate
                    </Link>
                    <Link className="button button--secondary" to="/staff/internal">
                        Internal order
                    </Link>
                    <Link className="button button--secondary" to="/staff/handoff">
                        Ready queue
                    </Link>
                    <Link className="button button--secondary" to="/staff/notifications">
                        Notifications
                    </Link>
                </div>
            )}
        </section>
    )
}
