import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { TextField } from '../../components/TextField'
import { Filter, QueryView, SaveDialog, SelectField, Tabs, colomboDate, input } from './ConfigurationShared'
import { displayLabel, formatDateTime, formatLkr, useOperationsQuery } from './operations-data'

interface Invoice {
    id: string
    invoice_no: string
    invoice_type: string
    status: string
    issued_at: string
    due_at: string | null
    period_start: string | null
    period_end: string | null
    guest_stay_id: string | null
    customer: { id: string; name: string }
    subtotal_lkr: string
    tax_lkr: string
    total_lkr: string
    payableLkr: string
    paidLkr: string
    outstandingLkr: string
    invoice_line: { description: string; quantity: number; amount_lkr: string; unit_price_lkr: string; order_id: string | null; laundry_order: { order_ref: string } }[]
    folio_posting_folio_posting_invoice_idToinvoice: { status: string } | null
    invoice_adjustment: {
        adjustment_type: string
        signed_amount_lkr: string
        reason: string
        created_at: string
    }[]
    payment: { id: string; method: string; status: string; amount_lkr: string; recorded_at: string; maskedReference: string | null }[]
}
interface Coupon {
    id: string
    code: string
    discount_type: 'FIXED' | 'PERCENT'
    discount_value: string
    valid_from: string
    valid_until: string
    is_active: boolean
    invoice_adjustment: { invoice_id: string } | null
}
type Mode = 'price' | 'cancel' | 'discount' | 'coupon' | 'settle'
const methods = [
    { value: 'CASH', label: 'Cash' },
    { value: 'CARD', label: 'Card' },
    { value: 'BANK_TRANSFER', label: 'Bank transfer' },
]

export function FinancialRecordsPage() {
    const { state } = useAuth()
    const admin = state.status === 'signed-in' && state.user.role === 'ADMIN'
    const [tab, setTab] = useState('invoices')
    const tabs = [
        { value: 'invoices', label: 'Invoices' },
        ...(admin
            ? [
                  { value: 'coupons', label: 'Coupons' },
                  { value: 'adjustments', label: 'Adjustments' },
              ]
            : [{ value: 'split', label: 'Split payment' }, { value: 'split-customer', label: 'Split customer' }]),
        { value: 'consolidated', label: 'Consolidated' },
    ]
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>{admin ? 'Financial records' : 'Invoice lookup & settlement'}</h1>
                    <p>{admin ? 'Invoices, coupons and adjustments' : 'Review invoices and record corporate settlements.'}</p>
                </div>
                <div className="action-group"><Link className="button button--secondary" to="/staff/folios">Guest folios</Link>{!admin&&<Link className="button button--primary" to="/staff/handoff">Ready queue</Link>}</div>
            </header>
            <Tabs current={tab} values={tabs} onChange={setTab} />
            {tab === 'coupons' && admin ? <Coupons /> : tab === 'split' ? <Card title="Split payment"><p>Open a ready walk-in order to allocate its complete payable amount across cash, card and bank transfer.</p><Link className="button button--primary" to="/staff/handoff?category=WALK_IN">Open ready walk-in orders</Link></Card> : tab === 'split-customer' ? <Card title="Split bill between customers"><p>Pending accounting rules and API support.</p><Button disabled>Split customer bill</Button></Card> : <InvoiceDirectory key={tab} tab={tab} />}
        </section>
    )
}

function InvoiceDirectory({ tab }: { tab: string }) {
    const [routeParams] = useSearchParams()
    const [search, setSearch] = useState(routeParams.get('search')?.slice(0,120)??''),
        [type, setType] = useState(''),
        [status, setStatus] = useState(''),
        [from, setFrom] = useState(''),
        [to, setTo] = useState(''),
        [periodDate, setPeriodDate] = useState(''),
        [offset, setOffset] = useState(0),
        [selected, setSelected] = useState(''),
        [chosen, setChosen] = useState<Invoice[]>([]),
        [notice, setNotice] = useState('')
    const params = new URLSearchParams({
        search,
        limit: '30',
        offset: String(offset),
        ...(type ? { invoiceType: type } : {}),
        ...(status ? { status } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(periodDate ? { periodDate } : {}),
        ...(tab === 'adjustments' ? { adjustmentsOnly: 'true' } : {}),
    })
    const invoices = useOperationsQuery<Invoice[]>('/staff/workspace/invoices?' + params)
    function change(setter: (value: string) => void, value: string) {
        setter(value)
        setOffset(0)
        setSelected('')
        setChosen([])
    }
    function toggle(invoice: Invoice) {
        setChosen((rows) =>
            rows.some((row) => row.id === invoice.id)
                ? rows.filter((row) => row.id !== invoice.id)
                : [...rows, invoice],
        )
    }
    return (
        <>
            <div className="admin-filters">
                <input
                    className="form-control search-input"
                    aria-label="Search invoice"
                    placeholder="Search invoice / order / customer"
                    value={search}
                    onChange={(event) => change(setSearch, event.target.value)}
                />
                <Filter
                    label="Invoice type"
                    value={type}
                    onChange={(value) => change(setType, value)}
                    options={[
                        { value: '', label: 'All types' },
                        ...['GUEST', 'WALK_IN', 'CORPORATE'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                    ]}
                />
                <Filter
                    label="Invoice status"
                    value={status}
                    onChange={(value) => change(setStatus, value)}
                    options={[
                        { value: '', label: 'All statuses' },
                        ...['ISSUED', 'PART_PAID', 'PAID', 'CANCELLED'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                    ]}
                />
                <input
                    className="form-control"
                    type="date"
                    aria-label="Issued from"
                    value={from}
                    onChange={(event) => change(setFrom, event.target.value)}
                />
                <input
                    className="form-control"
                    type="date"
                    aria-label="Issued until"
                    value={to}
                    onChange={(event) => change(setTo, event.target.value)}
                />
                <label className="report-field">Corporate period date<input className="form-control" type="date" value={periodDate} onChange={event=>change(setPeriodDate,event.target.value)}/></label>
                <Button variant="secondary" onClick={invoices.reload}>
                    Refresh
                </Button>
            </div>
            {notice && (
                <p className="inline-notice success" role="status">
                    {notice}
                </p>
            )}
            <QueryView query={invoices}>
                {(data) => {
                    const invoice = data.find((row) => row.id === selected) ?? data[0]
                    return (
                        <div className="admin-split">
                            <Card title={tab === 'adjustments' ? 'Adjusted invoices' : 'Issued invoices'}>
                                <DataTable caption="Invoice records">
                                    <thead>
                                        <tr>
                                            {tab === 'consolidated' && <th>Select</th>}
                                            <th>Invoice</th>
                                            <th>Customer</th>
                                            <th>Payable</th>
                                            <th>Paid</th>
                                            <th>Remaining</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {data.map((row) => (
                                            <tr key={row.id}>
                                                {tab === 'consolidated' && (
                                                    <td>
                                                        <input
                                                            type="checkbox"
                                                            aria-label={'Include ' + row.invoice_no}
                                                            checked={chosen.some(
                                                                (item) => item.id === row.id,
                                                            )}
                                                            disabled={
                                                                row.status === 'CANCELLED' ||
                                                                chosen.some(
                                                                    (item) =>
                                                                        item.customer.id !==
                                                                            row.customer.id ||
                                                                        item.guest_stay_id !==
                                                                            row.guest_stay_id,
                                                                )
                                                            }
                                                            onChange={() => toggle(row)}
                                                        />
                                                    </td>
                                                )}
                                                <td>
                                                    <button
                                                        className="plain-action table-action"
                                                        onClick={() => setSelected(row.id)}
                                                    >
                                                        {row.invoice_no}
                                                    </button>
                                                    <small>{formatDateTime(row.issued_at)}</small>
                                                </td>
                                                <td>{row.customer.name}</td>
                                                <td>{formatLkr(row.payableLkr)}</td>
                                                <td>{formatLkr(row.paidLkr)}</td>
                                                <td>{formatLkr(row.outstandingLkr)}</td>
                                                <td>
                                                    <Badge
                                                        variant={
                                                            row.status === 'PAID'
                                                                ? 'success'
                                                                : row.status === 'CANCELLED'
                                                                  ? 'neutral'
                                                                  : 'warning'
                                                        }
                                                    >
                                                        {displayLabel(row.status)}
                                                    </Badge>
                                                </td>
                                            </tr>
                                        ))}
                                        {!data.length && (
                                            <tr>
                                                <td colSpan={tab === 'consolidated' ? 7 : 6}>
                                                    No matching invoices.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </DataTable>
                                <footer className="table-footer">
                                    Showing {data.length} invoices{' '}
                                    <div className="action-group">
                                        <Button
                                            variant="secondary"
                                            disabled={offset === 0}
                                            onClick={() => setOffset((value) => Math.max(0, value - 30))}
                                        >
                                            Previous
                                        </Button>
                                        <Button
                                            variant="secondary"
                                            disabled={data.length < 30}
                                            onClick={() => setOffset((value) => value + 30)}
                                        >
                                            Next
                                        </Button>
                                    </div>
                                </footer>
                            </Card>
                            {tab === 'consolidated' ? (
                                <ConsolidatedPanel chosen={chosen} />
                            ) : invoice ? (
                                <InvoicePanel
                                    key={invoice.id}
                                    invoice={invoice}
                                    onSaved={(message) => {
                                        setNotice(message)
                                        invoices.reload()
                                    }}
                                />
                            ) : (
                                <Card title="Invoice details">
                                    <p>
                                        Select an issued invoice to review its original charges and payment
                                        records.
                                    </p>
                                </Card>
                            )}
                        </div>
                    )
                }}
            </QueryView>
        </>
    )
}

function InvoicePanel({ invoice, onSaved }: { invoice: Invoice; onSaved: (message: string) => void }) {
    const { state } = useAuth()
    const user = state.status === 'signed-in' ? state.user : undefined
    const adjustment = user?.role === 'ADMIN' && user.permissions.includes('ADJUST_INVOICES')
    const discount = !!user?.permissions.includes('APPLY_DISCOUNTS')
    const [mode, setMode] = useState<Mode>(),
        [method, setMethod] = useState('CASH')
    const available = invoice.status !== 'CANCELLED'
    return (
        <div className="financial-detail">
            <div className="financial-print">
                <Card title={invoice.invoice_no}>
                    <h3>
                        {invoice.customer.name} · {displayLabel(invoice.invoice_type)}
                    </h3>
                    <small>Issued {formatDateTime(invoice.issued_at)}</small>
                    {invoice.due_at&&<p>Due {formatDateTime(invoice.due_at)}</p>}
                    {invoice.period_start&&invoice.period_end&&<p>Billing period {invoice.period_start.slice(0,10)} – {invoice.period_end.slice(0,10)}</p>}
                    {invoice.folio_posting_folio_posting_invoice_idToinvoice&&<p>Folio posting <Badge>{displayLabel(invoice.folio_posting_folio_posting_invoice_idToinvoice.status)}</Badge></p>}
                    <dl className="record-details">
                        <div>
                            <dt>Original total</dt>
                            <dd>{formatLkr(invoice.total_lkr)}</dd>
                        </div>
                        <div>
                            <dt>Tax</dt>
                            <dd>{formatLkr(invoice.tax_lkr)}</dd>
                        </div>
                        <div>
                            <dt>Current payable</dt>
                            <dd>{formatLkr(invoice.payableLkr)}</dd>
                        </div>
                        <div>
                            <dt>Paid</dt>
                            <dd>{formatLkr(invoice.paidLkr)}</dd>
                        </div>
                        <div>
                            <dt>Outstanding</dt>
                            <dd>
                                <strong>{formatLkr(invoice.outstandingLkr)}</strong>
                            </dd>
                        </div>
                    </dl>
                    <h3>Invoice lines</h3>
                    {invoice.invoice_line.map((line, index) => (
                        <div className="record-details" key={index}>
                            <div>
                                <span>
                                    {line.description} × {line.quantity} · {formatLkr(line.unit_price_lkr)}
                                </span>
                                <strong>{formatLkr(line.amount_lkr)}</strong>
                            </div>
                            <small>{line.laundry_order?.order_ref}</small>
                            {line.order_id && user?.role === 'ADMIN' && (
                                <Link className="table-action" to={'/staff/orders/' + line.order_id}>
                                    Order details
                                </Link>
                            )}
                        </div>
                    ))}
                    <h3>Adjustments</h3>
                    {invoice.invoice_adjustment.length ? (
                        invoice.invoice_adjustment.map((row, index) => (
                            <div key={index} className="record-details">
                                <div>
                                    <span>{displayLabel(row.adjustment_type)}</span>
                                    <strong>{formatLkr(row.signed_amount_lkr)}</strong>
                                </div>
                                <p>
                                    {row.reason} · {formatDateTime(row.created_at)}
                                </p>
                            </div>
                        ))
                    ) : (
                        <p>No adjustments.</p>
                    )}
                    <h3>Payments</h3>
                    {invoice.payment.length ? (
                        invoice.payment.map((row) => (
                            <div key={row.id} className="record-details">
                                <div>
                                    <span>
                                        {row.method==='CITY_LEDGER'?'City ledger (account credit)':displayLabel(row.method)} {row.maskedReference} · {displayLabel(row.status)}
                                    </span>
                                    <strong>{formatLkr(row.amount_lkr)}</strong>
                                </div>
                                <small>{formatDateTime(row.recorded_at)}</small>
                            </div>
                        ))
                    ) : (
                        <p>No recorded payments.</p>
                    )}
                    <Button variant="secondary" className="full-width" onClick={() => window.print()}>
                        Print invoice
                    </Button>
                </Card>
            </div>
            {available && (
                <Card title={adjustment||discount?'Adjustment preview':'Settlement'}>
                    <dl className="record-details">
                        <div>
                            <dt>Original invoice</dt>
                            <dd>{formatLkr(invoice.total_lkr)}</dd>
                        </div>
                        <div>
                            <dt>Current payable</dt>
                            <dd>{formatLkr(invoice.payableLkr)}</dd>
                        </div>
                    </dl>
                    <p>
                        Original invoice amounts and existing payment records are retained. The server
                        validates each adjustment against the current payable balance.
                    </p>
                    {adjustment && (
                        <>
                            <Button className="full-width" onClick={() => setMode('price')}>
                                Review price change
                            </Button>
                            <Button
                                className="full-width"
                                variant="secondary"
                                disabled={Number(invoice.paidLkr) > 0}
                                onClick={() => setMode('cancel')}
                            >
                                Review cancellation
                            </Button>
                        </>
                    )}
                    {discount && (
                        <>
                            <Button
                                variant="secondary"
                                className="full-width"
                                disabled={Number(invoice.outstandingLkr) <= 0}
                                onClick={() => setMode('discount')}
                            >
                                Apply manual discount
                            </Button>
                            <Button
                                variant="secondary"
                                className="full-width"
                                disabled={Number(invoice.outstandingLkr) <= 0}
                                onClick={() => setMode('coupon')}
                            >
                                Apply coupon
                            </Button>
                        </>
                    )}
                    {invoice.invoice_type === 'CORPORATE' && Number(invoice.outstandingLkr) > 0 && (
                        <Button className="full-width" onClick={() => setMode('settle')}>
                            Record settlement
                        </Button>
                    )}
                    {Number(invoice.paidLkr) > 0 && (
                        <p>
                            Refund reconciliation is required before reducing the obligation below settled
                            payments.
                        </p>
                    )}
                </Card>
            )}
            {mode && (
                <SaveDialog
                    title={
                        mode === 'settle'
                            ? 'Record corporate settlement'
                            : mode === 'price'
                              ? 'Price change'
                              : mode === 'cancel'
                                ? 'Invoice cancellation'
                                : mode === 'discount'
                                  ? 'Manual discount'
                                  : 'Redeem coupon'
                    }
                    path={
                        '/staff/billing/' +
                        (mode === 'settle'
                            ? 'corporate/invoices/' + invoice.id + '/settle'
                            : 'invoices/' +
                              invoice.id +
                              (mode === 'price' || mode === 'cancel' ? '/adjust' : '/discount'))
                    }
                    method="POST"
                    payload={(fields) => {
                        const reason = input(fields, 'reason'),
                            expectedPayableLkr = invoice.payableLkr
                        if (mode === 'settle')
                            return {
                                expectedOutstandingLkr: invoice.outstandingLkr,
                                payment: {
                                    method,
                                    amountLkr: input(fields, 'amount'),
                                    ...(method === 'CARD'
                                        ? { cardLast4: input(fields, 'last4') }
                                        : method === 'BANK_TRANSFER'
                                          ? { bankReference: input(fields, 'reference') }
                                          : {}),
                                },
                            }
                        if (mode === 'price')
                            return {
                                type: 'PRICE_CHANGE',
                                expectedPayableLkr,
                                correctedPayableLkr: input(fields, 'amount'),
                                reason,
                            }
                        if (mode === 'cancel') return { type: 'CANCELLATION', expectedPayableLkr, reason }
                        if (mode === 'discount')
                            return {
                                type: 'MANUAL_DISCOUNT',
                                expectedPayableLkr,
                                amountLkr: input(fields, 'amount'),
                                reason,
                            }
                        return {
                            type: 'COUPON',
                            expectedPayableLkr,
                            couponCode: input(fields, 'code'),
                            reason,
                        }
                    }}
                    review={(payload) => {
                        if(mode==='settle'){
                            const payment=(payload as {payment:{amountLkr:string}}).payment.amountLkr
                            const remaining=(Math.round(Number(invoice.outstandingLkr)*100)-Math.round(Number(payment)*100))/100
                            return `Confirm settlement of ${formatLkr(payment)} for ${invoice.invoice_no}. Remaining balance ${formatLkr(remaining.toFixed(2))}.`
                        }
                        return `Confirm ${mode === 'price' ? 'corrected payable ' + formatLkr((payload as { correctedPayableLkr: string }).correctedPayableLkr) : mode === 'cancel' ? 'cancellation' : mode === 'discount' ? 'discount of ' + formatLkr((payload as { amountLkr: string }).amountLkr) : 'coupon redemption'} for ${invoice.invoice_no}.`
                    }}
                    onClose={() => setMode(undefined)}
                    onSaved={() => {
                        setMode(undefined)
                        onSaved('Invoice financial record updated.')
                    }}
                >
                    {mode === 'settle' && (
                        <>
                            <Filter
                                label="Payment method"
                                value={method}
                                onChange={setMethod}
                                options={methods}
                            />
                            {method === 'CARD' && (
                                <TextField
                                    label="Card last four digits"
                                    name="last4"
                                    pattern="[0-9]{4}"
                                    required
                                />
                            )}
                            {method === 'BANK_TRANSFER' && (
                                <TextField
                                    label="Bank transfer reference"
                                    name="reference"
                                    required
                                    maxLength={100}
                                />
                            )}
                        </>
                    )}
                    {(mode === 'price' || mode === 'discount' || mode === 'settle') && (
                        <TextField
                            label={mode === 'price' ? 'Corrected payable (LKR)' : 'Amount (LKR)'}
                            name="amount"
                            type="number"
                            min={mode === 'price' ? '0' : '0.01'}
                            max={mode === 'settle'||mode==='discount'?invoice.outstandingLkr:undefined}
                            step="0.01"
                            defaultValue={
                                mode === 'price'
                                    ? invoice.payableLkr
                                    : mode === 'settle'
                                      ? invoice.outstandingLkr
                                      : undefined
                            }
                            required
                        />
                    )}
                    {mode === 'coupon' && (
                        <TextField label="Coupon code" name="code" required maxLength={40} />
                    )}{' '}
                    {mode !== 'settle' && <TextField label="Reason" name="reason" maxLength={300} required />}
                </SaveDialog>
            )}
        </div>
    )
}

function Coupons() {
    const { state } = useAuth(),
        allowed = state.status === 'signed-in' && state.user.permissions.includes('APPLY_DISCOUNTS')
    const query = useOperationsQuery<Coupon[]>('/staff/billing/coupons')
    const [create, setCreate] = useState(false),
        [notice, setNotice] = useState('')
    return (
        <>
            <div className="admin-filters">
                <Button disabled={!allowed} onClick={() => setCreate(true)}>
                    Create coupon
                </Button>
                <Button variant="secondary" onClick={query.reload}>
                    Refresh
                </Button>
            </div>
            {notice && (
                <p className="inline-notice success" role="status">
                    {notice}
                </p>
            )}
            <QueryView query={query}>
                {(data) => (
                    <Card title="Coupons">
                        <DataTable caption="Coupons">
                            <thead>
                                <tr>
                                    <th>Code</th>
                                    <th>Discount</th>
                                    <th>Valid from</th>
                                    <th>Valid until</th>
                                    <th>Status</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.map((row) => (
                                    <tr key={row.id}>
                                        <td>{row.code}</td>
                                        <td>
                                            {row.discount_type === 'PERCENT'
                                                ? row.discount_value + '%'
                                                : formatLkr(row.discount_value)}
                                        </td>
                                        <td>{formatDateTime(row.valid_from)}</td>
                                        <td>{formatDateTime(row.valid_until)}</td>
                                        <td>
                                            <Badge>
                                                {row.invoice_adjustment
                                                    ? 'Used'
                                                    : !row.is_active
                                                      ? 'Inactive'
                                                      : Date.parse(row.valid_from) > Date.now()
                                                        ? 'Scheduled'
                                                        : Date.parse(row.valid_until) <= Date.now()
                                                          ? 'Expired'
                                                          : 'Active'}
                                            </Badge>
                                        </td>
                                    </tr>
                                ))}
                                {!data.length && (
                                    <tr>
                                        <td colSpan={5}>No coupons configured.</td>
                                    </tr>
                                )}
                            </tbody>
                        </DataTable>
                    </Card>
                )}
            </QueryView>
            {create && (
                <SaveDialog
                    title="Create coupon"
                    path="/staff/billing/coupons"
                    method="POST"
                    onClose={() => setCreate(false)}
                    onSaved={() => {
                        setCreate(false)
                        setNotice('Coupon created.')
                        query.reload()
                    }}
                    payload={(fields) => ({
                        code: input(fields, 'code'),
                        discountType: input(fields, 'type'),
                        discountValue: input(fields, 'amount'),
                        validFrom: colomboDate(input(fields, 'from')),
                        validUntil: colomboDate(input(fields, 'until')),
                    })}
                >
                    <TextField label="Coupon code" name="code" maxLength={40} required />
                    <SelectField
                        label="Discount type"
                        name="type"
                        options={[
                            { value: 'FIXED', label: 'Fixed LKR' },
                            { value: 'PERCENT', label: 'Percent' },
                        ]}
                    />
                    <TextField
                        label="Discount value"
                        name="amount"
                        type="number"
                        min="0.01"
                        step="0.01"
                        required
                    />
                    <TextField label="Valid from (Colombo)" name="from" type="datetime-local" required />
                    <TextField label="Valid until (Colombo)" name="until" type="datetime-local" required />
                </SaveDialog>
            )}
        </>
    )
}

interface Statement {
    customerName: string
    totalLkr: string
    paidLkr: string
    outstandingLkr: string
    invoices: { invoiceNo: string; payableLkr: string; paidLkr: string; outstandingLkr: string }[]
}
function ConsolidatedPanel({ chosen }: { chosen: Invoice[] }) {
    const { request } = useAuth()
    const [result, setResult] = useState<{ key: string; statement: Statement }>(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('')
    const key = chosen.map((row) => row.id).join(',')
    async function generate() {
        setBusy(true)
        setError('')
        try {
            setResult({
                key,
                statement: await request<Statement>('/staff/billing/consolidated-bill', {
                    method: 'POST',
                    body: JSON.stringify({ invoiceIds: chosen.map((row) => row.id) }),
                }),
            })
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to generate the statement.')
        } finally {
            setBusy(false)
        }
    }
    const statement = result?.key === key ? result.statement : undefined
    return (
        <div className="financial-print">
            <Card title="Consolidated statement">
                <p>Select at least two non-cancelled invoices for the same customer and stay.</p>
                <p>{chosen.length} invoices selected.</p>
                <Button
                    className="full-width"
                    disabled={busy || chosen.length < 2 || chosen.length > 100}
                    onClick={() => void generate()}
                >
                    {busy ? 'Calculating…' : 'Generate statement'}
                </Button>
                {error && (
                    <p className="error-message" role="alert">
                        {error}
                    </p>
                )}
                {statement && (
                    <>
                        <h3>{statement.customerName}</h3>
                        {statement.invoices.map((row) => (
                            <div className="record-details" key={row.invoiceNo}>
                                <div>
                                    <span>{row.invoiceNo}</span>
                                    <strong>{formatLkr(row.payableLkr)}</strong>
                                </div>
                            </div>
                        ))}
                        <dl className="record-details">
                            <div>
                                <dt>Total</dt>
                                <dd>{formatLkr(statement.totalLkr)}</dd>
                            </div>
                            <div>
                                <dt>Paid</dt>
                                <dd>{formatLkr(statement.paidLkr)}</dd>
                            </div>
                            <div>
                                <dt>Outstanding</dt>
                                <dd>{formatLkr(statement.outstandingLkr)}</dd>
                            </div>
                        </dl>
                        <Button className="full-width" variant="secondary" onClick={() => window.print()}>
                            Print statement
                        </Button>
                    </>
                )}
            </Card>
        </div>
    )
}
