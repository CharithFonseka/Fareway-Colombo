import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { TextField } from '../../components/TextField'
import { QueryView, SaveDialog, input } from './ConfigurationShared'
import {
    displayLabel,
    formatDateTime,
    formatLkr,
    useOperationsQuery,
    type StaffRecord,
} from './operations-data'

interface DayRecord {
    id: string
    business_date: string
    status: 'OPEN' | 'CLOSED'
}
interface DayDetail extends DayRecord {
    opening_float_lkr: string
    expected_cash_lkr: string
    counted_cash_lkr: string | null
    closed_at: string | null
    approved_by_staff_id: string | null
    day_end_task: {
        id: string
        task_name: string
        is_complete: boolean
        completed_at: string | null
        completed_by_staff_id: string | null
    }[]
    payments: {
        method: string
        status: string
        _sum: { amount_lkr: string | null }
        _count: { _all: number }
    }[]
}
const today = () => new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)
const cashCents = (value: string) => Math.round(Number(value) * 100)

export function DayEndPage() {
    const { state } = useAuth()
    const allowed = state.status === 'signed-in' && state.user.permissions.includes('CLOSE_DAY')
    const [offset, setOffset] = useState(0),
        [selected, setSelected] = useState(''),
        [open, setOpen] = useState(false),
        [notice, setNotice] = useState('')
    const list = useOperationsQuery<{ rows: DayRecord[]; total: number }>(
        '/staff/billing/day-end?limit=30&offset=' + offset,
    )
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Day-end close</h1>
                    <p>Business-day checklist and cash reconciliation</p>
                </div>
                <Button disabled={!allowed} onClick={() => setOpen(true)}>
                    Open business day
                </Button>
            </header>
            {!allowed && (
                <p className="inline-notice">
                    CLOSE_DAY permission is required to open, complete tasks or close a business day.
                </p>
            )}
            {notice && (
                <p className="inline-notice success" role="status">
                    {notice}
                </p>
            )}
            <QueryView query={list}>
                {(data) => {
                    const record = data.rows.find((row) => row.id === selected) ?? data.rows[0]
                    return (
                        <>
                            <div className="admin-filters">
                                <label htmlFor="business-day-select">Business date</label>
                                <select
                                    className="form-control"
                                    id="business-day-select"
                                    value={record?.id ?? ''}
                                    onChange={(event) => setSelected(event.target.value)}
                                >
                                    {!data.rows.length && <option value="">No business days</option>}
                                    {data.rows.map((row) => (
                                        <option key={row.id} value={row.id}>
                                            {row.business_date.slice(0, 10)} · {displayLabel(row.status)}
                                        </option>
                                    ))}
                                </select>
                                <Button
                                    variant="secondary"
                                    disabled={offset === 0}
                                    onClick={() => {
                                        setOffset((value) => Math.max(0, value - 30))
                                        setSelected('')
                                    }}
                                >
                                    Previous dates
                                </Button>
                                <Button
                                    variant="secondary"
                                    disabled={offset + 30 >= data.total}
                                    onClick={() => {
                                        setOffset((value) => value + 30)
                                        setSelected('')
                                    }}
                                >
                                    Older dates
                                </Button>
                                <Button variant="secondary" onClick={list.reload}>
                                    Refresh
                                </Button>
                            </div>
                            {record ? (
                                <DayPanel
                                    key={record.id}
                                    id={record.id}
                                    allowed={allowed}
                                    onClosed={() => {
                                        setNotice('Business day closed successfully.')
                                        list.reload()
                                    }}
                                />
                            ) : (
                                <Card title="Business day">
                                    <p>No business days have been opened.</p>
                                    <p>
                                        Enter the actual opening float and approved checklist when you open a
                                        day.
                                    </p>
                                </Card>
                            )}
                        </>
                    )
                }}
            </QueryView>
            {open && (
                <SaveDialog
                    title="Open business day"
                    path="/staff/billing/day-end"
                    method="POST"
                    payload={(fields) => ({
                        businessDate: input(fields, 'date'),
                        openingFloatLkr: input(fields, 'float'),
                        tasks: input(fields, 'tasks')
                            .split(/\r?\n/)
                            .map((task) => task.trim())
                            .filter(Boolean),
                    })}
                    onClose={() => setOpen(false)}
                    onSaved={(result) => {
                        setOpen(false)
                        setOffset(0)
                        setSelected((result as { id: string }).id)
                        setNotice('Business day opened.')
                        list.reload()
                    }}
                >
                    <TextField
                        label="Business date"
                        name="date"
                        type="date"
                        max={today()}
                        defaultValue={today()}
                        required
                    />
                    <TextField
                        label="Opening float (LKR)"
                        name="float"
                        type="number"
                        min="0"
                        step="0.01"
                        required
                    />
                    <div className="form-field">
                        <label htmlFor="day-tasks">Approved checklist (one task per line)</label>
                        <textarea className="form-control" id="day-tasks" name="tasks" rows={4} required />
                    </div>
                </SaveDialog>
            )}
        </section>
    )
}

function DayPanel({ id, allowed, onClosed }: { id: string; allowed: boolean; onClosed: () => void }) {
    const query = useOperationsQuery<DayDetail>('/staff/billing/day-end/' + id)
    const { request } = useAuth()
    const staff = useOperationsQuery<StaffRecord[]>('/staff')
    const [counted, setCounted] = useState(''),
        [close, setClose] = useState(false),
        [busy, setBusy] = useState(''),
        [error, setError] = useState('')
    const person = (staffId: string | null) =>
        staff.result.status === 'success'
            ? (staff.result.data.find((row) => row.id === staffId)?.display_name ?? '—')
            : '—'
    async function complete(taskId: string) {
        setBusy(taskId)
        setError('')
        try {
            await request('/staff/billing/day-end/' + id + '/tasks/' + taskId + '/complete', {
                method: 'POST',
            })
            query.reload()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to complete the task.')
        } finally {
            setBusy('')
        }
    }
    return (
        <QueryView query={query}>
            {(day) => {
                const closed = day.status === 'CLOSED'
                const amount = closed ? (day.counted_cash_lkr ?? '') : counted
                const valid = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(amount)
                const difference = valid ? cashCents(amount) - cashCents(day.expected_cash_lkr) : null
                const completeTasks = day.day_end_task.every((task) => task.is_complete)
                return (
                    <>
                        <header className="operation-heading">
                            <div>
                                <h2>
                                    {day.business_date.slice(0, 10)}{' '}
                                    <Badge variant={closed ? 'success' : 'warning'}>
                                        {displayLabel(day.status)}
                                    </Badge>
                                </h2>
                                {closed && (
                                    <p>
                                        Closed by {person(day.approved_by_staff_id)} ·{' '}
                                        {formatDateTime(day.closed_at)}
                                    </p>
                                )}
                            </div>
                            {!closed ? (
                                <Button
                                    disabled={!allowed || !completeTasks || difference !== 0 || !!busy}
                                    onClick={() => setClose(true)}
                                >
                                    Close business day
                                </Button>
                            ) : (
                                <Link className="button button--primary" to="/staff/reports">
                                    View reports
                                </Link>
                            )}
                        </header>
                        <div className="metrics-grid">
                            <div className="metric-card">
                                <span>Opening float</span>
                                <strong>{formatLkr(day.opening_float_lkr)}</strong>
                            </div>
                            <div className="metric-card">
                                <span>Expected cash</span>
                                <strong>{formatLkr(day.expected_cash_lkr)}</strong>
                            </div>
                            <div className="metric-card">
                                <span>Counted cash</span>
                                <strong>{valid ? formatLkr(amount) : '—'}</strong>
                            </div>
                            <div className={'metric-card' + (difference === 0 ? ' reconciled-metric' : '')}>
                                <span>Difference</span>
                                <strong>
                                    {difference === null ? '—' : formatLkr((difference / 100).toFixed(2))}
                                </strong>
                            </div>
                        </div>
                        <div className="admin-split day-end-reconciliation">
                            <Card title="Close checklist">
                                {day.day_end_task.map((task) => (
                                    <div className="record-details" key={task.id}>
                                        <div>
                                            <span>
                                                <input
                                                    type="checkbox"
                                                    aria-label={task.task_name}
                                                    checked={task.is_complete}
                                                    disabled={
                                                        !allowed || closed || task.is_complete || !!busy
                                                    }
                                                    onChange={() => void complete(task.id)}
                                                />{' '}
                                                {task.task_name}
                                            </span>
                                            <small>
                                                {task.is_complete
                                                    ? formatDateTime(task.completed_at) +
                                                      ' · ' +
                                                      person(task.completed_by_staff_id)
                                                    : 'Pending'}
                                            </small>
                                        </div>
                                    </div>
                                ))}
                                {error && (
                                    <p role="alert" className="error-message">
                                        {error}
                                    </p>
                                )}
                            </Card>
                            <Card title="Cash reconciliation">
                                <dl className="record-details">
                                    <div>
                                        <dt>Opening float + settled cash receipts</dt>
                                        <dd>{formatLkr(day.expected_cash_lkr)}</dd>
                                    </div>
                                </dl>
                                <label htmlFor="counted-cash">Counted cash (LKR)</label>
                                <input
                                    id="counted-cash"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    className="form-control"
                                    value={amount}
                                    disabled={closed || !allowed}
                                    onChange={(event) => setCounted(event.target.value)}
                                />
                                {difference !== null && (
                                    <p className={'inline-notice ' + (difference === 0 ? 'success' : '')}>
                                        {difference === 0
                                            ? 'Cash reconciled.'
                                            : 'Cash difference ' + formatLkr((difference / 100).toFixed(2))}
                                    </p>
                                )}
                                {!closed && !completeTasks && (
                                    <p className="inline-notice">
                                        Complete every checklist task before closing.
                                    </p>
                                )}
                                {!closed && completeTasks && difference === 0 && (
                                    <p className="inline-notice success">
                                        All checklist tasks complete. Ready to close.
                                    </p>
                                )}
                            </Card>
                        </div>
                        <Card title="Payment summary">
                            <DataTable caption="Payments by method and status">
                                <thead>
                                    <tr>
                                        <th>Method</th>
                                        <th>Status</th>
                                        <th>Count</th>
                                        <th>Amount</th>
                                        <th>Drawer cash</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {day.payments.map((payment) => (
                                        <tr key={payment.method + payment.status}>
                                            <td>{displayLabel(payment.method)}</td>
                                            <td>{displayLabel(payment.status)}</td>
                                            <td>{payment._count._all}</td>
                                            <td>{formatLkr(payment._sum.amount_lkr ?? '0')}</td>
                                            <td>
                                                {payment.method === 'CASH' && payment.status === 'SETTLED'
                                                    ? 'Included'
                                                    : 'Excluded'}
                                            </td>
                                        </tr>
                                    ))}
                                    {!day.payments.length && (
                                        <tr>
                                            <td colSpan={5}>No recorded payments.</td>
                                        </tr>
                                    )}
                                </tbody>
                            </DataTable>
                        </Card>
                        {close && (
                            <SaveDialog
                                title="Close business day"
                                description="Closing permanently locks the business day for further applicable financial writes."
                                path={'/staff/billing/day-end/' + id + '/close'}
                                method="POST"
                                payload={() => ({ countedCashLkr: amount })}
                                review={() =>
                                    'Close ' +
                                    day.business_date.slice(0, 10) +
                                    ' with reconciled cash ' +
                                    formatLkr(amount) +
                                    '?'
                                }
                                onClose={() => setClose(false)}
                                onSaved={() => {
                                    setClose(false)
                                    onClosed()
                                }}
                            >
                                <p>
                                    Every checklist item must be complete. The server recalculates current
                                    cash before closing.
                                </p>
                            </SaveDialog>
                        )}
                    </>
                )
            }}
        </QueryView>
    )
}
