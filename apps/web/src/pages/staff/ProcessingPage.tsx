import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Badge } from '../../components/Badge'
import { DataTable } from '../../components/DataTable'
import { ConfirmDialog, AdminDialog } from '../../components/AdminDialog'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { Filter, QueryView, SaveDialog, input } from './ConfigurationShared'
import {
    categoryOf,
    displayLabel,
    formatDateTime,
    formatDeadline,
    isOverdue,
    totalItems,
    useOperationsQuery,
    type OrderItem,
} from './operations-data'
import { counterCategories, type CounterOrder, type CounterTier } from './counter-data'
import { Progress, EvidenceButton } from './OrderWorkflowShared'

type ProcessingOrder = CounterOrder & {
    processingDetails?: {
        id: string
        issues: { id: string; hasPhoto: boolean; reportedBy: string; resolvedBy: string | null }[]
    }[]
}
type Result = { rows: ProcessingOrder[]; total: number }
const pageSize = 15
const statusOptions = [
    { value: 'WORKING', label: 'Assigned work' },
    ...['RECEIVED', 'PROCESSING', 'READY', 'COMPLETED'].map((value) => ({
        value,
        label: displayLabel(value),
    })),
]
function destination(order: CounterOrder) {
    return order.guest_stay_laundry_order_guest_stay_idToguest_stay
        ? 'Room ' + order.guest_stay_laundry_order_guest_stay_idToguest_stay.room.room_no
        : order.is_internal
          ? 'Internal laundry'
          : order.customer?.customer_type === 'CORPORATE'
            ? 'Corporate counter'
            : 'Counter'
}
export function ProcessingPage() {
    const { id } = useParams(),
        { state } = useAuth()
    if (state.status === 'signed-in' && state.user.role === 'ADMIN')
        return (
            <section className="operations admin-page">
                <header className="operation-heading">
                    <h1>Processing oversight</h1>
                </header>
                <Card title="Order assignment">
                    <Link className="button button--primary" to="/staff/orders?status=RECEIVED">
                        Review processing assignments
                    </Link>
                </Card>
            </section>
        )
    return id ? <ProcessingDetail key={id} id={id} /> : <ProcessingQueue />
}
export function ProcessingQueue() {
    const [status, setStatus] = useState('WORKING'),
        [search, setSearch] = useState(''),
        [category, setCategory] = useState(''),
        [tier, setTier] = useState(''),
        [sort, setSort] = useState('due'),
        [overdue, setOverdue] = useState(false),
        [offset, setOffset] = useState(0),
        [revision,setRevision]=useState(0)
    const params = new URLSearchParams({
        ...(status ? { status } : {}),
        sort,
        limit: String(pageSize),
        offset: String(offset),
        ...(search ? { search } : {}),
        ...(category ? { category } : {}),
        ...(tier ? { tierId: tier } : {}),
        ...(overdue ? { attention: 'overdue' } : {}),
    })
    const query = useOperationsQuery<Result>('/staff/workspace/orders?' + params),
        tiers = useOperationsQuery<CounterTier[]>('/catalog/tiers')
    function change(setter: (value: string) => void, value: string) {
        setter(value)
        setOffset(0)
    }
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>My work</h1>
                    <p>Assigned to you · {sort === 'due' ? 'Sorted by due time' : 'Oldest request first'}</p>
                </div>
                <Button variant="secondary" onClick={()=>{query.reload();setRevision(value=>value+1)}}>
                    Refresh
                </Button>
            </header>
            <div className="metrics-grid" key={revision}>
                <WorkMetric
                    label="Received"
                    note="Start next job"
                    filter="status=RECEIVED"
                    onClick={() => {
                        setStatus('RECEIVED')
                        setOverdue(false)
                        setOffset(0)
                    }}
                />
                <WorkMetric
                    label="In processing"
                    note="Currently active"
                    filter="status=PROCESSING"
                    onClick={() => {
                        setStatus('PROCESSING')
                        setOverdue(false)
                        setOffset(0)
                    }}
                />
                <WorkMetric
                    label="Overdue"
                    note="Needs attention"
                    filter="attention=overdue"
                    onClick={() => {
                        setStatus('')
                        setOverdue(true)
                        setOffset(0)
                    }}
                />
                <WorkMetric
                    label="Ready"
                    note="Handoff pending"
                    filter="status=READY"
                    onClick={() => {
                        setStatus('READY')
                        setOverdue(false)
                        setOffset(0)
                    }}
                />
            </div>
            <div className="admin-filters">
                <input
                    aria-label="Search order reference"
                    className="form-control search-input"
                    placeholder="Search order reference"
                    value={search}
                    onChange={(event) => change(setSearch, event.target.value)}
                />
                <Filter
                    label="Customer type"
                    value={category}
                    onChange={(value) => change(setCategory, value)}
                    options={counterCategories}
                />
                <Filter
                    label="Status"
                    value={status}
                    onChange={(value) => change(setStatus, value)}
                    options={[{ value: '', label: 'All statuses' }, ...statusOptions]}
                />
                <QueryView query={tiers}>
                    {(rows) => (
                        <Filter
                            label="Tier"
                            value={tier}
                            onChange={(value) => change(setTier, value)}
                            options={[
                                { value: '', label: 'All tiers' },
                                ...rows.map((t) => ({ value: t.id, label: t.name })),
                            ]}
                        />
                    )}
                </QueryView>
                <Filter
                    label="Sort"
                    value={sort}
                    onChange={(value) => change(setSort, value)}
                    options={[
                        { value: 'due', label: 'Due time' },
                        { value: 'submitted', label: 'Oldest request' },
                    ]}
                />
                <label>
                    <input
                        type="checkbox"
                        checked={overdue}
                        onChange={(event) => {
                            setOverdue(event.target.checked)
                            setOffset(0)
                        }}
                    />{' '}
                    Overdue
                </label>
            </div>
            <QueryView query={query}>
                {(result) => (
                    <Card title="Assigned work">
                        <DataTable caption="Assigned work">
                            <thead>
                                <tr>
                                    {[
                                        'Order',
                                        'Type',
                                        'Service',
                                        'Items',
                                        'Tier',
                                        'Due',
                                        'Status',
                                        'Action',
                                    ].map((label) => (
                                        <th key={label}>{label}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {result.rows.map((order) => (
                                    <tr key={order.id}>
                                        <td>
                                            <strong>{order.order_ref}</strong>
                                        </td>
                                        <td>{categoryOf(order)}</td>
                                        <td>
                                            {[
                                                ...new Set(
                                                    order.order_item.map((item) => item.service_type.name),
                                                ),
                                            ].join(', ')}
                                        </td>
                                        <td>{totalItems(order)}</td>
                                        <td>{order.service_tier?.name}</td>
                                        <td>{formatDeadline(order.due_at)}</td>
                                        <td>
                                            <OrderStatusBadge status={order.status} />
                                            {isOverdue(order) && <small>Overdue</small>}
                                            {order.order_item.some((item) =>
                                                item.item_issue.some((issue) => !issue.resolved_at),
                                            ) && <small>Issue unresolved</small>}
                                        </td>
                                        <td>
                                            <Link
                                                className="table-action"
                                                to={'/staff/processing/' + order.id}
                                            >
                                                {order.status === 'RECEIVED' ? 'Start' : 'Open'} →
                                            </Link>
                                        </td>
                                    </tr>
                                ))}
                                {!result.rows.length && (
                                    <tr>
                                        <td colSpan={8}>No matching assigned work.</td>
                                    </tr>
                                )}
                            </tbody>
                        </DataTable>
                        <footer className="table-footer">
                            Showing {result.rows.length} of {result.total}
                            <div className="action-group">
                                <Button
                                    variant="secondary"
                                    disabled={!offset}
                                    onClick={() => setOffset((n) => Math.max(0, n - pageSize))}
                                >
                                    Previous
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={offset + pageSize >= result.total}
                                    onClick={() => setOffset((n) => n + pageSize)}
                                >
                                    Next
                                </Button>
                            </div>
                        </footer>
                    </Card>
                )}
            </QueryView>
        </section>
    )
}
function WorkMetric({
    label,
    note,
    filter,
    onClick,
}: {
    label: string
    note: string
    filter: string
    onClick: () => void
}) {
    const query = useOperationsQuery<Result>('/staff/workspace/orders?limit=1&' + filter)
    return (
        <button className={'metric-card monitor-metric '+(filter==='attention=overdue'?'warning-metric':filter==='status=READY'?'reconciled-metric':'')} onClick={onClick}>
            <span>{label}</span>
            <strong>{query.result.status === 'success' ? query.result.data.total : '—'}</strong>
            <small>{note}</small>
        </button>
    )
}
function ProcessingDetail({ id }: { id: string }) {
    const query = useOperationsQuery<ProcessingOrder>('/staff/workspace/orders/' + id)
    const [notice, setNotice] = useState('')
    return (
        <section className="operations admin-page">
            <Link className="table-action" to="/staff/processing">
                ← My work
            </Link>
            {notice && (
                <p role="status" className="inline-notice success">
                    {notice}
                </p>
            )}
            <QueryView query={query}>
                {(order) => (
                    <ProcessingWorkspace
                        key={order.id + order.status}
                        order={order}
                        refresh={(message) => {
                            setNotice(message)
                            query.reload()
                        }}
                    />
                )}
            </QueryView>
        </section>
    )
}
function ProcessingWorkspace({
    order,
    refresh,
}: {
    order: ProcessingOrder
    refresh: (message: string) => void
}) {
    const { request, state } = useAuth(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [confirm, setConfirm] = useState(false),
        [dialog, setDialog] = useState<{
            mode: 'log' | 'free' | 'resolve'
            item: OrderItem
            issue?: OrderItem['item_issue'][number]
        }>()
    const processing = order.status === 'PROCESSING',
        received = order.status === 'RECEIVED',
        unresolved = order.order_item.some((item) => item.item_issue.some((issue) => !issue.resolved_at)),
        freeAllowed = state.status === 'signed-in' && state.user.permissions.includes('APPLY_DISCOUNTS')
    const action = received ? 'Start processing' : 'Mark ready'
    async function advance() {
        setBusy(true)
        setError('')
        try {
            const path = received
                ? '/staff/processing/orders/' + order.id + '/start'
                : (order.is_internal ? '/staff/internal/orders/' : '/staff/processing/orders/') +
                  order.id +
                  '/ready'
            await request(path, { method: 'POST' })
            setConfirm(false)
            refresh(received ? 'Processing started.' : 'Order ready for handoff.')
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Order update failed.')
            setConfirm(false)
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <header className="operation-heading">
                <div>
                    <h1>Order {order.order_ref}</h1>
                    <p>
                        {categoryOf(order)} · {destination(order)} · Assigned to you
                    </p>
                </div>
                <div className="action-group">
                    <Button variant="secondary" onClick={() => refresh('')}>
                        Refresh
                    </Button>
                    {(received || processing) && (
                        <Button
                            disabled={busy || (processing && unresolved)}
                            onClick={() => setConfirm(true)}
                        >
                            {action}
                        </Button>
                    )}
                    {order.status === 'READY' && (
                        <Link className="button button--primary" to="/staff/ready-staging">
                            Ready staging
                        </Link>
                    )}
                </div>
            </header>
            {error && (
                <p className="error-message" role="alert">
                    {error}
                </p>
            )}
            <Progress status={order.status} />
                {order.handling_note && <Card title="Special handling"><p className="order-handling-note">{order.handling_note}</p></Card>}
            <div className="admin-split">
                <div className="admin-side">
                    <Card title="Verified garments">
                        <DataTable caption="Verified garments">
                            <thead>
                                <tr>
                                    {['Item', 'Service', 'Qty', 'Handling', 'Issue', 'Actions'].map(
                                        (label) => (
                                            <th key={label}>{label}</th>
                                        ),
                                    )}
                                </tr>
                            </thead>
                            <tbody>
                                {order.order_item.map((item) => (
                                    <tr key={item.id}>
                                        <td>
                                            <strong>{item.item_type.name}</strong>
                                            {item.is_free && <small>Free return · LKR 0</small>}
                                        </td>
                                        <td>{item.service_type.name}</td>
                                        <td>{item.verified_qty ?? '—'}</td>
                                        <td>{item.item_type.handling_note ?? 'Standard'}</td>
                                        <td>
                                            <Badge
                                                variant={
                                                    item.item_issue.some((issue) => !issue.resolved_at)
                                                        ? 'warning'
                                                        : item.item_issue.length
                                                          ? 'success'
                                                          : 'neutral'
                                                }
                                            >
                                                {item.item_issue.some((issue) => !issue.resolved_at)
                                                    ? 'Unresolved'
                                                    : item.item_issue.length
                                                      ? 'Resolved'
                                                      : 'No issue'}
                                            </Badge>
                                        </td>
                                        <td>
                                            {processing && (
                                                <>
                                                    <Button
                                                        variant="secondary"
                                                        onClick={() => setDialog({ mode: 'log', item })}
                                                    >
                                                        Log issue
                                                    </Button>
                                                    <Button
                                                        variant="secondary"
                                                        disabled={
                                                            !freeAllowed || item.is_free || order.is_internal
                                                        }
                                                        onClick={() => setDialog({ mode: 'free', item })}
                                                    >
                                                        Return free
                                                    </Button>
                                                </>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </DataTable>
                    </Card>
                    {order.order_item.flatMap((item) =>
                        item.item_issue.map((issue) => {
                            const data = order.processingDetails
                                ?.find((row) => row.id === item.id)
                                ?.issues.find((row) => row.id === issue.id)
                            return (
                                <Card
                                    key={issue.id}
                                    title={item.item_type.name + ' · ' + displayLabel(issue.issue_type)}
                                >
                                    <Badge variant={issue.resolved_at ? 'success' : 'warning'}>
                                        {issue.resolved_at ? 'Resolved' : 'Unresolved'}
                                    </Badge>
                                    <p>{issue.note}</p>
                                    <small>
                                        {data?.reportedBy ?? 'Staff'} · {formatDateTime(issue.reported_at)}
                                    </small>
                                    {data?.hasPhoto && <EvidenceButton issueId={issue.id} />}
                                    {issue.resolved_at ? (
                                        <p>
                                            {issue.resolution_note} · {data?.resolvedBy ?? 'Staff'} ·{' '}
                                            {formatDateTime(issue.resolved_at)}
                                        </p>
                                    ) : (
                                        processing && (
                                            <Button
                                                onClick={() => setDialog({ mode: 'resolve', item, issue })}
                                            >
                                                Resolve issue
                                            </Button>
                                        )
                                    )}
                                </Card>
                            )
                        }),
                    )}
                    {processing && (
                        <p className="inline-notice">
                            {unresolved
                                ? 'Resolve all outstanding item issues before marking ready.'
                                : 'All recorded issues are resolved. Free return requires permission and a reason.'}
                        </p>
                    )}
                </div>
                <Card title="Order details">
                    <dl className="record-details">
                        <div>
                            <dt>Received</dt>
                            <dd>{formatDateTime(order.received_at)}</dd>
                        </div>
                        <div>
                            <dt>Due</dt>
                            <dd>{formatDeadline(order.due_at)}</dd>
                        </div>
                        <div>
                            <dt>Tier</dt>
                            <dd>{order.service_tier?.name}</dd>
                        </div>
                        <div>
                            <dt>Verified items</dt>
                            <dd>{totalItems(order)}</dd>
                        </div>
                        <div>
                            <dt>Status</dt>
                            <dd>
                                <OrderStatusBadge status={order.status} />
                            </dd>
                        </div>
                        <div>
                            <dt>Handoff owner</dt>
                            <dd>
                                {order.staff_user_laundry_order_intake_staff_idTostaff_user?.display_name ??
                                    '—'}
                            </dd>
                        </div>
                    </dl>
                    {isOverdue(order) && (
                        <p className="inline-notice">Order overdue. Continue the authorized workflow.</p>
                    )}
                </Card>
            </div>
            {confirm && (
                <ConfirmDialog
                    title={action}
                    description={
                        received
                            ? 'Start the assigned laundry work?'
                            : 'Confirm all verified garments are ready for the responsible handoff staff?'
                    }
                    label={action}
                    busy={busy}
                    onCancel={() => setConfirm(false)}
                    onConfirm={() => void advance()}
                />
            )}
            {dialog?.mode === 'log' && (
                <LogIssue
                    order={order}
                    item={dialog.item}
                    onClose={() => setDialog(undefined)}
                    onSaved={() => {
                        setDialog(undefined)
                        refresh('Item issue recorded.')
                    }}
                />
            )}
            {dialog && dialog.mode !== 'log' && (
                <SaveDialog
                    title={dialog.mode === 'free' ? 'Return without charge' : 'Resolve item issue'}
                    description={dialog.item.item_type.name + ' · ' + dialog.item.service_type.name}
                    path={
                        '/staff/processing/orders/' +
                        order.id +
                        (dialog.mode === 'free'
                            ? '/items/' + dialog.item.id + '/free-return'
                            : '/issues/' + dialog.issue?.id + '/resolve')
                    }
                    method="POST"
                    payload={(fields) =>
                        dialog.mode === 'free'
                            ? { reason: input(fields, 'note') }
                            : { resolutionNote: input(fields, 'note') }
                    }
                    review={() =>
                        dialog.mode === 'free'
                            ? 'Confirm this line will be returned at LKR 0.00.'
                            : 'Confirm issue resolution.'
                    }
                    onClose={() => setDialog(undefined)}
                    onSaved={() => {
                        setDialog(undefined)
                        refresh('Item updated.')
                    }}
                >
                    <label className="report-field">
                        {dialog.mode === 'free' ? 'Reason' : 'Resolution note'}
                        <textarea
                            className="form-control"
                            name="note"
                            maxLength={dialog.mode === 'free' ? 300 : 500}
                            required
                        />
                    </label>
                </SaveDialog>
            )}
        </>
    )
}
function LogIssue({
    order,
    item,
    onClose,
    onSaved,
}: {
    order: ProcessingOrder
    item: OrderItem
    onClose: () => void
    onSaved: () => void
}) {
    const { request } = useAuth(),
        [type, setType] = useState('DAMAGED'),
        [note, setNote] = useState(''),
        [photo, setPhoto] = useState(''),
        [filename, setFilename] = useState(''),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('')
    const required = ['DAMAGED', 'STAINED'].includes(type)
    async function upload(file: File) {
        setError('')
        setPhoto('')
        setFilename('')
        if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 5 * 1024 * 1024) {
            setError('Choose a JPEG or PNG up to 5 MB.')
            return
        }
        setBusy(true)
        try {
            const form = new FormData()
            form.append('photo', file)
            const result = await request<{ photoObjectKey: string }>(
                '/staff/photos/orders/' + order.id + '/items/' + item.id,
                { method: 'POST', body: form },
            )
            setPhoto(result.photoObjectKey)
            setFilename(file.name)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Upload failed.')
        } finally {
            setBusy(false)
        }
    }
    async function save() {
        setBusy(true)
        setError('')
        try {
            await request('/staff/processing/orders/' + order.id + '/items/' + item.id + '/issues', {
                method: 'POST',
                body: JSON.stringify({
                    type,
                    note: note.trim(),
                    ...(photo ? { photoObjectKey: photo } : {}),
                }),
            })
            onSaved()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to record issue.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <AdminDialog
            title="Log item issue"
            description={
                item.item_type.name + ' · ' + item.service_type.name + ' · ' + item.verified_qty + ' verified'
            }
            busy={busy}
            onClose={onClose}
        >
            <div className="config-fields">
                <label className="report-field">
                    Issue type
                    <select
                        className="form-control"
                        value={type}
                        disabled={busy}
                        onChange={(event) => setType(event.target.value)}
                    >
                        {['DAMAGED', 'STAINED', 'MISSING', 'OTHER'].map((value) => (
                            <option key={value} value={value}>
                                {displayLabel(value)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="report-field">
                    Note
                    <textarea
                        className="form-control"
                        value={note}
                        maxLength={500}
                        disabled={busy}
                        onChange={(event) => setNote(event.target.value)}
                    />
                </label>
                <label className="report-field">
                    Photo evidence {required ? '(required)' : '(optional)'}
                    <input
                        className="form-control"
                        type="file"
                        accept="image/jpeg,image/png"
                        disabled={busy}
                        onChange={(event) => {
                            const file = event.target.files?.[0]
                            if (file) void upload(file)
                            event.target.value = ''
                        }}
                    />
                </label>
                {filename && <p role="status">Uploaded {filename}</p>}
                {error && (
                    <p role="alert" className="error-message">
                        {error}
                    </p>
                )}
            </div>
            <div className="dialog-actions">
                <Button variant="secondary" disabled={busy} onClick={onClose}>
                    Cancel
                </Button>
                <Button disabled={busy || !note.trim() || (required && !photo)} onClick={() => void save()}>
                    {busy ? 'Working…' : 'Save issue'}
                </Button>
            </div>
        </AdminDialog>
    )
}
export function ReadyStagingPage() {
    const [offset, setOffset] = useState(0),
        [selected, setSelected] = useState('')
    const query = useOperationsQuery<Result>(
        '/staff/workspace/orders?status=READY&sort=due&limit=' + pageSize + '&offset=' + offset,
    )
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Ready staging</h1>
                    <p>Check counts before handing over</p>
                </div>
                <Button variant="secondary" onClick={query.reload}>
                    Refresh
                </Button>
            </header>
            <QueryView query={query}>
                {(result) => {
                    const order = result.rows.find((row) => row.id === selected) ?? result.rows[0]
                    const list = (
                        <Card title="Ready orders">
                            <DataTable caption="Ready orders">
                                <thead>
                                    <tr>
                                        {['Order', 'Destination', 'Items', 'Ready at', 'Action'].map(
                                            (label) => (
                                                <th key={label}>{label}</th>
                                            ),
                                        )}
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.rows.map((row) => (
                                        <tr key={row.id}>
                                            <td>{row.order_ref}</td>
                                            <td>{destination(row)}</td>
                                            <td>{totalItems(row)}</td>
                                            <td>
                                                {formatDateTime(
                                                    row.order_status_event?.[0]?.occurred_at ?? null,
                                                )}
                                            </td>
                                            <td>
                                                <button
                                                    className="plain-action table-action"
                                                    onClick={() => setSelected(row.id)}
                                                >
                                                    Prepare →
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                    {!result.rows.length && (
                                        <tr>
                                            <td colSpan={5}>No assigned ready orders.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </DataTable>
                            <footer className="table-footer">
                                Showing {result.rows.length} of {result.total}
                                <div className="action-group">
                                    <Button
                                        variant="secondary"
                                        disabled={!offset}
                                        onClick={() => setOffset((n) => Math.max(0, n - pageSize))}
                                    >
                                        Previous
                                    </Button>
                                    <Button
                                        variant="secondary"
                                        disabled={offset + pageSize >= result.total}
                                        onClick={() => setOffset((n) => n + pageSize)}
                                    >
                                        Next
                                    </Button>
                                </div>
                            </footer>
                        </Card>
                    )
                    return order ? (
                        <StagingChecklist key={order.id} order={order}>
                            {list}
                        </StagingChecklist>
                    ) : (
                        list
                    )
                }}
            </QueryView>
        </section>
    )
}
function StagingChecklist({ order, children }: { order: ProcessingOrder; children: ReactNode }) {
    const [counts, setCounts] = useState<Record<string, number>>({}),
        [checked, setChecked] = useState(false)
    const matched = order.order_item.every((item) => counts[item.id] === item.verified_qty),
        sum = Object.values(counts).reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0)
    return (
        <div className="admin-split">
            <div className="admin-side">
                {children}

                <Card title="Transfer checklist">
                    <DataTable caption="Staging counts">
                        <thead>
                            <tr>
                                <th>Item</th>
                                <th>Verified</th>
                                <th>Prepared</th>
                            </tr>
                        </thead>
                        <tbody>
                            {order.order_item.map((item) => (
                                <tr key={item.id}>
                                    <td>
                                        {item.item_type.name}
                                        <small>{item.service_type.name}</small>
                                    </td>
                                    <td>{item.verified_qty}</td>
                                    <td>
                                        <input
                                            aria-label={
                                                'Prepared ' +
                                                item.item_type.name +
                                                ' ' +
                                                item.service_type.name
                                            }
                                            className="form-control counter-quantity"
                                            type="number"
                                            min={0}
                                            step={1}
                                            value={Number.isFinite(counts[item.id]) ? counts[item.id] : ''}
                                            onChange={(e) => {
                                                setCounts((old) => ({
                                                    ...old,
                                                    [item.id]: e.target.valueAsNumber,
                                                }))
                                                setChecked(false)
                                            }}
                                        />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </DataTable>
                </Card>
            </div>
            <div className="admin-side">
                <Card title="Handoff details">
                    <dl className="record-details">
                        <div>
                            <dt>Order</dt>
                            <dd>{order.order_ref}</dd>
                        </div>
                        <div>
                            <dt>Destination</dt>
                            <dd>{destination(order)}</dd>
                        </div>
                        <div>
                            <dt>Responsible</dt>
                            <dd>
                                {order.staff_user_laundry_order_intake_staff_idTostaff_user?.display_name ??
                                    'Handoff staff'}
                            </dd>
                        </div>
                        <div>
                            <dt>Items</dt>
                            <dd>
                                {sum} of {totalItems(order)}
                            </dd>
                        </div>
                    </dl>
                    <Button
                        className="full-width"
                        disabled={!matched || checked}
                        onClick={() => setChecked(true)}
                    >
                        Confirm transfer checklist
                    </Button>
                    {checked ? (
                        <p className="inline-notice success" role="status">
                            Counts matched. Ready for the responsible handoff staff.
                        </p>
                    ) : (
                        <p className="text-muted">
                            Check actual prepared counts. Escalate differences to the supervisor before
                            handoff.
                        </p>
                    )}
                    <p className="text-muted">
                        This checklist is a staging aid. Final handoff is confirmed by the Room Boy or
                        Cashier.
                    </p>
                    <Link className="table-action" to={'/staff/processing/' + order.id}>
                        View order and issues
                    </Link>
                </Card>
            </div>
        </div>
    )
}
