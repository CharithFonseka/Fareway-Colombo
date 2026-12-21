import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Filter, QueryView, SaveDialog, matches } from './ConfigurationShared'
import type { Company } from './configuration-data'
import { formatDate, formatLkr, useOperationsQuery } from './operations-data'

interface CyclePreview {
    corporateAccountId: string
    periodStart: string
    periodEnd: string
    orderCount: number
    orders: { id: string; orderRef: string }[]
    subtotalLkr: string
    taxLkr: string
    totalLkr: string
    taxRateId: string
    dueAt: string
}

function previousPeriod(cycle: Company['billing_cycle']) {
    const now = new Date(Date.now() + 19_800_000)
    if (cycle === 'MONTHLY')
        return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10)
    return new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)
}

export function CorporateBillingPage() {
    const query = useOperationsQuery<Company[]>('/corporate/accounts')
    const [search, setSearch] = useState('')
    const [cycle, setCycle] = useState('')
    const [selected, setSelected] = useState('')
    const [notice, setNotice] = useState('')
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Corporate billing</h1>
                    <p>Completed billing periods</p>
                </div>
            </header>
            <div className="admin-filters">
                <input
                    aria-label="Search company"
                    placeholder="Search company"
                    className="form-control search-input"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                />
                <Filter
                    label="Billing cycle"
                    value={cycle}
                    onChange={setCycle}
                    options={[
                        { value: '', label: 'All cycles' },
                        { value: 'DAILY', label: 'Daily' },
                        { value: 'MONTHLY', label: 'Monthly' },
                    ]}
                />
                <Button variant="secondary" onClick={query.reload}>
                    Refresh
                </Button>
            </div>
            {notice && (
                <p role="status" className="inline-notice success">
                    {notice}
                </p>
            )}
            <QueryView query={query}>
                {(data) => {
                    const companies = data.filter(
                        (company) =>
                            company.is_active &&
                            matches(company.customer.name + ' ' + company.registered_email, search) &&
                            (!cycle || company.billing_cycle === cycle),
                    )
                    const company = companies.find((row) => row.id === selected) ?? companies[0]
                    return (
                        <div className="admin-split corporate-billing-grid">
                            <Card title="Billing cycles">
                                <DataTable caption="Corporate billing cycles">
                                    <thead>
                                        <tr>
                                            <th>Company</th>
                                            <th>Cycle</th>
                                            <th>Credit days</th>
                                            <th>Outstanding</th>
                                            <th>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {companies.map((row) => (
                                            <tr key={row.id}>
                                                <td>
                                                    <strong>{row.customer.name}</strong>
                                                </td>
                                                <td>{row.billing_cycle === 'DAILY' ? 'Daily' : 'Monthly'}</td>
                                                <td>{row.credit_days}</td>
                                                <td>{formatLkr(row.outstandingLkr)}</td>
                                                <td>
                                                    <button
                                                        className="plain-action table-action"
                                                        aria-pressed={row.id === company?.id}
                                                        onClick={() => setSelected(row.id)}
                                                    >
                                                        Select
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                        {!companies.length && (
                                            <tr>
                                                <td colSpan={5}>No active companies match the filters.</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </DataTable>
                                <footer className="table-footer">Showing {companies.length} companies</footer>
                            </Card>
                            {company ? (
                                <BillingPeriod
                                    key={company.id}
                                    company={company}
                                    onIssued={(message) => {
                                        setNotice(message)
                                        query.reload()
                                    }}
                                />
                            ) : (
                                <Card title="Bill summary">
                                    <p>
                                        Provision a corporate account and its contract prices to begin
                                        billing.
                                    </p>
                                    <Link
                                        className="button button--secondary full-width"
                                        to="/staff/corporate"
                                    >
                                        Corporate accounts
                                    </Link>
                                </Card>
                            )}
                        </div>
                    )
                }}
            </QueryView>
        </section>
    )
}

function BillingPeriod({ company, onIssued }: { company: Company; onIssued: (message: string) => void }) {
    const { request } = useAuth()
    const [period, setPeriod] = useState(previousPeriod(company.billing_cycle))
    const [preview, setPreview] = useState<CyclePreview>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [confirm, setConfirm] = useState(false)
    const endpoint = '/corporate/accounts/' + company.id + '/invoices'
    async function loadPreview() {
        setPreview(undefined)
        setError('')
        setBusy(true)
        try {
            setPreview(
                await request<CyclePreview>(endpoint + '/preview', {
                    method: 'POST',
                    body: JSON.stringify({ periodStart: period }),
                }),
            )
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to calculate the billing period.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <div className="corporate-billing-panel">
            <Card title="Invoice period">
                <h3>{company.customer.name}</h3>
                <label htmlFor="billing-period-start">
                    {company.billing_cycle === 'MONTHLY'
                        ? 'First day of completed month'
                        : 'Completed business date'}{' '}
                    (Colombo)
                </label>
                <input
                    id="billing-period-start"
                    type="date"
                    className="form-control"
                    disabled={busy}
                    value={period}
                    max={previousPeriod('DAILY')}
                    onChange={(event) => {
                        setPeriod(event.target.value)
                        setPreview(undefined)
                        setError('')
                    }}
                />
                <dl className="record-details">
                    <div>
                        <dt>Billing cycle</dt>
                        <dd>{company.billing_cycle === 'DAILY' ? 'Daily' : 'Monthly'}</dd>
                    </div>
                    <div>
                        <dt>Credit terms</dt>
                        <dd>{company.credit_days} days</dd>
                    </div>
                </dl>
                <Button className="full-width" disabled={busy || !period} onClick={() => void loadPreview()}>
                    {busy ? 'Calculating…' : 'Preview period'}
                </Button>
                {error && (
                    <p className="error-message" role="alert">
                        {error}
                    </p>
                )}
            </Card>
            <Card title="Bill summary">
                {preview ? (
                    <>
                        <Badge variant="warning">Unbilled</Badge>
                        <dl className="record-details">
                            <div>
                                <dt>Period</dt>
                                <dd>
                                    {preview.periodStart} – {preview.periodEnd}
                                </dd>
                            </div>
                            <div>
                                <dt>Eligible orders</dt>
                                <dd>{preview.orderCount}</dd>
                            </div>
                            <div>
                                <dt>Subtotal &amp; surcharges</dt>
                                <dd>{formatLkr(preview.subtotalLkr)}</dd>
                            </div>
                            <div>
                                <dt>Tax</dt>
                                <dd>{formatLkr(preview.taxLkr)}</dd>
                            </div>
                            <div>
                                <dt>Credit due date</dt>
                                <dd>{formatDate(preview.dueAt)}</dd>
                            </div>
                            <div>
                                <dt>Invoice total</dt>
                                <dd>
                                    <strong>{formatLkr(preview.totalLkr)}</strong>
                                </dd>
                            </div>
                        </dl>
                        <h3>Included orders</h3>
                        {preview.orders.map((order) => (
                            <p key={order.id}>
                                <Link className="table-action" to={'/staff/orders/' + order.id}>
                                    {order.orderRef} →
                                </Link>
                            </p>
                        ))}
                        <Button className="full-width" onClick={() => setConfirm(true)}>
                            Generate invoice
                        </Button>
                    </>
                ) : (
                    <p>Select a completed period to calculate the invoice.</p>
                )}
                <Link className="button button--secondary full-width" to="/staff/billing">
                    Financial records
                </Link>
            </Card>
            {preview && confirm && (
                <SaveDialog
                    title="Generate corporate invoice"
                    description="The backend will revalidate the eligible orders and tax before issuing a new invoice."
                    path={endpoint}
                    method="POST"
                    payload={() => ({
                        periodStart: preview.periodStart,
                        expectedTotalLkr: preview.totalLkr,
                        expectedTaxRateId: preview.taxRateId,
                        expectedOrderIds: preview.orders.map((order) => order.id),
                    })}
                    review={() =>
                        'Generate an invoice for ' +
                        company.customer.name +
                        ' totaling ' +
                        formatLkr(preview.totalLkr) +
                        '?'
                    }
                    onClose={() => setConfirm(false)}
                    onSaved={(result) => {
                        setConfirm(false)
                        setPreview(undefined)
                        const issued = result as { invoiceNo: string }
                        onIssued('Invoice ' + issued.invoiceNo + ' issued. Email delivery queued.')
                    }}
                >
                    <p>{preview.orderCount} collected orders will be invoiced for the selected period.</p>
                </SaveDialog>
            )}
        </div>
    )
}
