import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Badge } from '../../components/Badge'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { ConfirmDialog } from '../../components/AdminDialog'
import { QueryView } from './ConfigurationShared'
import {
    categoryOf,
    customerLabel,
    displayLabel,
    formatDateTime,
    formatLkr,
    useOperationsQuery,
    type ApprovalPreview,
} from './operations-data'
import type { CounterOrder } from './counter-data'

type IssueType = 'MISSING' | 'DAMAGED' | 'STAINED' | 'OTHER'
type IssueDraft = {
    type: IssueType
    note: string
    photoObjectKey?: string
    filename?: string
    uploading?: boolean
}
type LineDraft = { verifiedQuantity: number; correctionReason: string; issues: IssueDraft[] }

export function CounterOrderDetail({ id, handoff = false }: { id: string; handoff?: boolean }) {
    const query = useOperationsQuery<CounterOrder>('/staff/workspace/orders/' + id)
    const location = useLocation()
    const [notice, setNotice] = useState(
        location.state?.created
            ? 'Order saved as Requested. Verify items when they are physically received.'
            : '',
    )
    return (
        <section className="operations admin-page">
            <QueryView query={query}>
                {(order) => (
                    <>
                        <header className="operation-heading">
                            <div>
                                <Link
                                    className="table-action"
                                    to={handoff ? '/staff/handoff' : '/staff/intake'}
                                >
                                    ← Back to {handoff ? 'ready queue' : 'orders'}
                                </Link>
                                <h1>
                                    {order.status === 'REQUESTED'
                                        ? 'Verify items'
                                        : order.status === 'READY'
                                          ? 'Review collection'
                                          : 'Order details'}
                                </h1>
                                <p>
                                    {order.order_ref} · {customerLabel(order)} ·{' '}
                                    {order.service_tier?.name ?? '—'}
                                </p>
                            </div>
                            <div className="action-group">
                                <OrderStatusBadge status={order.status} />
                                <Button variant="secondary" onClick={query.reload}>
                                    Refresh
                                </Button>
                            </div>
                        </header>
                        {notice && (
                            <p className="inline-notice success" role="status">
                                {notice}
                            </p>
                        )}
                        <Progress status={order.status} />
                        {order.status === 'REQUESTED' ? (
                            <Verification
                                key={order.id}
                                order={order}
                                onReceived={() => {
                                    setNotice('Physical receipt confirmed. Turnaround has started.')
                                    query.reload()
                                }}
                            />
                        ) : (
                            <>
                                <OrderInformation order={order} />
                                {order.status === 'READY' && (
                                    <Handoff
                                        key={order.id}
                                        order={order}
                                        onCollected={() => {
                                            setNotice('Collection confirmed.')
                                            query.reload()
                                        }}
                                    />
                                )}
                            </>
                        )}
                    </>
                )}
            </QueryView>
        </section>
    )
}

function Progress({ status }: { status: string }) {
    const steps = [
        ['REQUESTED', 'Requested'],
        ['RECEIVED', 'Verified'],
        ['PROCESSING', 'Processing'],
        ['READY', 'Ready'],
        ['COMPLETED', 'Completed'],
    ]
    const current = steps.findIndex(
        ([key]) => key === (['COLLECTED', 'DELIVERED'].includes(status) ? 'COMPLETED' : status),
    )
    return (
        <Card title="Order progress">
            {status === 'CANCELLED' ? (
                <p className="inline-notice">Order cancelled.</p>
            ) : (
                <ol className="order-progress" aria-label="Order progress">
                    {steps.map(([key, label], index) => (
                        <li
                            className={'progress-step ' + (index <= current ? 'reached' : '')}
                            key={key}
                            aria-current={index === current ? 'step' : undefined}
                        >
                            <span aria-hidden="true">{index + 1}</span>
                            <strong>{label}</strong>
                        </li>
                    ))}
                </ol>
            )}
        </Card>
    )
}

function Verification({ order, onReceived }: { order: CounterOrder; onReceived: () => void }) {
    const { request } = useAuth()
    const [drafts, setDrafts] = useState<Record<string, LineDraft>>(() =>
        Object.fromEntries(
            order.order_item.map((item) => [
                item.id,
                { verifiedQuantity: item.declared_qty, correctionReason: '', issues: [] },
            ]),
        ),
    )
    const [selected, setSelected] = useState(order.order_item[0]?.id ?? ''),
        [checked, setChecked] = useState(false),
        [confirm, setConfirm] = useState(false),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('')
    const declared = order.order_item.reduce((sum, item) => sum + item.declared_qty, 0),
        verified = Object.values(drafts).reduce(
            (sum, row) => sum + (Number.isFinite(row.verifiedQuantity) ? row.verifiedQuantity : 0),
            0,
        )
    const selectedItem = order.order_item.find((item) => item.id === selected),
        draft = drafts[selected]
    const uploading = Object.values(drafts).some((row) => row.issues.some((issue) => issue.uploading))
    const valid =
        verified > 0 &&
        order.order_item.every((item) => {
            const row = drafts[item.id]
            return (
                Number.isInteger(row.verifiedQuantity) &&
                row.verifiedQuantity >= 0 &&
                row.verifiedQuantity <= 2147483647 &&
                (row.verifiedQuantity === item.declared_qty || !!row.correctionReason.trim()) &&
                (row.verifiedQuantity >= item.declared_qty ||
                    row.issues.some((issue) => issue.type === 'MISSING')) &&
                row.issues.every(
                    (issue) =>
                        !!issue.note.trim() &&
                        (!['DAMAGED', 'STAINED'].includes(issue.type) || !!issue.photoObjectKey),
                )
            )
        })
    function update(id: string, patch: Partial<LineDraft>) {
        setDrafts((old) => ({ ...old, [id]: { ...old[id], ...patch } }))
        setChecked(false)
        setError('')
    }
    function issueChange(id: string, index: number, patch: Partial<IssueDraft>) {
        setDrafts((old) => ({
            ...old,
            [id]: {
                ...old[id],
                issues: old[id].issues.map((issue, i) => (i === index ? { ...issue, ...patch } : issue)),
            },
        }))
        setChecked(false)
    }
    function countChange(item: CounterOrder['order_item'][number], quantity: number) {
        const row = drafts[item.id]
        const issues =
            quantity < item.declared_qty && !row.issues.some((issue) => issue.type === 'MISSING')
                ? [...row.issues, { type: 'MISSING' as const, note: '' }]
                : row.issues
        update(item.id, { verifiedQuantity: quantity, issues })
        setSelected(item.id)
    }
    async function upload(id: string, index: number, file: File) {
        setError('')
        if (
            !['image/jpeg', 'image/png'].includes(file.type) ||
            file.size > 5 * 1024 * 1024 ||
            file.size === 0
        ) {
            setError('Choose a JPEG or PNG photo up to 5 MB.')
            return
        }
        issueChange(id, index, { uploading: true, photoObjectKey: undefined, filename: undefined })
        try {
            const form = new FormData()
            form.append('photo', file)
            const data = await request<{ photoObjectKey: string }>(
                '/staff/photos/orders/' + order.id + '/items/' + id,
                { method: 'POST', body: form },
            )
            issueChange(id, index, {
                uploading: false,
                photoObjectKey: data.photoObjectKey,
                filename: file.name,
            })
        } catch (err) {
            issueChange(id, index, { uploading: false })
            setError(err instanceof Error ? err.message : 'Photo upload failed.')
        }
    }
    async function receive() {
        if (!valid || !checked || busy || uploading) return
        setBusy(true)
        setError('')
        try {
            await request('/staff/intake/orders/' + order.id + '/receive', {
                method: 'POST',
                body: JSON.stringify({
                    items: order.order_item.map((item) => {
                        const row = drafts[item.id]
                        return {
                            orderItemId: item.id,
                            verifiedQuantity: row.verifiedQuantity,
                            ...(row.verifiedQuantity !== item.declared_qty
                                ? { correctionReason: row.correctionReason.trim() }
                                : {}),
                            issues: row.issues.map((issue) => ({
                                type: issue.type,
                                note: issue.note.trim(),
                                ...(issue.photoObjectKey ? { photoObjectKey: issue.photoObjectKey } : {}),
                            })),
                        }
                    }),
                }),
            })
            setConfirm(false)
            onReceived()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to confirm physical receipt.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <div className="admin-split">
                <div className="admin-side">
                    <Card title="Declared and physical counts">
                        <DataTable caption="Physical item verification">
                            <thead>
                                <tr>
                                    <th>Garment</th>
                                    <th>Service</th>
                                    <th>Declared</th>
                                    <th>Verified</th>
                                    <th>Condition</th>
                                </tr>
                            </thead>
                            <tbody>
                                {order.order_item.map((item) => {
                                    const row = drafts[item.id]
                                    return (
                                        <tr key={item.id}>
                                            <td>
                                                <strong>{item.item_type.name}</strong>
                                                {item.item_type.handling_note && (
                                                    <small>{item.item_type.handling_note}</small>
                                                )}
                                            </td>
                                            <td>{item.service_type.name}</td>
                                            <td>{item.declared_qty}</td>
                                            <td>
                                                <input
                                                    className="form-control counter-quantity"
                                                    aria-label={
                                                        'Verified ' +
                                                        item.item_type.name +
                                                        ' ' +
                                                        item.service_type.name
                                                    }
                                                    type="number"
                                                    min={0}
                                                    step={1}
                                                    disabled={busy || uploading}
                                                    value={
                                                        Number.isNaN(row.verifiedQuantity)
                                                            ? ''
                                                            : row.verifiedQuantity
                                                    }
                                                    onChange={(e) =>
                                                        countChange(item, e.target.valueAsNumber)
                                                    }
                                                />
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="plain-action table-action"
                                                    aria-pressed={selected === item.id}
                                                    onClick={() => setSelected(item.id)}
                                                >
                                                    <Badge
                                                        variant={
                                                            row.issues.length ||
                                                            row.verifiedQuantity !== item.declared_qty
                                                                ? 'warning'
                                                                : 'neutral'
                                                        }
                                                    >
                                                        {row.issues.length
                                                            ? row.issues
                                                                  .map((issue) => displayLabel(issue.type))
                                                                  .join(', ')
                                                            : row.verifiedQuantity !== item.declared_qty
                                                              ? 'Corrected'
                                                              : 'Normal'}{' '}
                                                        · Edit
                                                    </Badge>
                                                </button>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </DataTable>
                    </Card>
                    <p className={'inline-notice ' + (declared === verified ? 'success' : '')}>
                        Declared {declared} · Verified {verified} · Difference {verified - declared}
                    </p>
                    <p>
                        Changes to item counts must have a recorded reason. Missing items require a
                        missing-item note.
                    </p>
                </div>
                <div className="admin-side">
                    <Card title="Item issue">
                        {draft && selectedItem ? (
                            <>
                                <h3>
                                    {selectedItem.item_type.name} · {selectedItem.service_type.name}
                                </h3>
                                {draft.verifiedQuantity !== selectedItem.declared_qty && (
                                    <label className="report-field">
                                        Correction reason
                                        <textarea
                                            className="form-control"
                                            aria-label="Correction reason"
                                            maxLength={300}
                                            value={draft.correctionReason}
                                            disabled={busy || uploading}
                                            onChange={(e) =>
                                                update(selected, { correctionReason: e.target.value })
                                            }
                                        />
                                    </label>
                                )}
                                {draft.issues.map((issue, index) => (
                                    <div className="counter-issue" key={index}>
                                        <label className="report-field">
                                            Issue type
                                            <select
                                                className="form-control"
                                                aria-label={'Issue type ' + (index + 1)}
                                                value={issue.type}
                                                disabled={busy || uploading}
                                                onChange={(e) =>
                                                    issueChange(selected, index, {
                                                        type: e.target.value as IssueType,
                                                    })
                                                }
                                            >
                                                {['MISSING', 'DAMAGED', 'STAINED', 'OTHER'].map((type) => (
                                                    <option key={type} value={type}>
                                                        {displayLabel(type)}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className="report-field">
                                            Issue note
                                            <textarea
                                                className="form-control"
                                                aria-label={'Issue note ' + (index + 1)}
                                                value={issue.note}
                                                maxLength={500}
                                                disabled={busy || uploading}
                                                onChange={(e) =>
                                                    issueChange(selected, index, { note: e.target.value })
                                                }
                                            />
                                        </label>
                                        <label className="report-field">
                                            Attach photo
                                            <input
                                                className="form-control"
                                                aria-label={'Photo for issue ' + (index + 1)}
                                                type="file"
                                                accept="image/jpeg,image/png"
                                                disabled={busy || uploading}
                                                onChange={(e) => {
                                                    const file = e.target.files?.[0]
                                                    if (file) void upload(selected, index, file)
                                                }}
                                            />
                                        </label>
                                        {issue.uploading && <p role="status">Uploading evidence…</p>}
                                        {issue.filename && (
                                            <p className="inline-notice success">
                                                Photo uploaded: {issue.filename}
                                            </p>
                                        )}
                                        <Button
                                            variant="secondary"
                                            disabled={busy || uploading}
                                            onClick={() =>
                                                update(selected, {
                                                    issues: draft.issues.filter((_, i) => i !== index),
                                                })
                                            }
                                        >
                                            Remove issue
                                        </Button>
                                    </div>
                                ))}
                                <Button
                                    variant="secondary"
                                    disabled={busy || uploading}
                                    onClick={() =>
                                        update(selected, {
                                            issues: [...draft.issues, { type: 'OTHER', note: '' }],
                                        })
                                    }
                                >
                                    Add issue
                                </Button>
                                <p>Damage and stains require an uploaded photo and note.</p>
                            </>
                        ) : (
                            <p>Select an item to record an issue.</p>
                        )}
                    </Card>
                    <Card title="Verification review">
                        <dl className="record-details">
                            <div>
                                <dt>Verified items</dt>
                                <dd>
                                    {verified} of {declared}
                                </dd>
                            </div>
                            <div>
                                <dt>Service tier</dt>
                                <dd>{order.service_tier?.name ?? '—'}</dd>
                            </div>
                        </dl>
                        <label className="check-filter">
                            <input
                                type="checkbox"
                                checked={checked}
                                disabled={!valid || busy || uploading}
                                onChange={(e) => setChecked(e.target.checked)}
                            />
                            I have physically checked every item and quantity.
                        </label>
                        {!valid && (
                            <p className="inline-notice">
                                Complete the required counts, reasons and evidence.
                            </p>
                        )}
                        {error && !confirm && (
                            <p role="alert" className="error-message">
                                {error}
                            </p>
                        )}
                        <Button
                            className="full-width"
                            disabled={!valid || !checked || busy || uploading}
                            onClick={() => {
                                setError('')
                                setConfirm(true)
                            }}
                        >
                            Confirm receipt
                        </Button>
                    </Card>
                </div>
            </div>
            {confirm && (
                <ConfirmDialog
                    title="Confirm physical reception"
                    description="The order will become Received and its turnaround timer will start."
                    label="Confirm receipt"
                    busy={busy}
                    error={error}
                    onCancel={() => setConfirm(false)}
                    onConfirm={() => void receive()}
                />
            )}
        </>
    )
}

function OrderInformation({ order }: { order: CounterOrder }) {
    return (
        <div className="admin-split">
            <Card title="Verified items">
                <DataTable caption="Order items">
                    <thead>
                        <tr>
                            <th>Item</th>
                            <th>Service</th>
                            <th>Declared</th>
                            <th>Verified</th>
                            <th>Returned</th>
                            <th>Condition</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.order_item.map((item) => (
                            <tr key={item.id}>
                                <td>{item.item_type.name}</td>
                                <td>{item.service_type.name}</td>
                                <td>{item.declared_qty}</td>
                                <td>{item.verified_qty ?? '—'}</td>
                                <td>{item.handoff_qty ?? '—'}</td>
                                <td>
                                    {item.item_issue.length
                                        ? item.item_issue.map((issue) => (
                                              <Badge
                                                  key={issue.id}
                                                  variant={issue.resolved_at ? 'success' : 'warning'}
                                              >
                                                  {displayLabel(issue.issue_type)}
                                              </Badge>
                                          ))
                                        : 'Normal'}
                                    {item.is_free && !order.is_internal && <small>Free return</small>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </DataTable>
                {order.order_item.map((item) => (
                    <div key={item.id}>
                        {order.intakeDetails
                            ?.find((row) => row.id === item.id)
                            ?.countChanges.map((change, index) => (
                                <p key={index}>
                                    {item.item_type.name}: {change.old_qty} → {change.new_qty} ·{' '}
                                    {change.reason}
                                </p>
                            ))}
                        {item.item_issue.map((issue) => (
                            <div className="issue-record" key={issue.id}>
                                <strong>
                                    {item.item_type.name} · {displayLabel(issue.issue_type)}
                                </strong>
                                <p>{issue.note}</p>
                                {issue.resolution_note && <p>Resolution: {issue.resolution_note}</p>}
                                {order.intakeDetails
                                    ?.find((row) => row.id === item.id)
                                    ?.issues.find((row) => row.id === issue.id)?.hasPhoto && (
                                    <EvidenceButton issueId={issue.id} />
                                )}
                            </div>
                        ))}
                    </div>
                ))}
            </Card>
            <Card title="Order details">
                <dl className="record-details">
                    <div>
                        <dt>Customer type</dt>
                        <dd>{categoryOf(order)}</dd>
                    </div>
                    <div>
                        <dt>Submitted</dt>
                        <dd>{formatDateTime(order.submitted_at)}</dd>
                    </div>
                    <div>
                        <dt>Received</dt>
                        <dd>{formatDateTime(order.received_at)}</dd>
                    </div>
                    <div>
                        <dt>Due</dt>
                        <dd>{formatDateTime(order.due_at)}</dd>
                    </div>
                    <div>
                        <dt>Completed</dt>
                        <dd>{formatDateTime(order.completed_at)}</dd>
                    </div>
                    <div>
                        <dt>Intake staff</dt>
                        <dd>
                            {order.staff_user_laundry_order_intake_staff_idTostaff_user?.display_name ?? '—'}
                        </dd>
                    </div>
                    <div>
                        <dt>Processing staff</dt>
                        <dd>
                            {order.staff_user_laundry_order_processing_staff_idTostaff_user?.display_name ??
                                'Awaiting assignment'}
                        </dd>
                    </div>
                </dl>
            </Card>
        </div>
    )
}

function EvidenceButton({ issueId }: { issueId: string }) {
    const { request } = useAuth()
    const [error, setError] = useState(''),
        [busy, setBusy] = useState(false)
    async function view() {
        setBusy(true)
        setError('')
        try {
            const blob = await request<Blob>('/staff/photos/issues/' + issueId, { responseType: 'blob' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'laundry-evidence'
            a.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Evidence unavailable.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <Button variant="secondary" disabled={busy} onClick={() => void view()}>
                Download evidence
            </Button>
            {error && <p role="alert">{error}</p>}
        </>
    )
}

function Handoff({ order, onCollected }: { order: CounterOrder; onCollected: () => void }) {
    const { request } = useAuth()
    const [counts, setCounts] = useState<Record<string, number>>({}),
        [confirm, setConfirm] = useState(false),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('')
    const type = order.is_internal ? 'INTERNAL' : order.customer?.customer_type
    const canCollect = type === 'INTERNAL' || type === 'CORPORATE'
    const valid =
        order.order_item.length > 0 &&
        order.order_item.every((item) => item.verified_qty !== null && counts[item.id] === item.verified_qty)
    async function collect() {
        if (!valid || !canCollect || busy) return
        setBusy(true)
        setError('')
        try {
            await request(
                '/staff/' +
                    (type === 'INTERNAL' ? 'internal' : 'corporate') +
                    '/orders/' +
                    order.id +
                    '/collect',
                {
                    method: 'POST',
                    body: JSON.stringify({
                        items: order.order_item.map((item) => ({
                            orderItemId: item.id,
                            handoffQuantity: counts[item.id],
                        })),
                    }),
                },
            )
            setConfirm(false)
            onCollected()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to confirm handoff.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="admin-split">
            <Card title="Physical handoff">
                <DataTable caption="Handoff counts">
                    <thead>
                        <tr>
                            <th>Item</th>
                            <th>Verified</th>
                            <th>Actual return</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.order_item.map((item) => (
                            <tr key={item.id}>
                                <td>
                                    {item.item_type.name} · {item.service_type.name}
                                </td>
                                <td>{item.verified_qty ?? '—'}</td>
                                <td>
                                    <input
                                        type="number"
                                        className="form-control counter-quantity"
                                        aria-label={
                                            'Return ' + item.item_type.name + ' ' + item.service_type.name
                                        }
                                        min={0}
                                        step={1}
                                        disabled={busy || !canCollect}
                                        value={counts[item.id] ?? ''}
                                        onChange={(e) =>
                                            setCounts((old) => ({
                                                ...old,
                                                [item.id]: e.target.valueAsNumber,
                                            }))
                                        }
                                    />
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </DataTable>
                {canCollect ? (
                    <>
                        <p>Return quantities must match verified counts before collection.</p>
                        <Button disabled={!valid || busy} onClick={() => setConfirm(true)}>
                            Confirm {type === 'INTERNAL' ? 'internal collection' : 'corporate collection'}
                        </Button>
                    </>
                ) : (
                    <p>Billing and payment confirmation is the next cashier billing workflow.</p>
                )}
            </Card>
            <Card title="Billing status">
                {type === 'INTERNAL' ? (
                    <p className="inline-notice">Internal laundry · Non-billable</p>
                ) : type === 'CORPORATE' ? (
                    <p>Account billing · Collected orders are included in the corporate billing cycle.</p>
                ) : (
                    <ApprovalPanel orderId={order.id} />
                )}
            </Card>
            {confirm && (
                <ConfirmDialog
                    title="Confirm physical handoff"
                    description={
                        type === 'INTERNAL'
                            ? 'This will complete the non-billable internal order.'
                            : 'This will collect the order for its corporate billing cycle.'
                    }
                    label="Confirm collection"
                    busy={busy}
                    error={error}
                    onCancel={() => setConfirm(false)}
                    onConfirm={() => void collect()}
                />
            )}
        </div>
    )
}

function ApprovalPanel({ orderId }: { orderId: string }) {
    const query = useOperationsQuery<ApprovalPreview>('/staff/billing/orders/' + orderId + '/approval')
    return (
        <QueryView query={query}>
            {(data) => (
                <>
                    <dl className="record-details">
                        <div>
                            <dt>Estimated total</dt>
                            <dd>{formatLkr(data.totalLkr)}</dd>
                        </div>
                        <div>
                            <dt>Tax</dt>
                            <dd>{formatLkr(data.taxLkr)}</dd>
                        </div>
                        <div>
                            <dt>Approval threshold</dt>
                            <dd>{formatLkr(data.thresholdLkr)}</dd>
                        </div>
                    </dl>
                    <Badge variant={data.required && !data.approved ? 'warning' : 'success'}>
                        {data.required && !data.approved
                            ? 'Admin approval required'
                            : 'Billing preview available'}
                    </Badge>
                </>
            )}
        </QueryView>
    )
}
