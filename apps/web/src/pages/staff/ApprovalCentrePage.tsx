import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { TextField } from '../../components/TextField'
import { QueryView, SaveDialog, Tabs, input } from './ConfigurationShared'
import {
    categoryOf,
    customerLabel,
    displayLabel,
    formatDateTime,
    formatLkr,
    useOperationsQuery,
    type ApprovalPreview,
    type OrderRecord,
    type StaffRecord,
} from './operations-data'

type Queue = 'approval' | 'duplicates' | 'issues' | 'overdue'
type ApprovalEvent = {
    action: string
    occurred_at: string
    actor_staff_id: string | null
    details: { totalLkr?: string; taxRateId?: string }
}
type QueueOrder = OrderRecord & { approvalEvents?: ApprovalEvent[] }
type QueueResponse =
    | { requests: QueueOrder[]; total: number; thresholdLkr: string | null }
    | { rows: QueueOrder[]; total: number }
const tabs = [
    { value: 'approval', label: 'High-value' },
    { value: 'duplicates', label: 'Duplicate guest' },
    { value: 'issues', label: 'Item issues' },
    { value: 'overdue', label: 'Overdue' },
]
const titles: Record<Queue, string> = {
    approval: 'Pending approvals',
    duplicates: 'Unresolved guest orders',
    issues: 'Open item issues',
    overdue: 'Overdue orders',
}
const reasons: Record<Queue, string> = {
    approval: 'High-value charge',
    duplicates: 'Unresolved stay order',
    issues: 'Unresolved item issue',
    overdue: 'Turnaround exceeded',
}
const pageSize = 20

function requestEvent(order: QueueOrder) {
    return order.approvalEvents?.find((event) => event.action === 'REQUEST_HIGH_VALUE_ORDER_APPROVAL')
}

export function ApprovalCentrePage() {
    const [tab, setTab] = useState<Queue>('approval')
    const [offset, setOffset] = useState(0)
    const [search, setSearch] = useState('')
    const [selected, setSelected] = useState('')
    const [notice, setNotice] = useState('')
    const path =
        tab === 'approval'
            ? '/staff/workspace/approvals?status=PENDING'
            : '/staff/workspace/orders?attention=' + tab
    const queue = useOperationsQuery<QueueResponse>(
        path + '&limit=' + pageSize + '&offset=' + offset + '&search=' + encodeURIComponent(search.trim()),
    )
    const staff = useOperationsQuery<StaffRecord[]>('/staff')
    const current = queue.result.status === 'success' ? queue.result.data : undefined
    const rows = current ? ('requests' in current ? current.requests : current.rows) : []
    const order = rows.find((row) => row.id === selected) ?? rows[0]
    const names = staff.result.status === 'success' ? staff.result.data : []
    const staffName = (id: string | null | undefined) =>
        names.find((person) => person.id === id)?.display_name ?? '—'
    function saved(message: string) {
        setNotice(message)
        queue.reload()
    }
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Approval centre</h1>
                    <p>Review charges, duplicates and item issues</p>
                </div>
                <Button
                    disabled={!order}
                    onClick={() => document.getElementById('approval-selected')?.focus()}
                >
                    Review selected
                </Button>
            </header>
            <Tabs
                values={tabs}
                current={tab}
                onChange={(value) => {
                    setTab(value as Queue)
                    setSelected('')
                    setOffset(0)
                    setNotice('')
                }}
            />
            <div className="admin-filters">
                <input
                    className="form-control search-input"
                    aria-label="Search exceptions"
                    placeholder="Search order / customer"
                    value={search}
                    onChange={(event) => {
                        setSearch(event.target.value)
                        setOffset(0)
                        setSelected('')
                    }}
                />
                <Button variant="secondary" onClick={queue.reload}>
                    Refresh
                </Button>
            </div>
            {notice && (
                <p className="inline-notice success" role="status">
                    {notice}
                </p>
            )}
            <QueryView query={queue}>
                {(data) => (
                    <div className="admin-split">
                        <Card title={titles[tab]}>
                            <DataTable caption={titles[tab]}>
                                <thead>
                                    <tr>
                                        <th>Order</th>
                                        <th>Reason</th>
                                        <th>Amount</th>
                                        <th>{tab === 'approval' ? 'Requested by' : 'Responsible staff'}</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((row) => {
                                        const event = requestEvent(row)
                                        return (
                                            <tr key={row.id}>
                                                <td>
                                                    <button
                                                        className="plain-action table-action"
                                                        aria-pressed={row.id === order?.id}
                                                        onClick={() => setSelected(row.id)}
                                                    >
                                                        {row.order_ref}
                                                    </button>
                                                    <small>{categoryOf(row)}</small>
                                                </td>
                                                <td>
                                                    {reasons[tab]}
                                                    <small>
                                                        {formatDateTime(
                                                            event?.occurred_at ??
                                                                (tab === 'overdue'
                                                                    ? row.due_at
                                                                    : row.submitted_at),
                                                        )}
                                                    </small>
                                                </td>
                                                <td>
                                                    {event?.details.totalLkr
                                                        ? formatLkr(event.details.totalLkr)
                                                        : '—'}
                                                </td>
                                                <td>
                                                    {staffName(
                                                        tab === 'approval'
                                                            ? event?.actor_staff_id
                                                            : (row.processing_staff_id ??
                                                                  row.intake_staff_id),
                                                    )}
                                                </td>
                                                <td>
                                                    <Badge variant="warning">
                                                        {tab === 'overdue'
                                                            ? 'Overdue'
                                                            : tab === 'duplicates'
                                                              ? 'Unresolved'
                                                              : 'Pending'}
                                                    </Badge>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                    {!rows.length && (
                                        <tr>
                                            <td colSpan={5}>No matching records.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </DataTable>
                            <footer className="table-footer">
                                Showing {rows.length} of {data.total} records{' '}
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
                                        disabled={offset + pageSize >= data.total}
                                        onClick={() => setOffset((value) => value + pageSize)}
                                    >
                                        Next
                                    </Button>
                                </div>
                            </footer>
                        </Card>
                        <div id="approval-selected" tabIndex={-1}>
                            {order ? (
                                <ExceptionDetails
                                    key={tab + order.id}
                                    order={order}
                                    tab={tab}
                                    staffName={staffName}
                                    onSaved={saved}
                                />
                            ) : (
                                <Card title="Approval details">
                                    <p>Select a pending order to review.</p>
                                </Card>
                            )}
                        </div>
                    </div>
                )}
            </QueryView>
        </section>
    )
}

function ExceptionDetails({
    order,
    tab,
    staffName,
    onSaved,
}: {
    order: QueueOrder
    tab: Queue
    staffName: (id: string | null | undefined) => string
    onSaved: (message: string) => void
}) {
    const [override, setOverride] = useState(false)
    return (
        <Card title="Approval details">
            <h3>
                {order.order_ref} · {categoryOf(order)}
            </h3>
            <dl className="record-details">
                <div>
                    <dt>Customer</dt>
                    <dd>{customerLabel(order)}</dd>
                </div>
                <div>
                    <dt>Order status</dt>
                    <dd>{displayLabel(order.status)}</dd>
                </div>
                {tab !== 'approval' && (
                    <div>
                        <dt>Assigned staff</dt>
                        <dd>{staffName(order.processing_staff_id ?? order.intake_staff_id)}</dd>
                    </div>
                )}
            </dl>
            {tab === 'approval' && <ApprovalAction order={order} onSaved={onSaved} />}
            {tab === 'duplicates' && (
                <>
                    <p className="inline-notice">
                        This stay has an unresolved order. An explicit override permits one additional request
                        and is recorded in the audit log.
                    </p>
                    <Button className="full-width" onClick={() => setOverride(true)}>
                        Authorize duplicate request
                    </Button>
                    {override && (
                        <SaveDialog
                            title="Authorize duplicate request"
                            description="The original order remains open."
                            path={'/hotel/orders/' + order.id + '/duplicate-override'}
                            method="POST"
                            payload={(fields) => ({ reason: input(fields, 'reason') })}
                            review={() =>
                                'Confirm an exceptional additional request for this active guest stay.'
                            }
                            onClose={() => setOverride(false)}
                            onSaved={() => {
                                setOverride(false)
                                onSaved('Duplicate request authorized.')
                            }}
                        >
                            <TextField label="Override reason" name="reason" required maxLength={300} />
                        </SaveDialog>
                    )}
                </>
            )}
            {tab === 'issues' && (
                <>
                    {order.order_item.flatMap((item) =>
                        item.item_issue
                            .filter((issue) => !issue.resolved_at)
                            .map((issue) => (
                                <div key={issue.id} className="issue-record">
                                    <strong>
                                        {item.item_type.name} · {displayLabel(issue.issue_type)}
                                    </strong>
                                    <p>{issue.note}</p>
                                    <small>{formatDateTime(issue.reported_at)}</small>
                                </div>
                            )),
                    )}
                    <p>Resolution is recorded by the assigned processing staff.</p>
                </>
            )}
            {tab === 'overdue' && (
                <p className="inline-notice">
                    Due {formatDateTime(order.due_at)}. Review current processing and handoff status.
                </p>
            )}
            <Link className="button button--secondary full-width" to={'/staff/orders/' + order.id}>
                Open order details
            </Link>
        </Card>
    )
}

function ApprovalAction({ order, onSaved }: { order: QueueOrder; onSaved: (message: string) => void }) {
    const { state } = useAuth()
    const permitted =
        state.status === 'signed-in' && state.user.permissions.includes('APPROVE_HIGH_VALUE_ORDER')
    const preview = useOperationsQuery<ApprovalPreview>('/staff/billing/orders/' + order.id + '/approval')
    const [confirm, setConfirm] = useState(false)
    const [held, setHeld] = useState(false)
    return (
        <QueryView query={preview}>
            {(data) => {
                const latest = requestEvent(order)
                const changed =
                    latest?.details.totalLkr !== undefined &&
                    (Number(latest.details.totalLkr) !== Number(data.totalLkr) ||
                        latest.details.taxRateId !== data.taxRateId)
                return (
                    <>
                        <dl className="record-details">
                            <div>
                                <dt>Current charge</dt>
                                <dd>
                                    <strong>{formatLkr(data.totalLkr)}</strong>
                                </dd>
                            </div>
                            <div>
                                <dt>Subtotal</dt>
                                <dd>{formatLkr(data.subtotalLkr)}</dd>
                            </div>
                            <div>
                                <dt>Tax</dt>
                                <dd>{formatLkr(data.taxLkr)}</dd>
                            </div>
                            <div>
                                <dt>Threshold</dt>
                                <dd>{formatLkr(data.thresholdLkr)}</dd>
                            </div>
                        </dl>
                        {changed && (
                            <p className="inline-notice" role="status">
                                The current charge or tax rate differs from the original request. Review the
                                latest calculation.
                            </p>
                        )}
                        <p className="inline-notice" role="status">
                            {data.approved
                                ? 'Approval recorded.'
                                : data.required
                                  ? 'Final billing is on hold.'
                                  : 'Approval is no longer required.'}
                        </p>
                        {!permitted && <p>Approval permission is required.</p>}
                        <Button
                            className="full-width"
                            disabled={!permitted || !data.required || !!data.approved}
                            onClick={() => {
                                setConfirm(true)
                                setHeld(false)
                            }}
                        >
                            Approve exact amount
                        </Button>
                        <Button
                            className="full-width"
                            variant="secondary"
                            disabled={!data.required || !!data.approved}
                            onClick={() => setHeld(true)}
                        >
                            Keep on hold
                        </Button>
                        {held && <p role="status">The order remains on hold.</p>}
                        {confirm && (
                            <SaveDialog
                                title="Approve exact charge"
                                path={'/staff/billing/orders/' + order.id + '/approve'}
                                method="POST"
                                payload={() => ({
                                    expectedTotalLkr: data.totalLkr,
                                    expectedTaxRateId: data.taxRateId,
                                })}
                                review={() =>
                                    'Approve ' +
                                    formatLkr(data.totalLkr) +
                                    ' for ' +
                                    order.order_ref +
                                    ' using the current tax rate.'
                                }
                                onClose={() => setConfirm(false)}
                                onSaved={() => {
                                    setConfirm(false)
                                    preview.reload()
                                    onSaved('Approval recorded.')
                                }}
                            >
                                <p>Review the current verified amount before authorizing final billing.</p>
                            </SaveDialog>
                        )}
                        <Button variant="secondary" className="full-width" onClick={preview.reload}>
                            Refresh calculation
                        </Button>
                    </>
                )
            }}
        </QueryView>
    )
}
