import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { TextField } from '../../components/TextField'
import { Filter, QueryView, SaveDialog, input } from './ConfigurationShared'
import { displayLabel, formatDateTime, formatLkr, useOperationsQuery } from './operations-data'

type Folio = {
    id: string
    guest_stay_id: string
    status: string
    method: string
    amount_lkr: string
    external_reference: string | null
    posted_at: string | null
    pendingLkr: string
    checkoutBlocked: boolean
    guest_stay: { checked_out_at: string | null; room: { room_no: string } }
    invoice_folio_posting_invoice_idToinvoice: {
        id: string
        invoice_no: string
        status: string
        issued_at: string
        invoice_line: { laundry_order: { order_ref: string } }[]
    }
}
const pageSize = 20
export function GuestFolioPage() {
    const [search, setSearch] = useState(''),
        [status, setStatus] = useState(''),
        [from, setFrom] = useState(''),
        [to, setTo] = useState(''),
        [offset, setOffset] = useState(0),
        [selected, setSelected] = useState(''),
        [confirm, setConfirm] = useState<Folio>(),
        [notice, setNotice] = useState('')
    const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(offset),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(status ? { status } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
    })
    const query = useOperationsQuery<{ rows: Folio[]; total: number }>('/staff/billing/folios?' + params)
    const change = (setter: (value: string) => void, value: string) => {
        setter(value)
        setOffset(0)
        setSelected('')
    }
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Guest folio posting</h1>
                    <p>Manual hotel system posting</p>
                </div>
                <Button variant="secondary" onClick={query.reload}>
                    Refresh
                </Button>
            </header>
            <div className="admin-filters">
                <input
                    className="form-control search-input"
                    aria-label="Search room or invoice"
                    placeholder="Room / invoice reference"
                    value={search}
                    onChange={(e) => change(setSearch, e.target.value)}
                />
                <Filter
                    label="Folio status"
                    value={status}
                    onChange={(v) => change(setStatus, v)}
                    options={[
                        { value: '', label: 'All statuses' },
                        ...['PENDING', 'POSTED', 'FAILED'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                    ]}
                />
                <input
                    type="date"
                    className="form-control"
                    aria-label="Issued from"
                    value={from}
                    onChange={(e) => change(setFrom, e.target.value)}
                />
                <input
                    type="date"
                    className="form-control"
                    aria-label="Issued until"
                    value={to}
                    onChange={(e) => change(setTo, e.target.value)}
                />
            </div>
            {notice && (
                <p className="inline-notice success" role="status">
                    {notice}
                </p>
            )}
            <QueryView query={query}>
                {(data) => {
                    const row = data.rows.find((item) => item.id === selected) ?? data.rows[0]
                    const invoice = row?.invoice_folio_posting_invoice_idToinvoice
                    return (
                        <div className="admin-split">
                            <Card title="Laundry folio charges">
                                <DataTable caption="Guest folio charges">
                                    <thead>
                                        <tr>
                                            <th>Invoice</th>
                                            <th>Order</th>
                                            <th>Room</th>
                                            <th>Charge</th>
                                            <th>Status</th>
                                            <th>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.rows.map((item) => {
                                            const record = item.invoice_folio_posting_invoice_idToinvoice
                                            return (
                                                <tr key={item.id}>
                                                    <td>{record.invoice_no}</td>
                                                    <td>
                                                        {[
                                                            ...new Set(
                                                                record.invoice_line.map(
                                                                    (line) => line.laundry_order.order_ref,
                                                                ),
                                                            ),
                                                        ].join(', ')}
                                                    </td>
                                                    <td>{item.guest_stay.room.room_no}</td>
                                                    <td>{formatLkr(item.amount_lkr)}</td>
                                                    <td>
                                                        <Badge
                                                            variant={
                                                                item.status === 'POSTED'
                                                                    ? 'success'
                                                                    : 'warning'
                                                            }
                                                        >
                                                            {record.status === 'CANCELLED'
                                                                ? 'Cancelled invoice'
                                                                : displayLabel(item.status)}
                                                        </Badge>
                                                    </td>
                                                    <td>
                                                        <button
                                                            type="button"
                                                            className="plain-action table-action"
                                                            onClick={() => setSelected(item.id)}
                                                        >
                                                            View →
                                                        </button>
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                        {!data.rows.length && (
                                            <tr>
                                                <td colSpan={6}>No matching folio charges.</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </DataTable>
                                <footer className="table-footer">
                                    Showing {data.rows.length} of {data.total} records{' '}
                                    <div className="action-group">
                                        <Button
                                            variant="secondary"
                                            disabled={offset === 0}
                                            onClick={() =>
                                                setOffset((value) => Math.max(0, value - pageSize))
                                            }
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
                            {row && invoice ? (
                                <div className="admin-side">
                                    <Card title="Guest stay">
                                        <dl className="record-details">
                                            <div>
                                                <dt>Room</dt>
                                                <dd>{row.guest_stay.room.room_no}</dd>
                                            </div>
                                            <div>
                                                <dt>Stay</dt>
                                                <dd>
                                                    {row.guest_stay.checked_out_at ? 'Checked out' : 'Active'}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Pending charges</dt>
                                                <dd>{formatLkr(row.pendingLkr)}</dd>
                                            </div>
                                            <div>
                                                <dt>Checkout</dt>
                                                <dd>
                                                    {row.checkoutBlocked
                                                        ? 'Blocked by laundry'
                                                        : 'No laundry blockers'}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Invoice</dt>
                                                <dd>{invoice.invoice_no}</dd>
                                            </div>
                                            <div>
                                                <dt>Current folio charge</dt>
                                                <dd>{formatLkr(row.amount_lkr)}</dd>
                                            </div>
                                        </dl>
                                        <Link
                                            className="button button--secondary full-width"
                                            to={
                                                '/staff/billing?search=' +
                                                encodeURIComponent(invoice.invoice_no)
                                            }
                                        >
                                            View invoice
                                        </Link>
                                    </Card>
                                    <Card title="Hotel system posting">
                                        {row.status === 'POSTED' ? (
                                            <>
                                                <Badge variant="success">Posted</Badge>
                                                <p>Hotel reference: {row.external_reference ?? '—'}</p>
                                                <p>{formatDateTime(row.posted_at)}</p>
                                            </>
                                        ) : (
                                            <>
                                                <p className="inline-notice">
                                                    Confirm only after posting the charge in the hotel system.
                                                </p>
                                                <Button
                                                    className="full-width"
                                                    disabled={
                                                        invoice.status === 'CANCELLED' ||
                                                        row.method !== 'MANUAL'
                                                    }
                                                    onClick={() => setConfirm(row)}
                                                >
                                                    Confirm posting
                                                </Button>
                                            </>
                                        )}
                                    </Card>
                                </div>
                            ) : (
                                <Card title="Guest stay">
                                    <p>Select a folio charge to review its stay and posting status.</p>
                                </Card>
                            )}
                        </div>
                    )
                }}
            </QueryView>
            {confirm && (
                <SaveDialog
                    title="Confirm manual hotel posting"
                    description="Verify that the hotel system contains this amount against the selected guest stay."
                    method="POST"
                    path={'/staff/billing/folios/' + confirm.id + '/confirm'}
                    payload={(fields) => ({
                        expectedAmountLkr: confirm.amount_lkr,
                        expectedStayId: confirm.guest_stay_id,
                        ...(input(fields, 'reference')
                            ? { externalReference: input(fields, 'reference') }
                            : {}),
                    })}
                    review={() =>
                        'Confirm ' +
                        formatLkr(confirm.amount_lkr) +
                        ' for room ' +
                        confirm.guest_stay.room.room_no +
                        ' and invoice ' +
                        confirm.invoice_folio_posting_invoice_idToinvoice.invoice_no +
                        '.'
                    }
                    onClose={() => setConfirm(undefined)}
                    onSaved={() => {
                        setConfirm(undefined)
                        setNotice('Folio posting confirmed.')
                        query.reload()
                    }}
                >
                    <TextField label="Hotel folio reference" name="reference" maxLength={100} />
                    <dl className="record-details">
                        <div>
                            <dt>Posted amount</dt>
                            <dd>{formatLkr(confirm.amount_lkr)}</dd>
                        </div>
                    </dl>
                </SaveDialog>
            )}
        </section>
    )
}
