import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Badge } from '../../components/Badge'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { formatDateTime, formatLkr, displayLabel } from '../staff/operations-data'
import {
    CustomerShell,
    Heading,
    ErrorNotice,
    MoneyRow,
    post,
    fragment,
    useFragment,
} from './CustomerOrderPage'

type Item = {
    item_type_id: string
    service_type_id: string
    item_type: { name: string }
    service_type: { name: string }
    declared_qty: number
    verified_qty: number | null
}
type Tier = { name: string; turnaround_hours: number }
type Preview = {
    subtotalLkr: string
    tierSurchargeLkr: string
    estimatedTaxLkr: string | null
    estimatedTotalLkr: string | null
    totalBeforeTaxAdjustmentLkr: string
}
type Order = {
    handling_note?:string|null
    id: string
    order_ref: string
    status: string
    submitted_at: string
    received_at: string | null
    due_at: string | null
    completed_at: string | null
    order_item: Item[]
    service_tier: Tier
    pricePreview?: Preview
    orderEstimate?:Preview
    folio?: { status: string; amount_lkr: string } | null
}
type Receipt = {
    invoice_no: string
    status: string
    total_lkr: string
    tax_lkr: string
    payableLkr: string
    paidLkr: string
    outstandingLkr: string
    invoice_adjustment: { signed_amount_lkr: string }[]
    payment: { amount_lkr: string }[]
}
type Tracking = {
    handlingNote?:string|null
    orderId: string
    orderRef: string
    status: string
    submittedAt: string
    receivedAt: string | null
    dueAt: string | null
    completedAt: string | null
    items: Item[]
    serviceTier: Tier
    pricePreview?: Preview
    orderEstimate?:Preview
    receipt?: Receipt | null
}
const finished = ['DELIVERED', 'COLLECTED', 'CANCELLED']
function OrderSummary({ order, guest }: { order: Order; guest: boolean }) {
    const count = order.order_item.reduce((n, item) => n + (item.verified_qty ?? item.declared_qty), 0),
        steps = ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY', guest ? 'DELIVERED' : 'COLLECTED'],
        current = steps.indexOf(order.status),estimate=order.pricePreview??order.orderEstimate
    return (
        <>
            <Card
                title={
                    order.status === 'READY'
                        ? guest
                            ? 'Ready for delivery'
                            : 'Ready for collection'
                        : order.status === 'REQUESTED'
                          ? 'Awaiting physical handover'
                          : displayLabel(order.status)
                }
            >
                <p>
                    {order.service_tier?.name ?? ''} · {count} items
                </p>
                <p>
                    {order.status === 'REQUESTED'
                        ? 'Time starts after items are verified.'
                        : order.status === 'READY'
                          ? guest
                              ? 'Your room boy will deliver your laundry.'
                              : 'Collect from the laundry counter.'
                          : order.status === 'CANCELLED'
                            ? 'Request cancelled.'
                            : 'Submitted ' + formatDateTime(order.submitted_at)}
                </p>
                {order.due_at && <p>Due {formatDateTime(order.due_at)}</p>}
                {order.completed_at && <p>Completed {formatDateTime(order.completed_at)}</p>}
            </Card>
            <Card title="Order progress">
                <ol className="customer-timeline">
                    {['Request', 'Verified', 'Processing', 'Ready', 'Complete'].map((label, index) => (
                        <li key={label} className={index <= current ? 'reached' : ''}>
                            <span>{index + 1}</span>
                            <small>{label}</small>
                        </li>
                    ))}
                </ol>
            </Card>
            {order.handling_note && <Card title="Special handling"><p className="order-handling-note">{order.handling_note}</p></Card>}
            <h2>Your items</h2>
            {order.order_item.map((item, index) => (
                <article className="customer-item" key={index}>
                    <div>
                        <strong>{item.item_type?.name ?? 'Garment'}</strong>
                        <small>{item.service_type?.name ?? 'Laundry service'}</small>
                        {item.verified_qty !== null && item.verified_qty !== item.declared_qty && (
                            <small>Declared {item.declared_qty}</small>
                        )}
                    </div>
                    <strong>{item.verified_qty ?? item.declared_qty}</strong>
                </article>
            ))}
            {estimate && (
                <Card title="Bill summary">
                    <MoneyRow label="Subtotal" value={estimate.subtotalLkr} />
                    <MoneyRow label="Tier surcharge" value={estimate.tierSurchargeLkr} />
                    <MoneyRow label="Estimated tax" value={estimate.estimatedTaxLkr} />
                    <MoneyRow
                        label="Estimated total"
                        value={
                            estimate.estimatedTotalLkr ??
                            estimate.totalBeforeTaxAdjustmentLkr
                        }
                        strong
                    />
                </Card>
            )}
            {order.folio && (
                <Card title="Hotel folio">
                    <MoneyRow label="Guest folio charge" value={order.folio.amount_lkr} strong />
                    <p>Hotel posting {displayLabel(order.folio.status)}</p>
                </Card>
            )}
            {order.status === 'CANCELLED' && <p className="customer-info">No charge · Request cancelled</p>}
        </>
    )
}
export function GuestHistoryPage() {
    const token = useFragment('qr')
    return <GuestHistory key={token} token={token} />
}
function GuestHistory({ token }: { token: string }) {
    const [code, setCode] = useState(''),
        [show, setShow] = useState(false),
        [orders, setOrders] = useState<Order[]>(),
        [past, setPast] = useState(false),
        [selected, setSelected] = useState(''),
        [confirm, setConfirm] = useState<Order>(),
        [cancelled, setCancelled] = useState<Order>(),
        [error, setError] = useState(''),
        [busy, setBusy] = useState(false)
    const selectedOrder =
        orders?.find((row) => row.id === selected && finished.includes(row.status) === past) ??
        orders?.find((row) => finished.includes(row.status) === past)
    async function load() {
        if (!token || !code.trim() || busy) return
        setError('')
        setBusy(true)
        try {
            setOrders(
                await post<Order[]>('/guest/orders/history', { qrToken: token, accessCode: code.trim() }),
            )
            setSelected('')
        } catch {
            setOrders(undefined)
            setError('This code could not be verified. Ask hotel staff for your current code.')
        } finally {
            setBusy(false)
        }
    }
    async function cancel() {
        if (!confirm || busy) return
        setBusy(true)
        setError('')
        try {
            await post('/guest/orders/' + confirm.id + '/cancel', { qrToken: token, accessCode: code.trim() })
            setOrders((old) =>
                old?.map((row) => (row.id === confirm.id ? { ...row, status: 'CANCELLED' } : row)),
            )
            setPast(true)
            setSelected(confirm.id)
            setCancelled(confirm)
            setConfirm(undefined)
        } catch (err) {
            setConfirm(undefined)
            setOrders(undefined)
            setError(err instanceof Error ? err.message : 'Unable to cancel. Verify current status.')
        } finally {
            setBusy(false)
        }
    }
    if (cancelled)
        return (
            <CustomerShell label="Hotel guest">
                <section className="cancellation-result" role="status">
                    <span>Cancelled</span>
                    <h1>Request cancelled</h1>
                    <p className="text-muted">{cancelled.order_ref} · Current stay</p>
                    <p>Your request has been cancelled.</p>
                    <p>No charge applies to this request.</p>
                    <Button className="full-width" onClick={() => setCancelled(undefined)}>
                        Back to my laundry
                    </Button>
                </section>
            </CustomerShell>
        )
    return (
        <CustomerShell label="Hotel guest">
            <Heading title={confirm ? 'Cancel request' : 'My laundry'} subtitle="Current stay" />
            {!orders ? (
                <>
                    <Card title="Enter your stay code">
                        <p>Ask hotel staff for your access code.</p>
                        <form
                            onSubmit={(event) => {
                                event.preventDefault()
                                void load()
                            }}
                        >
                            <label>
                                Stay code
                                <input
                                    className="form-control"
                                    type={show ? 'text' : 'password'}
                                    value={code}
                                    onChange={(e) => setCode(e.target.value)}
                                    autoComplete="off"
                                    maxLength={128}
                                    required
                                />
                            </label>
                            <label>
                                <input
                                    type="checkbox"
                                    checked={show}
                                    onChange={(e) => setShow(e.target.checked)}
                                />{' '}
                                Show code
                            </label>
                            <ErrorNotice message={error} />
                            <Button className="full-width" type="submit" disabled={busy || !token}>
                                {busy ? 'Checking…' : 'View my laundry'}
                            </Button>
                        </form>
                    </Card>
                    <Link
                        className="button button--secondary full-width"
                        to={'/order' + fragment('qr', token)}
                    >
                        Back to laundry service
                    </Link>
                </>
            ) : confirm ? (
                <Card title="Cancel this request?">
                    <p>{confirm.order_ref} · Your room boy will be notified.</p>
                    <Button
                        variant="danger"
                        className="full-width"
                        disabled={busy}
                        onClick={() => void cancel()}
                    >
                        Confirm cancellation
                    </Button>
                    <Button
                        variant="secondary"
                        className="full-width"
                        disabled={busy}
                        onClick={() => setConfirm(undefined)}
                    >
                        Keep request
                    </Button>
                </Card>
            ) : (
                <>
                    <div className="customer-tabs">
                        <Button
                            variant={past ? 'secondary' : 'primary'}
                            onClick={() => {
                                setPast(false)
                                setSelected('')
                            }}
                        >
                            Current
                        </Button>
                        <Button
                            variant={past ? 'primary' : 'secondary'}
                            onClick={() => {
                                setPast(true)
                                setSelected('')
                            }}
                        >
                            Past
                        </Button>
                    </div>
                    {orders
                        .filter((row) => finished.includes(row.status) === past)
                        .map((row) => (
                            <article className="customer-item" key={row.id}>
                                <div>
                                    <strong>{row.order_ref}</strong>
                                    <small>{formatDateTime(row.submitted_at)}</small>
                                    <Button variant="secondary" onClick={() => setSelected(row.id)}>
                                        View details
                                    </Button>
                                </div>
                                <OrderStatusBadge status={row.status} />
                            </article>
                        ))}
                    {!selectedOrder ? (
                        <p>No {past ? 'past' : 'current'} requests for this stay.</p>
                    ) : (
                        <>
                            <OrderSummary order={selectedOrder} guest />
                            {selectedOrder.status === 'REQUESTED' && (
                                <Button
                                    variant="danger"
                                    className="full-width"
                                    onClick={() => setConfirm(selectedOrder)}
                                >
                                    Cancel request
                                </Button>
                            )}
                        </>
                    )}
                    <Button
                        variant="secondary"
                        className="full-width"
                        disabled={busy}
                        onClick={() => void load()}
                    >
                        Refresh
                    </Button>
                    <Button
                        variant="secondary"
                        className="full-width"
                        onClick={() => {
                            setOrders(undefined)
                            setCode('')
                            setConfirm(undefined)
                        }}
                    >
                        Close my laundry
                    </Button>
                </>
            )}
        </CustomerShell>
    )
}
export function WalkInTrackingPage() {
    const token = useFragment('token')
    return <WalkInTracking key={token} token={token} />
}
function WalkInTracking({ token }: { token: string }) {
    const [data, setData] = useState<Tracking>(),
        [error, setError] = useState(''),
        [revision, setRevision] = useState(0)
    useEffect(() => {
        if (!token) return
        const controller = new AbortController()
        post<Tracking>('/walk-in/orders/track', { trackingToken: token }, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setData(result)
                    setError('')
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setData(undefined)
                    setError('This tracking link could not be verified. Ask the counter for help.')
                }
            })
        return () => controller.abort()
    }, [token, revision])
    return (
        <CustomerShell label="Personal laundry">
            <Heading title="Track your order" subtitle={data?.orderRef} />
            {!token ? (
                <ErrorNotice message="Open the secure tracking link supplied with your order." />
            ) : error ? (
                <ErrorNotice message={error} />
            ) : data ? (
                <>
                    <OrderSummary
                        guest={false}
                        order={{
                            id: data.orderId,
                            order_ref: data.orderRef,
                            handling_note: data.handlingNote,
                            status: data.status,
                            submitted_at: data.submittedAt,
                            received_at: data.receivedAt,
                            due_at: data.dueAt,
                            completed_at: data.completedAt,
                            order_item: data.items,
                            service_tier: data.serviceTier,
                            pricePreview: data.pricePreview,
                            orderEstimate:data.orderEstimate,
                        }}
                    />
                    {data.receipt && (
                        <Card title={'Receipt ' + data.receipt.invoice_no}>
                            <MoneyRow label="Original invoice" value={data.receipt.total_lkr} />
                            <MoneyRow label="Tax" value={data.receipt.tax_lkr} />
                            {data.receipt.invoice_adjustment.map((row, index) => (
                                <MoneyRow key={index} label="Adjustment" value={row.signed_amount_lkr} />
                            ))}
                            {data.receipt.payment.map((row, index) => (
                                <MoneyRow key={index} label="Payment received" value={row.amount_lkr} />
                            ))}
                            <MoneyRow label="Payable" value={data.receipt.payableLkr} />
                            <MoneyRow label="Paid" value={data.receipt.paidLkr} />
                            <MoneyRow label="Outstanding" value={data.receipt.outstandingLkr} strong />
                            <Badge variant="success">{displayLabel(data.receipt.status)}</Badge>
                            <Button variant="secondary" className="full-width" onClick={() => window.print()}>
                                Print receipt
                            </Button>
                        </Card>
                    )}
                </>
            ) : (
                <p role="status">Loading your order…</p>
            )}
            {token && (
                <Button variant="secondary" className="full-width" onClick={() => setRevision((n) => n + 1)}>
                    Refresh order
                </Button>
            )}
            <p className="customer-info">Contact the laundry counter for assistance.</p>
        </CustomerShell>
    )
}
type Invoice = {
    invoiceNo: string
    companyName: string
    status: string
    issuedAt: string
    dueAt: string | null
    periodStart: string | null
    periodEnd: string | null
    subtotalLkr: string
    taxLkr: string
    taxPercent?: string
    originalTotalLkr: string
    payableLkr: string
    paidLkr: string
    outstandingLkr: string
    items: { description: string; quantity: number; unit_price_lkr: string; amount_lkr: string }[]
    adjustments: { adjustment_type: string; signed_amount_lkr: string }[]
}
type CompanyHistory = {
    companyName: string
    billingCycle: string
    creditDays: number
    orders: { order_ref: string; status: string; submitted_at: string; completed_at: string | null }[]
    invoices: {
        invoice_no: string
        status: string
        period_start: string | null
        period_end: string | null
        total_lkr: string
        issued_at: string
        due_at: string | null
        outstandingLkr: string
        payableLkr: string
    }[]
}
const period = (from: string | null, to: string | null) =>
    from && to ? from.slice(0, 10) + ' – ' + to.slice(0, 10) : '—'
export function CorporateInvoicePage() {
    const token = useFragment('token')
    return <CorporateInvoice key={token} token={token} />
}
function CorporateInvoice({ token }: { token: string }) {
    const [invoice, setInvoice] = useState<Invoice>(),
        [history, setHistory] = useState<CompanyHistory>(),
        [tab, setTab] = useState('invoices'),
        [month, setMonth] = useState(''),
        [error, setError] = useState(''),
        [busy, setBusy] = useState(false),
        [view, setView] = useState<'invoice' | 'history'>('invoice')
    useEffect(() => {
        if (!token) return
        const abort = new AbortController()
        post<Invoice>('/corporate/invoices/view', { token }, abort.signal)
            .then((data) => {
                if (!abort.signal.aborted) setInvoice(data)
            })
            .catch(() => {
                if (!abort.signal.aborted)
                    setError('Invalid or expired invoice link. Contact your laundry account representative.')
            })
        return () => abort.abort()
    }, [token])
    async function openHistory() {
        if (busy) return
        setError('')
        setBusy(true)
        try {
            setHistory(await post<CompanyHistory>('/corporate/invoices/history', { token }))
            setView('history')
        } catch {
            setError('Unable to verify this company link. Contact staff.')
        } finally {
            setBusy(false)
        }
    }
    async function openInvoice(invoiceNo: string) {
        setError('')
        setBusy(true)
        try {
            setInvoice(await post<Invoice>('/corporate/invoices/view', { token, invoiceNo }))
            setView('invoice')
        } catch {
            setError('Invoice unavailable. Contact staff.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <CustomerShell label="Corporate client">
            {!token ? (
                <>
                    <Heading title="Company account" />
                    <ErrorNotice message="Open the secure invoice link sent to the registered company email." />
                </>
            ) : (
                <>
                    {error && <ErrorNotice message={error} />}
                    {view === 'history' && history ? (
                        <>
                            <Heading title="Company account" subtitle={history.companyName} />
                            <Card title={displayLabel(history.billingCycle) + ' billing'}>
                                <p>Credit terms · {history.creditDays} days</p>
                                <Badge variant="success">Active</Badge>
                            </Card>
                            <div className="customer-tabs">
                                <Button
                                    variant={tab === 'orders' ? 'primary' : 'secondary'}
                                    onClick={() => setTab('orders')}
                                >
                                    Orders
                                </Button>
                                <Button
                                    variant={tab === 'invoices' ? 'primary' : 'secondary'}
                                    onClick={() => setTab('invoices')}
                                >
                                    Invoices
                                </Button>
                            </div>
                            <label>
                                Month
                                <input
                                    className="form-control"
                                    type="month"
                                    value={month}
                                    onChange={(e) => setMonth(e.target.value)}
                                />
                            </label>
                            {tab === 'orders'
                                ? history.orders
                                      .filter((row) => !month || row.submitted_at.startsWith(month))
                                      .map((row) => (
                                          <article className="customer-item" key={row.order_ref}>
                                              <div>
                                                  <strong>{row.order_ref}</strong>
                                                  <small>{formatDateTime(row.submitted_at)}</small>
                                              </div>
                                              <OrderStatusBadge status={row.status} />
                                          </article>
                                      ))
                                : history.invoices
                                      .filter(
                                          (row) =>
                                              !month || (row.period_start ?? row.issued_at).startsWith(month),
                                      )
                                      .map((row) => (
                                          <article className="customer-item" key={row.invoice_no}>
                                              <div>
                                                  <strong>{row.invoice_no}</strong>
                                                  <small>{period(row.period_start, row.period_end)}</small>
                                                  <small>Outstanding {formatLkr(row.outstandingLkr)}</small>
                                                  <small>Due {formatDateTime(row.due_at)}</small>
                                                  <Button
                                                      variant="secondary"
                                                      disabled={busy}
                                                      onClick={() => void openInvoice(row.invoice_no)}
                                                  >
                                                      View invoice
                                                  </Button>
                                              </div>
                                              <Badge>{displayLabel(row.status)}</Badge>
                                          </article>
                                      ))}
                            {!(
                                tab === 'orders'
                                    ? history.orders.filter(
                                          (row) => !month || row.submitted_at.startsWith(month),
                                      )
                                    : history.invoices.filter(
                                          (row) =>
                                              !month || (row.period_start ?? row.issued_at).startsWith(month),
                                      )
                            ).length && <p>No matching records.</p>}
                        </>
                    ) : invoice ? (
                        <>
                            <Heading
                                title={'Invoice ' + invoice.invoiceNo}
                                subtitle={
                                    invoice.companyName +
                                    ' · ' +
                                    period(invoice.periodStart, invoice.periodEnd)
                                }
                            />
                            <Card title="Amount outstanding">
                                <MoneyRow
                                    label={displayLabel(invoice.status)}
                                    value={invoice.outstandingLkr}
                                    strong
                                />
                                <p>Due {formatDateTime(invoice.dueAt)}</p>
                            </Card>
                            <h2>Invoice items</h2>
                            {invoice.items.map((line, index) => (
                                <article className="customer-item" key={index}>
                                    <div>
                                        <strong>
                                            {line.description} × {line.quantity}
                                        </strong>
                                        <small>{formatLkr(line.unit_price_lkr)} per unit</small>
                                    </div>
                                    <strong>{formatLkr(line.amount_lkr)}</strong>
                                </article>
                            ))}
                            <Card title="Bill summary">
                                <MoneyRow label="Subtotal" value={invoice.subtotalLkr} />
                                <MoneyRow label="Tax" value={invoice.taxLkr} />
                                <MoneyRow label="Original total" value={invoice.originalTotalLkr} />
                                {invoice.adjustments.map((row, index) => (
                                    <MoneyRow
                                        key={index}
                                        label={displayLabel(row.adjustment_type)}
                                        value={row.signed_amount_lkr}
                                    />
                                ))}
                                <MoneyRow label="Payable" value={invoice.payableLkr} />
                                <MoneyRow label="Amount received" value={invoice.paidLkr} />
                                <MoneyRow label="Outstanding" value={invoice.outstandingLkr} strong />
                            </Card>
                            <div className="customer-actions">
                                <Button onClick={() => window.print()}>Save / print invoice</Button>
                                <Button
                                    variant="secondary"
                                    disabled={busy}
                                    onClick={() => void openHistory()}
                                >
                                    Company history
                                </Button>
                            </div>
                        </>
                    ) : !error ? (
                        <p role="status">Loading invoice…</p>
                    ) : null}
                </>
            )}
        </CustomerShell>
    )
}
