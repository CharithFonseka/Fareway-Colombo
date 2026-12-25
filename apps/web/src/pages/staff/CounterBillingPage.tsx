import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Badge } from '../../components/Badge'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { ConfirmDialog, AdminDialog } from '../../components/AdminDialog'
import { QueryView, Tabs } from './ConfigurationShared'
import { formatLkr, formatDateTime, displayLabel, useOperationsQuery, customerLabel } from './operations-data'
import type { CounterOrder } from './counter-data'

interface BillPreview {
    lines: {
        orderItemId: string
        itemName: string
        serviceName: string
        verifiedQuantity: number
        unitPriceLkr: string
        amountLkr: string
    }[]
    tier: { name: string; surchargePercent: string; turnaroundHours: number }
    subtotalLkr: string
    surchargeLkr: string
    taxPercent: string
    taxLkr: string
    taxRateId: string
    totalLkr: string
    discountLkr: string
    payableLkr: string
    thresholdLkr: string
    required: boolean
    approved: { approvedByStaffId: string; approvedAt: string } | null
    requestedAt: string | null
    company: {
        registered_email: string
        billing_cycle: string
        credit_days: number
        is_active: boolean
    } | null
}
type Discount =
    | { type: 'MANUAL_DISCOUNT'; amountLkr: string; reason: string; expectedPayableLkr: string }
    | { type: 'COUPON'; couponCode: string; reason: string; expectedPayableLkr: string }
type Method = 'CASH' | 'CARD' | 'BANK_TRANSFER'
type Payment = { method: Method; amount: string; reference: string }
const methods = [
    { value: 'CASH', label: 'Cash' },
    { value: 'CARD', label: 'Card' },
    { value: 'BANK_TRANSFER', label: 'Bank transfer' },
]
const money = /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/
const cents = (value: string) => (money.test(value) ? Math.round(Number(value) * 100) : NaN)
const amount = (value: number) => (value / 100).toFixed(2)

export function CounterBillingPage({
    order,
    onCompleted,
    onRefresh,
}: {
    order: CounterOrder
    onCompleted: (message: string) => void
    onRefresh: () => void
}) {
    const preview = useOperationsQuery<BillPreview>('/staff/billing/orders/' + order.id + '/bill-preview')
    return (
        <QueryView query={preview}>
            {(data) => (
                <BillingWorkspace
                    key={order.id + data.taxRateId + data.totalLkr + String(data.approved?.approvedAt)}
                    order={order}
                    initial={data}
                    onCompleted={onCompleted}
                    onRefresh={() => {
                        preview.reload()
                        onRefresh()
                    }}
                />
            )}
        </QueryView>
    )
}

function BillingWorkspace({
    order,
    initial,
    onCompleted,
    onRefresh,
}: {
    order: CounterOrder
    initial: BillPreview
    onCompleted: (message: string) => void
    onRefresh: () => void
}) {
    const { request, state } = useAuth(),
        type = order.customer?.customer_type,
        walk = type === 'WALK_IN',
        corporate = type === 'CORPORATE'
    const discountAllowed = state.status === 'signed-in' && state.user.permissions.includes('APPLY_DISCOUNTS')
    const [bill, setBill] = useState(initial),
        [discount, setDiscount] = useState<Discount>(),
        [coupon, setCoupon] = useState(''),
        [manual, setManual] = useState(''),
        [reason, setReason] = useState('')
    const [counts, setCounts] = useState<Record<string, number>>({}),
        [paymentMode, setPaymentMode] = useState('CASH'),
        [cashReceived, setCashReceived] = useState(''),
        [singleReference, setSingleReference] = useState(''),
        [rows, setRows] = useState<Payment[]>([
            { method: 'CASH', amount: '', reference: '' },
            { method: 'CARD', amount: '', reference: '' },
        ])
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [confirm, setConfirm] = useState(false),
        [requestDialog, setRequestDialog] = useState(false),
        [requestReason, setRequestReason] = useState(''),
        [uncertain, setUncertain] = useState(false)
    const payable = cents(bill.payableLkr),
        verified = order.order_item.reduce((sum, item) => sum + (item.verified_qty ?? 0), 0),
        returned = Object.values(counts).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0)
    const countsMatch =
        order.order_item.length > 0 &&
        order.order_item.every((item) => item.verified_qty !== null && counts[item.id] === item.verified_qty)
    const approvalHeld = bill.required && !bill.approved
    const payments: Payment[] =
        payable === 0
            ? []
            : paymentMode === 'SPLIT'
              ? rows
              : [{ method: paymentMode as Method, amount: bill.payableLkr, reference: singleReference }]
    const allocated = payments.reduce((total, payment) => total + cents(payment.amount), 0)
    const cashValid = paymentMode !== 'CASH' || payable === 0 || cents(cashReceived) >= payable
    const paymentValid =
        !walk ||
        (cashValid &&
            allocated === payable &&
            payments.every(
                (p) =>
                    cents(p.amount) > 0 &&
                    (p.method === 'CASH' ||
                        (p.method === 'CARD' && /^\d{4}$/.test(p.reference)) ||
                        (p.method === 'BANK_TRANSFER' && p.reference.trim().length > 0)),
            ))
    const canSubmit =
        countsMatch &&
        paymentValid &&
        !busy &&
        !uncertain &&
        (!approvalHeld || corporate) &&
        (!corporate || bill.company?.is_active === true)
    const change =
        walk && paymentMode === 'CASH' && cashValid && payable > 0 ? cents(cashReceived) - payable : 0
    function resetPayments() {
        setCashReceived('')
        setSingleReference('')
        setRows([
            { method: 'CASH', amount: '', reference: '' },
            { method: 'CARD', amount: '', reference: '' },
        ])
    }
    async function applyDiscount() {
        if (!discountAllowed || busy) return
        setError('')
        const candidate: Discount | undefined =
            coupon.trim() && !manual.trim()
                ? {
                      type: 'COUPON',
                      couponCode: coupon.trim(),
                      reason: reason.trim(),
                      expectedPayableLkr: bill.totalLkr,
                  }
                : manual.trim() && !coupon.trim() && cents(manual) > 0
                  ? {
                        type: 'MANUAL_DISCOUNT',
                        amountLkr: manual,
                        reason: reason.trim(),
                        expectedPayableLkr: bill.totalLkr,
                    }
                  : undefined
        if (!candidate || !reason.trim()) {
            setError('Choose one discount and enter its reason.')
            return
        }
        setBusy(true)
        try {
            const next = await request<BillPreview>('/staff/billing/orders/' + order.id + '/bill-preview', {
                method: 'POST',
                body: JSON.stringify({ discount: candidate }),
            })
            setBill(next)
            setDiscount(candidate)
            resetPayments()
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Discount could not be validated.')
        } finally {
            setBusy(false)
        }
    }
    function clearDiscount() {
        setDiscount(undefined)
        setBill((current) => ({ ...current, discountLkr: '0.00', payableLkr: current.totalLkr }))
        setCoupon('')
        setManual('')
        setReason('')
        setError('')
        resetPayments()
    }
    async function refreshApproval() {
        if (busy) return
        setBusy(true)
        setError('')
        try {
            const next = await request<BillPreview>('/staff/billing/orders/' + order.id + '/bill-preview', {
                method: 'POST',
                body: JSON.stringify({ discount }),
            })
            if (
                next.totalLkr !== bill.totalLkr ||
                next.taxRateId !== bill.taxRateId ||
                next.payableLkr !== bill.payableLkr
            ) {
                onRefresh()
                return
            }
            setBill(next)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to refresh approval.')
            setUncertain(true)
        } finally {
            setBusy(false)
        }
    }
    async function askApproval() {
        if (!requestReason.trim() || busy) return
        setBusy(true)
        setError('')
        try {
            await request('/staff/billing/orders/' + order.id + '/request-approval', {
                method: 'POST',
                body: JSON.stringify({ reason: requestReason.trim() }),
            })
            setRequestDialog(false)
            const next = await request<BillPreview>('/staff/billing/orders/' + order.id + '/bill-preview', {
                method: 'POST',
                body: JSON.stringify({ discount }),
            })
            setBill(next)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Approval request failed.')
        } finally {
            setBusy(false)
        }
    }
    async function complete() {
        if (!canSubmit) return
        setBusy(true)
        setError('')
        try {
            const path = walk
                ? '/staff/walk-in/orders/'
                : corporate
                  ? '/staff/corporate/orders/'
                  : '/staff/guest/orders/'
            await request(path + order.id + (type === 'GUEST' ? '/deliver' : '/collect'), {
                method: 'POST',
                body: JSON.stringify({
                    items: order.order_item.map((item) => ({
                        orderItemId: item.id,
                        handoffQuantity: counts[item.id],
                    })),
                    ...(!corporate
                        ? { expectedTotalLkr: bill.totalLkr, expectedTaxRateId: bill.taxRateId }
                        : {}),
                    ...(walk
                        ? {
                              expectedPayableLkr: bill.payableLkr,
                              ...(payments.length
                                  ? {
                                        payments: payments.map((p) => ({
                                            method: p.method,
                                            amountLkr: p.amount,
                                            ...(p.method === 'CARD'
                                                ? { cardLast4: p.reference }
                                                : p.method === 'BANK_TRANSFER'
                                                  ? { bankReference: p.reference.trim() }
                                                  : {}),
                                        })),
                                    }
                                  : {}),
                              ...(discount ? { discount } : {}),
                          }
                        : {}),
                }),
            })
            setConfirm(false)
            onCompleted(
                walk
                    ? 'Payment recorded.' +
                          (change ? ' Change ' + formatLkr(amount(change)) + ' returned.' : '')
                    : corporate
                      ? ''
                      : 'Guest delivery confirmed. Folio charge pending.',
            )
        } catch (err) {
            setConfirm(false)
            setError(
                (err instanceof Error ? err.message : 'Unable to confirm billing.') +
                    ' Refresh the order and verify its current state before retrying.',
            )
            setUncertain(true)
        } finally {
            setBusy(false)
        }
    }
    const submitLabel = walk
        ? 'Record payment & collect'
        : corporate
          ? 'Confirm corporate collection'
          : 'Confirm delivery'
    return (
        <>
            <header className="operation-heading">
                <div>
                    <h1>{walk ? 'Bill and collect' : corporate ? 'Corporate handover' : 'Guest delivery'}</h1>
                    <p>
                        {order.order_ref} · {customerLabel(order)} · {verified} verified items
                    </p>
                </div>
                <div className="action-group">
                    <Button variant="secondary" onClick={() => window.print()}>
                        Print preview
                    </Button>
                    <Button disabled={!canSubmit} onClick={() => setConfirm(true)}>
                        {submitLabel}
                    </Button>
                </div>
            </header>
            {error && !requestDialog && (
                <p className="error-message" role="alert">
                    {error}
                </p>
            )}
            {uncertain && (
                <Button variant="secondary" onClick={onRefresh}>
                    Refresh and review current order
                </Button>
            )}
            {order.handling_note && <Card title="Special handling"><p className="order-handling-note">{order.handling_note}</p></Card>}
            <div className="admin-split">
                <div className="admin-side">
                    <div className="billing-preview-print">
                        <Card title="Verified bill">
                            <DataTable caption="Verified bill and final counts">
                                <thead>
                                    <tr>
                                        <th>Item</th>
                                        <th>Service</th>
                                        <th>Verified</th>
                                        <th>Returned</th>
                                        <th>Rate</th>
                                        <th>Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {bill.lines.map((line) => (
                                        <tr key={line.orderItemId}>
                                            <td>
                                                <strong>{line.itemName}</strong>
                                                {order.order_item.find((item) => item.id === line.orderItemId)
                                                    ?.is_free && <Badge>Free return</Badge>}
                                            </td>
                                            <td>{line.serviceName}</td>
                                            <td>{line.verifiedQuantity}</td>
                                            <td>
                                                <input
                                                    aria-label={
                                                        'Return ' + line.itemName + ' ' + line.serviceName
                                                    }
                                                    className="form-control counter-quantity"
                                                    type="number"
                                                    min="0"
                                                    step="1"
                                                    value={
                                                        Number.isFinite(counts[line.orderItemId])
                                                            ? counts[line.orderItemId]
                                                            : ''
                                                    }
                                                    disabled={busy || uncertain}
                                                    onChange={(event) =>
                                                        setCounts((old) => ({
                                                            ...old,
                                                            [line.orderItemId]: event.target.valueAsNumber,
                                                        }))
                                                    }
                                                />
                                            </td>
                                            <td>{formatLkr(line.unitPriceLkr)}</td>
                                            <td>{formatLkr(line.amountLkr)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </DataTable>
                        </Card>
                    </div>
                    {walk && (
                        <>
                            <Card title="Discount">
                                <p>
                                    {discountAllowed
                                        ? 'Coupon or manual discount requires a reason.'
                                        : 'APPLY_DISCOUNTS permission is required.'}
                                </p>
                                <div className="report-form-grid">
                                    <label className="report-field">
                                        Coupon code
                                        <input
                                            className="form-control"
                                            value={coupon}
                                            maxLength={40}
                                            disabled={!discountAllowed || busy || !!discount}
                                            onChange={(e) => setCoupon(e.target.value)}
                                        />
                                    </label>
                                    <label className="report-field">
                                        Manual discount (LKR)
                                        <input
                                            className="form-control"
                                            type="number"
                                            min="0.01"
                                            step="0.01"
                                            value={manual}
                                            disabled={!discountAllowed || busy || !!discount}
                                            onChange={(e) => setManual(e.target.value)}
                                        />
                                    </label>
                                    <label className="report-field">
                                        Reason for discount
                                        <input
                                            className="form-control"
                                            value={reason}
                                            maxLength={300}
                                            disabled={!discountAllowed || busy || !!discount}
                                            onChange={(e) => setReason(e.target.value)}
                                        />
                                    </label>
                                    <Button
                                        disabled={!discountAllowed || busy || uncertain}
                                        onClick={() => (discount ? clearDiscount() : void applyDiscount())}
                                    >
                                        {discount ? 'Remove discount' : 'Apply discount'}
                                    </Button>
                                </div>
                                {discount && (
                                    <p className="inline-notice success">
                                        Discount verified: {formatLkr(bill.discountLkr)}. The coupon or
                                        adjustment is recorded at final collection.
                                    </p>
                                )}
                            </Card>
                            <Card title="Payment method">
                                {payable === 0 ? (
                                    <p className="inline-notice success">
                                        Zero payable. No payment is required.
                                    </p>
                                ) : (
                                    <>
                                        <Tabs
                                            current={paymentMode}
                                            values={[...methods, { value: 'SPLIT', label: 'Split payment' }]}
                                            onChange={(value) => {
                                                if (!busy) {
                                                    setPaymentMode(value)
                                                    resetPayments()
                                                }
                                            }}
                                        />
                                        {paymentMode === 'CASH' ? (
                                            <div className="report-form-grid">
                                                <label className="report-field">
                                                    Cash received (LKR)
                                                    <input
                                                        className="form-control"
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={cashReceived}
                                                        onChange={(e) => setCashReceived(e.target.value)}
                                                        disabled={busy}
                                                    />
                                                </label>
                                                <p>
                                                    {cashValid
                                                        ? 'Change ' + formatLkr(amount(change))
                                                        : 'Enter sufficient cash received.'}
                                                </p>
                                            </div>
                                        ) : paymentMode === 'SPLIT' ? (
                                            <>
                                                <h3>Allocate payment</h3>
                                                {rows.map((row, index) => (
                                                    <div
                                                        className="report-form-grid counter-issue"
                                                        key={index}
                                                    >
                                                        <label className="report-field">
                                                            Payment method {index + 1}
                                                            <select
                                                                className="form-control"
                                                                aria-label={'Payment method ' + (index + 1)}
                                                                value={row.method}
                                                                disabled={busy}
                                                                onChange={(e) =>
                                                                    setRows((old) =>
                                                                        old.map((r, i) =>
                                                                            i === index
                                                                                ? {
                                                                                      ...r,
                                                                                      method: e.target
                                                                                          .value as Method,
                                                                                      reference: '',
                                                                                  }
                                                                                : r,
                                                                        ),
                                                                    )
                                                                }
                                                            >
                                                                {methods.map((method) => (
                                                                    <option
                                                                        key={method.value}
                                                                        value={method.value}
                                                                    >
                                                                        {method.label}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </label>
                                                        <label className="report-field">
                                                            Amount (LKR) {index + 1}
                                                            <input
                                                                className="form-control"
                                                                aria-label={'Amount (LKR) ' + (index + 1)}
                                                                type="number"
                                                                min="0.01"
                                                                step="0.01"
                                                                value={row.amount}
                                                                disabled={busy}
                                                                onChange={(e) =>
                                                                    setRows((old) =>
                                                                        old.map((r, i) =>
                                                                            i === index
                                                                                ? {
                                                                                      ...r,
                                                                                      amount: e.target.value,
                                                                                  }
                                                                                : r,
                                                                        ),
                                                                    )
                                                                }
                                                            />
                                                        </label>
                                                        {row.method !== 'CASH' && (
                                                            <ReferenceInput
                                                                method={row.method}
                                                                value={row.reference}
                                                                disabled={busy}
                                                                onChange={(value) =>
                                                                    setRows((old) =>
                                                                        old.map((r, i) =>
                                                                            i === index
                                                                                ? { ...r, reference: value }
                                                                                : r,
                                                                        ),
                                                                    )
                                                                }
                                                                index={index + 1}
                                                            />
                                                        )}
                                                        <Button
                                                            variant="secondary"
                                                            disabled={busy || rows.length <= 2}
                                                            onClick={() =>
                                                                setRows((old) =>
                                                                    old.filter((_, i) => i !== index),
                                                                )
                                                            }
                                                        >
                                                            Remove payment
                                                        </Button>
                                                    </div>
                                                ))}
                                                <Button
                                                    variant="secondary"
                                                    disabled={busy || rows.length >= 20}
                                                    onClick={() =>
                                                        setRows((old) => [
                                                            ...old,
                                                            {
                                                                method: 'BANK_TRANSFER',
                                                                amount: '',
                                                                reference: '',
                                                            },
                                                        ])
                                                    }
                                                >
                                                    Add payment method
                                                </Button>
                                                <p>
                                                    Allocated{' '}
                                                    {Number.isFinite(allocated)
                                                        ? formatLkr(amount(allocated))
                                                        : '—'}{' '}
                                                    · Remaining{' '}
                                                    {Number.isFinite(allocated)
                                                        ? formatLkr(amount(payable - allocated))
                                                        : '—'}
                                                </p>
                                            </>
                                        ) : (
                                            <ReferenceInput
                                                method={paymentMode as Method}
                                                value={singleReference}
                                                disabled={busy}
                                                onChange={setSingleReference}
                                            />
                                        )}
                                    </>
                                )}
                            </Card>
                        </>
                    )}
                    {corporate && (
                        <Card title="Company account">
                            <dl className="record-details">
                                <div>
                                    <dt>Registered account</dt>
                                    <dd>{bill.company?.registered_email ?? 'Unavailable'}</dd>
                                </div>
                                <div>
                                    <dt>Billing cycle</dt>
                                    <dd>{displayLabel(bill.company?.billing_cycle ?? '')}</dd>
                                </div>
                                <div>
                                    <dt>Credit terms</dt>
                                    <dd>{bill.company?.credit_days ?? '—'} days</dd>
                                </div>
                            </dl>
                            <p>
                                Collected orders accumulate into the corporate billing period. Final tax is
                                calculated at invoice generation.
                            </p>
                        </Card>
                    )}
                    {type === 'GUEST' && (
                        <Card title="Guest folio">
                            <dl className="record-details">
                                <div>
                                    <dt>Room</dt>
                                    <dd>
                                        {order.guest_stay_laundry_order_guest_stay_idToguest_stay?.room
                                            .room_no ?? '—'}
                                    </dd>
                                </div>
                                <div>
                                    <dt>Posting method</dt>
                                    <dd>Manual hotel folio</dd>
                                </div>
                            </dl>
                            <p>
                                The verified delivery will issue the invoice and queue a manual hotel folio
                                charge. No counter payment is required.
                            </p>
                        </Card>
                    )}
                </div>
                <div className="admin-side">
                    <div className="billing-preview-print">
                        <Card title="Bill summary">
                            <p>Preview · {order.order_ref}</p>
                            <dl className="record-details">
                                <div>
                                    <dt>Subtotal</dt>
                                    <dd>{formatLkr(bill.subtotalLkr)}</dd>
                                </div>
                                <div>
                                    <dt>
                                        {bill.tier.name} surcharge ({bill.tier.surchargePercent}%)
                                    </dt>
                                    <dd>{formatLkr(bill.surchargeLkr)}</dd>
                                </div>
                                <div>
                                    <dt>Tax {bill.taxPercent}%</dt>
                                    <dd>{formatLkr(bill.taxLkr)}</dd>
                                </div>
                                <div>
                                    <dt>Gross</dt>
                                    <dd>{formatLkr(bill.totalLkr)}</dd>
                                </div>
                                {walk && (
                                    <div>
                                        <dt>Discount</dt>
                                        <dd>{formatLkr(bill.discountLkr)}</dd>
                                    </div>
                                )}
                                <div>
                                    <dt>{corporate ? 'Estimated period charge' : 'Payable'}</dt>
                                    <dd>
                                        <strong className="billing-total">
                                            {formatLkr(bill.payableLkr)}
                                        </strong>
                                    </dd>
                                </div>
                            </dl>
                            <Button
                                className="full-width"
                                disabled={!canSubmit}
                                onClick={() => setConfirm(true)}
                            >
                                {submitLabel}
                            </Button>
                        </Card>
                    </div>
                    <Card title="Final handoff">
                        <dl className="record-details">
                            <div>
                                <dt>Verified / returned</dt>
                                <dd>
                                    {verified} / {returned}
                                </dd>
                            </div>
                            <div>
                                <dt>Approval threshold</dt>
                                <dd>{formatLkr(bill.thresholdLkr)}</dd>
                            </div>
                            <div>
                                <dt>Approval</dt>
                                <dd>
                                    <Badge variant={approvalHeld ? 'warning' : 'success'}>
                                        {approvalHeld
                                            ? 'Required'
                                            : bill.approved
                                              ? 'Approved'
                                              : 'Not required'}
                                    </Badge>
                                </dd>
                            </div>
                            {walk && (
                                <div>
                                    <dt>Balance</dt>
                                    <dd>
                                        {Number.isFinite(allocated)
                                            ? formatLkr(amount(payable - allocated))
                                            : '—'}
                                    </dd>
                                </div>
                            )}
                        </dl>
                        {!countsMatch && (
                            <p className="inline-notice">
                                Confirm each actual return count. Mismatches must be resolved before handoff.
                            </p>
                        )}
                        {approvalHeld && (
                            <>
                                <p>
                                    {corporate
                                        ? 'Approval is required before final period invoicing.'
                                        : 'Final billing is on hold.'}
                                </p>
                                {bill.requestedAt && (
                                    <p role="status">
                                        Approval requested · {formatDateTime(bill.requestedAt)}
                                    </p>
                                )}
                                <Button
                                    className="full-width"
                                    disabled={busy || !!bill.requestedAt}
                                    onClick={() => {
                                        setError('')
                                        setRequestDialog(true)
                                    }}
                                >
                                    Request Admin approval
                                </Button>
                                <Button
                                    variant="secondary"
                                    className="full-width"
                                    disabled={busy}
                                    onClick={() => void refreshApproval()}
                                >
                                    Refresh approval
                                </Button>
                            </>
                        )}
                    </Card>
                </div>
            </div>
            {confirm && (
                <ConfirmDialog
                    title={submitLabel}
                    description={
                        walk
                            ? 'Record ' +
                              formatLkr(bill.payableLkr) +
                              ' and complete collection?' +
                              (change ? ' Return ' + formatLkr(amount(change)) + ' change.' : '')
                            : corporate
                              ? 'Confirm physical handover for the corporate account.'
                              : 'Confirm delivery and issue the guest folio charge of ' +
                                formatLkr(bill.totalLkr) +
                                '?'
                    }
                    label={submitLabel}
                    busy={busy}
                    onConfirm={() => void complete()}
                    onCancel={() => setConfirm(false)}
                />
            )}
            {requestDialog && (
                <AdminDialog
                    title="Request Admin approval"
                    busy={busy}
                    onClose={() => setRequestDialog(false)}
                >
                    <dl className="record-details">
                        <div>
                            <dt>Current charge</dt>
                            <dd>{formatLkr(bill.totalLkr)}</dd>
                        </div>
                        <div>
                            <dt>Threshold</dt>
                            <dd>{formatLkr(bill.thresholdLkr)}</dd>
                        </div>
                    </dl>
                    <label className="report-field">
                        Reason for request
                        <input
                            className="form-control"
                            maxLength={300}
                            value={requestReason}
                            onChange={(e) => setRequestReason(e.target.value)}
                            disabled={busy}
                        />
                    </label>
                    {error && (
                        <p role="alert" className="error-message">
                            {error}
                        </p>
                    )}
                    <div className="dialog-actions">
                        <Button variant="secondary" disabled={busy} onClick={() => setRequestDialog(false)}>
                            Cancel
                        </Button>
                        <Button disabled={busy || !requestReason.trim()} onClick={() => void askApproval()}>
                            Request approval
                        </Button>
                    </div>
                </AdminDialog>
            )}
        </>
    )
}

function ReferenceInput({
    method,
    value,
    onChange,
    disabled,
    index,
}: {
    method: Method
    value: string
    onChange: (value: string) => void
    disabled: boolean
    index?: number
}) {
    const label = method === 'CARD' ? 'Card last four digits' : 'Bank transfer reference'
    return (
        <label className="report-field">
            {label}
            <input
                className="form-control"
                aria-label={label + (index ? ' ' + index : '')}
                inputMode={method === 'CARD' ? 'numeric' : 'text'}
                maxLength={method === 'CARD' ? 4 : 100}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                disabled={disabled}
            />
        </label>
    )
}

interface Receipt {
    id: string
    invoice_no: string
    invoice_type: string
    status: string
    issued_at: string
    customer: { name: string }
    subtotal_lkr: string
    tax_lkr: string
    tax_percent: string
    total_lkr: string
    payableLkr: string
    paidLkr: string
    outstandingLkr: string
    invoice_line: { description: string; quantity: number; unit_price_lkr: string; amount_lkr: string }[]
    invoice_adjustment: { adjustment_type: string; signed_amount_lkr: string; reason: string }[]
    payment: { method: string; amount_lkr: string; status: string; maskedReference: string | null }[]
    folio_posting_folio_posting_invoice_idToinvoice: { status: string } | null
}
function collectedLabel(order: CounterOrder) {
    const count = order.order_item.reduce((total, item) => total + (item.handoff_qty ?? 0), 0)
    return count + (count === 1 ? ' item collected.' : ' items collected.')
}
export function CounterReceipt({ order }: { order: CounterOrder }) {
    const query = useOperationsQuery<Receipt[]>('/staff/workspace/invoices?orderId=' + order.id)
    return (
        <QueryView query={query}>
            {(rows) =>
                rows.length ? (
                    <div className="financial-print receipt-panel">
                        <Card
                            title={
                                order.customer?.customer_type === 'GUEST'
                                    ? 'Guest delivery confirmed'
                                    : order.customer?.customer_type === 'CORPORATE'
                                      ? 'Corporate handover complete'
                                      : 'Payment recorded'
                            }
                        >
                            <p className="text-muted">Fairway Laundry · Fairway Colombo</p>
                            {rows.map((invoice) => (
                                <div key={invoice.id}>
                                    <Badge variant={invoice.status === 'PAID' ? 'success' : 'info'}>
                                        {displayLabel(invoice.status)}
                                    </Badge>
                                    <h3>
                                        {invoice.invoice_no} · {order.order_ref}
                                    </h3>
                                    <p>
                                        {invoice.customer.name} · {formatDateTime(invoice.issued_at)}
                                    </p>
                                    <DataTable caption="Receipt lines">
                                        <thead>
                                            <tr>
                                                <th>Item</th>
                                                <th>Qty</th>
                                                <th>Rate</th>
                                                <th>Amount</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {invoice.invoice_line.map((line, index) => (
                                                <tr key={index}>
                                                    <td>{line.description}</td>
                                                    <td>{line.quantity}</td>
                                                    <td>{formatLkr(line.unit_price_lkr)}</td>
                                                    <td>{formatLkr(line.amount_lkr)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </DataTable>
                                    <dl className="record-details">
                                        <div>
                                            <dt>Subtotal</dt>
                                            <dd>{formatLkr(invoice.subtotal_lkr)}</dd>
                                        </div>
                                        <div>
                                            <dt>Tax {invoice.tax_percent}%</dt>
                                            <dd>{formatLkr(invoice.tax_lkr)}</dd>
                                        </div>
                                        {invoice.invoice_adjustment.map((row, index) => (
                                            <div key={index}>
                                                <dt>
                                                    {displayLabel(row.adjustment_type)} · {row.reason}
                                                </dt>
                                                <dd>{formatLkr(row.signed_amount_lkr)}</dd>
                                            </div>
                                        ))}
                                        <div>
                                            <dt>Payable</dt>
                                            <dd>{formatLkr(invoice.payableLkr)}</dd>
                                        </div>
                                        {invoice.payment.map((payment, index) => (
                                            <div key={index}>
                                                <dt>
                                                    {displayLabel(payment.method)}{' '}
                                                    {payment.maskedReference ?? ''}
                                                </dt>
                                                <dd>
                                                    {formatLkr(payment.amount_lkr)} ·{' '}
                                                    {displayLabel(payment.status)}
                                                </dd>
                                            </div>
                                        ))}
                                        <div>
                                            <dt>Paid</dt>
                                            <dd>{formatLkr(invoice.paidLkr)}</dd>
                                        </div>
                                        <div>
                                            <dt>
                                                {invoice.invoice_type === 'GUEST'
                                                    ? 'Folio posting'
                                                    : 'Balance'}
                                            </dt>
                                            <dd>
                                                {invoice.invoice_type === 'GUEST'
                                                    ? displayLabel(
                                                          invoice
                                                              .folio_posting_folio_posting_invoice_idToinvoice
                                                              ?.status ?? 'PENDING',
                                                      )
                                                    : formatLkr(invoice.outstandingLkr)}
                                            </dd>
                                        </div>
                                    </dl>
                                </div>
                            ))}
                            <Link to="/staff/handoff" className="button button--primary full-width">
                                Return to ready queue
                            </Link>
                            <Button variant="secondary" className="full-width" onClick={() => window.print()}>
                                Print receipt
                            </Button>
                        </Card>
                    </div>
                ) : order.customer?.customer_type === 'CORPORATE' ? (
                    <section className="corporate-handover" role="status">
                        <Badge variant="success">Collected</Badge>
                        <h1>Corporate handover complete</h1>
                        <p className="text-muted">{order.order_ref} · {customerLabel(order)}</p>
                        <p>{collectedLabel(order)}</p>
                        <p>Added to the company’s billing cycle.</p>
                        <Link className="button button--primary full-width" to="/staff/handoff">
                            Return to ready queue
                        </Link>
                    </section>
                ) : (
                    <Card title="Invoice status">
                        <p>No invoice is available for this order.</p>
                        <Link className="button button--primary" to="/staff/handoff">
                            Return to ready queue
                        </Link>
                    </Card>
                )
            }
        </QueryView>
    )
}
