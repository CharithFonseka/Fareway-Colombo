import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { QueryView, Tabs } from './ConfigurationShared'
import { displayLabel, formatDateTime, formatLkr, useOperationsQuery } from './operations-data'

type Cell = string | number | boolean | null
type FilterRule = { column: string; value: string }
interface ReportInput {
    dataset: string
    from: string
    to: string
    columns: string[]
    filters: FilterRule[]
    sort?: { column: string; direction: 'asc' | 'desc' }
}
interface ReportResult extends ReportInput {
    id: string
    cutoffDate: string
    rows: Cell[][]
}
interface Configuration {
    cutoffDate: string | null
    closedAt: string | null
    timezone: string
    datasets: Record<string, string[]>
}
interface ReportJob {
    id: string
    status: 'RUNNING' | 'COMPLETED' | 'FAILED'
    result?: Omit<ReportResult, 'id'>
    error?: string
}
const library = [
    { value: 'completedLaundry', label: 'Completed laundry' },
    { value: 'cancelledBills', label: 'Cancelled bills' },
    { value: 'discounts', label: 'Discount report' },
    { value: 'damagedItems', label: 'Damaged item log' },
    { value: 'orderStatistics', label: 'Volume & turnaround' },
    { value: 'summary', label: 'Billing summary' },
    { value: 'invoices', label: 'Invoices' },
    { value: 'payments', label: 'Payments' },
]
const labels: Record<string, string> = {
    orderRef: 'Order reference',
    customerType: 'Customer type',
    source: 'Source',
    completedAt: 'Completed at',
    completedLate: 'Late',
    turnaroundHours: 'Turnaround (hours)',
    invoiceNo: 'Invoice',
    amountLkr: 'Amount (LKR)',
    averageTurnaroundHours: 'Avg. hours',
    submittedCount: 'Submitted',
    completedCount: 'Completed',
    lateCount: 'Late',
    submittedOrders: 'Submitted orders',
    completedOrders: 'Completed orders',
    invoiceCount: 'Invoices',
    invoiceTotalLkr: 'Gross invoice charges',
    subtotalLkr: 'Subtotal (LKR)',
    taxLkr: 'Tax (LKR)',
    adjustmentsLkr: 'Adjustments (LKR)',
    netChargesLkr: 'Net charges (LKR)',
    settledPaymentsLkr: 'Settled receipts (LKR)',
    openCreditLkr: 'Open ledger entries (LKR)',
}
const columnLabel = (key: string) =>
    labels[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1')
const titleOf = (id: string) => library.find((report) => report.value === id)?.label ?? 'Report'
const categoryLabels = [
    { value: '', label: 'All customer types' },
    { value: 'GUEST', label: 'Guest' },
    { value: 'WALK_IN', label: 'Walk-in' },
    { value: 'CORPORATE', label: 'Corporate' },
    { value: 'INTERNAL', label: 'Internal' },
]

function initialConfig(params: URLSearchParams, config: Configuration): ReportInput {
    const cutoff = config.cutoffDate ?? ''
    try {
        const saved = JSON.parse(params.get('config') ?? 'null') as ReportInput | null
        if (
            saved &&
            config.datasets[saved.dataset] &&
            Array.isArray(saved.columns) &&
            saved.columns.length &&
            saved.columns.every((column) => config.datasets[saved.dataset].includes(column)) &&
            Array.isArray(saved.filters) &&
            /^\d{4}-\d{2}-\d{2}$/.test(saved.from) &&
            /^\d{4}-\d{2}-\d{2}$/.test(saved.to) &&
            saved.to <= cutoff
        )
            return saved
    } catch {
        /* Invalid deep link falls back to the latest closed period. */
    }
    return {
        dataset: 'orderStatistics',
        from: cutoff.slice(0, 7) + '-01',
        to: cutoff,
        columns: config.datasets.orderStatistics ?? [],
        filters: [],
    }
}

export function ReportsPage() {
    const query = useOperationsQuery<Configuration>('/staff/reports/configuration')
    return (
        <section className="operations admin-page">
            <QueryView query={query}>
                {(config) =>
                    config.cutoffDate ? (
                        <ReportWorkspace key={config.cutoffDate} config={config} />
                    ) : (
                        <>
                            <header className="operation-heading">
                                <div>
                                    <h1>Reports</h1>
                                    <p>Data through the last closed business day</p>
                                </div>
                                <Button disabled>Export Excel</Button>
                            </header>
                            <Card title="Complete day-end closing">
                                <p>
                                    No business day has been closed. Reports can be generated after the first
                                    completed day-end.
                                </p>
                                <Link className="button button--primary" to="/staff/day-end">
                                    Open day-end close
                                </Link>
                            </Card>
                        </>
                    )
                }
            </QueryView>
        </section>
    )
}

function ReportWorkspace({ config }: { config: Configuration }) {
    const { request } = useAuth()
    const [params, setParams] = useSearchParams()
    const [mode, setMode] = useState(params.get('mode') === 'custom' ? 'custom' : 'standard')
    const [input, setInput] = useState(() => initialConfig(params, config))
    const [result, setResult] = useState<ReportResult>()
    const [job, setJob] = useState(params.get('result') ?? '')
    const [busy, setBusy] = useState(false),
        [exporting, setExporting] = useState(false),
        [error, setError] = useState('')
    const [page, setPage] = useState(0)
    const [newFilter, setNewFilter] = useState({ column: '', value: '' })
    const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>(input.sort?.direction === 'desc' ? 'desc' : 'asc')
    const [sortColumn, setSortColumn] = useState(input.sort?.column ?? '')
    const available = config.datasets[input.dataset] ?? []
    const cutoff = config.cutoffDate!
    const valid =
        !!input.from && !!input.to && input.from <= input.to && input.to <= cutoff && input.columns.length > 0
    const pageSize = 20
    const longRange = (() => {
        const start = new Date(input.from + 'T00:00:00Z')
        if (Number.isNaN(start.getTime())) return false
        const boundary = new Date(start)
        boundary.setUTCMonth(boundary.getUTCMonth() + 3)
        return Date.parse(input.to + 'T00:00:00Z') >= boundary.getTime()
    })()

    useEffect(() => {
        if (!job) return
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout> | undefined
        async function poll() {
            try {
                const data = await request<ReportJob>('/staff/reports/custom/jobs/' + job, {
                    signal: controller.signal,
                })
                if (controller.signal.aborted) return
                if (data.status === 'COMPLETED' && data.result) {
                    setResult({ ...data.result, id: data.id })
                    setBusy(false)
                    setJob('')
                    setPage(0)
                } else if (data.status === 'FAILED') {
                    setError(data.error ?? 'Report generation failed. Retry the report.')
                    setBusy(false)
                    setJob('')
                } else {
                    setBusy(true)
                    timer = setTimeout(() => void poll(), 1500)
                }
            } catch (err) {
                if (!controller.signal.aborted) {
                    setError(err instanceof Error ? err.message : 'Report status unavailable.')
                    setJob('')
                    setBusy(false)
                }
            }
        }
        void poll()
        return () => {
            controller.abort()
            if (timer) clearTimeout(timer)
        }
    }, [job, request])

    function changeDataset(dataset: string) {
        setInput((value) => ({
            ...value,
            dataset,
            columns: config.datasets[dataset],
            filters: [],
            sort: undefined,
        }))
        setSortColumn('')
        setNewFilter({ column: '', value: '' })
        setResult(undefined)
        setError('')
        setPage(0)
    }
    function changeMode(value: string) {
        setMode(value)
        setResult(undefined)
        setError('')
        setInput((old) => ({ ...old, columns: config.datasets[old.dataset], filters: [], sort: undefined }))
        setSortColumn('')
        setPage(0)
    }
    function setFilter(column: string, value: string) {
        setInput((old) => ({
            ...old,
            filters: [
                ...old.filters.filter((rule) => rule.column !== column),
                ...(value ? [{ column, value }] : []),
            ],
        }))
    }
    const valueFor = (column: string) => input.filters.find((rule) => rule.column === column)?.value ?? ''
    function toggleColumn(column: string) {
        setInput((old) => ({
            ...old,
            columns: old.columns.includes(column)
                ? old.columns.filter((item) => item !== column)
                : available.filter((item) => item === column || old.columns.includes(item)),
        }))
        if (sortColumn === column) setSortColumn('')
    }
    async function run() {
        if (!valid || busy) return
        setBusy(true)
        setError('')
        setResult(undefined)
        setPage(0)
        const body: ReportInput = {
            ...input,
            sort: sortColumn ? { column: sortColumn, direction: sortDirection } : undefined,
        }
        try {
            if (longRange) {
                const started = await request<ReportJob>('/staff/reports/custom/jobs', {
                    method: 'POST',
                    body: JSON.stringify(body),
                })
                setParams({ mode, config: JSON.stringify(body), result: started.id })
                setJob(started.id)
            } else {
                const data = await request<ReportResult>('/staff/reports/custom', {
                    method: 'POST',
                    body: JSON.stringify(body),
                })
                setResult(data)
                setParams({ mode, config: JSON.stringify(body), result: data.id })
                setBusy(false)
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Unable to generate report.')
            setBusy(false)
        }
    }
    async function download() {
        if (!result || exporting) return
        setExporting(true)
        setError('')
        try {
            const blob = await request<Blob>('/staff/reports/custom/results/' + result.id + '/excel', {
                responseType: 'blob',
            })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = result.dataset + '-' + result.from + '-' + result.to + '.xlsx'
            document.body.appendChild(link)
            link.click()
            link.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Excel download failed.')
        } finally {
            setExporting(false)
        }
    }

    const dateFields = (
        <>
            <label className="report-field">
                From date
                <input
                    aria-label="From date"
                    className="form-control"
                    type="date"
                    value={input.from}
                    max={input.to || cutoff}
                    disabled={busy}
                    onChange={(event) => setInput((old) => ({ ...old, from: event.target.value }))}
                />
            </label>
            <label className="report-field">
                To date
                <input
                    aria-label="To date"
                    className="form-control"
                    type="date"
                    value={input.to}
                    min={input.from}
                    max={cutoff}
                    disabled={busy}
                    onChange={(event) => setInput((old) => ({ ...old, to: event.target.value }))}
                />
            </label>
        </>
    )
    const categoryFields = (
        <>
            {available.includes('customerType') && (
                <label className="report-field">
                    Customer type
                    <select
                        aria-label="Customer type"
                        className="form-control"
                        disabled={busy}
                        value={valueFor('customerType')}
                        onChange={(event) => setFilter('customerType', event.target.value)}
                    >
                        {categoryLabels.map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {available.includes('source') && (
                <label className="report-field">
                    Source
                    <select
                        aria-label="Source"
                        className="form-control"
                        disabled={busy}
                        value={valueFor('source')}
                        onChange={(event) => setFilter('source', event.target.value)}
                    >
                        <option value="">All sources</option>
                        <option value="QR">QR submitted</option>
                        <option value="STAFF">Staff entered</option>
                    </select>
                </label>
            )}
            {available.includes('completedLate') && (
                <label className="report-field">
                    Turnaround
                    <select
                        aria-label="Turnaround"
                        className="form-control"
                        value={valueFor('completedLate')}
                        disabled={busy}
                        onChange={(event) => setFilter('completedLate', event.target.value)}
                    >
                        <option value="">All completions</option>
                        <option value="true">Overdue completions</option>
                        <option value="false">Within due time</option>
                    </select>
                </label>
            )}
        </>
    )
    const sortFields = (
        <>
            <label className="report-field">
                Sort by
                <select
                    aria-label="Sort by"
                    className="form-control"
                    disabled={busy}
                    value={sortColumn}
                    onChange={(event) => setSortColumn(event.target.value)}
                >
                    <option value="">Server order</option>
                    {input.columns.map((column) => (
                        <option value={column} key={column}>
                            {columnLabel(column)}
                        </option>
                    ))}
                </select>
            </label>
            {sortColumn && (
                <label className="report-field">
                    Direction
                    <select
                        aria-label="Direction"
                        className="form-control"
                        value={sortDirection}
                        onChange={(event) => setSortDirection(event.target.value as 'asc' | 'desc')}
                        disabled={busy}
                    >
                        <option value="asc">Ascending</option>
                        <option value="desc">Descending</option>
                    </select>
                </label>
            )}
        </>
    )
    const runButton = (
        <Button disabled={!valid || busy} onClick={() => void run()}>
            {busy ? 'Generating…' : longRange ? 'Start background report' : 'Run report'}
        </Button>
    )
    return (
        <>
            <header className="operation-heading">
                <div>
                    <h1>{mode === 'custom' ? 'Custom report builder' : 'Reports'}</h1>
                    <p>Data through {cutoff} · Last closed day · Colombo</p>
                </div>
                <Button disabled={!result || busy || exporting} onClick={() => void download()}>
                    {exporting ? 'Preparing Excel…' : 'Export Excel'}
                </Button>
            </header>
            <Tabs
                current={mode}
                values={[
                    { value: 'standard', label: 'Standard reports' },
                    { value: 'custom', label: 'Custom builder' },
                ]}
                onChange={(value) => {
                    if (!busy) changeMode(value)
                }}
            />
            {error && (
                <p role="alert" className="error-message">
                    {error}
                </p>
            )}
            {busy && (
                <p role="status" className="inline-notice">
                    {job
                        ? 'Background report is running. You can download the workbook when it finishes.'
                        : 'Calculating the selected report…'}
                </p>
            )}
            <div className={'report-layout ' + (mode === 'custom' ? 'custom-report-layout' : '')}>
                {mode === 'standard' ? (
                    <Card title="Report library">
                        <div className="report-library">
                            {library.map((report) => (
                                <button
                                    className={
                                        'plain-action report-choice ' +
                                        (input.dataset === report.value ? 'selected' : '')
                                    }
                                    key={report.value}
                                    disabled={busy}
                                    aria-pressed={input.dataset === report.value}
                                    onClick={() => changeDataset(report.value)}
                                >
                                    {report.label}
                                    <span>→</span>
                                </button>
                            ))}
                        </div>
                    </Card>
                ) : (
                    <Card title="Configure report">
                        <div className="report-form-grid">
                            <label className="report-field">
                                Dataset
                                <select
                                    aria-label="Dataset"
                                    className="form-control"
                                    disabled={busy}
                                    value={input.dataset}
                                    onChange={(event) => changeDataset(event.target.value)}
                                >
                                    {library.map((report) => (
                                        <option key={report.value} value={report.value}>
                                            {report.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {dateFields}
                            {categoryFields}
                            {sortFields}
                        </div>
                        <h3>Columns</h3>
                        <div className="report-checkboxes">
                            {available.map((column) => (
                                <label key={column}>
                                    <input
                                        type="checkbox"
                                        checked={input.columns.includes(column)}
                                        disabled={busy}
                                        onChange={() => toggleColumn(column)}
                                    />{' '}
                                    {columnLabel(column)}
                                </label>
                            ))}
                        </div>
                        <h3>Filters</h3>
                        <div className="admin-filters">
                            <select
                                aria-label="Filter column"
                                className="form-control"
                                value={newFilter.column}
                                disabled={busy}
                                onChange={(event) =>
                                    setNewFilter((old) => ({ ...old, column: event.target.value }))
                                }
                            >
                                <option value="">Choose column</option>
                                {available.map((column) => (
                                    <option key={column} value={column}>
                                        {columnLabel(column)}
                                    </option>
                                ))}
                            </select>
                            <input
                                className="form-control"
                                aria-label="Filter value"
                                value={newFilter.value}
                                disabled={busy}
                                onChange={(event) =>
                                    setNewFilter((old) => ({ ...old, value: event.target.value }))
                                }
                            />
                            <Button
                                variant="secondary"
                                disabled={
                                    busy ||
                                    !newFilter.column ||
                                    !newFilter.value ||
                                    input.filters.length >= 10
                                }
                                onClick={() => {
                                    setFilter(newFilter.column, newFilter.value)
                                    setNewFilter({ column: '', value: '' })
                                }}
                            >
                                Add filter
                            </Button>
                        </div>
                        {input.filters.map((rule) => (
                            <p key={rule.column}>
                                {columnLabel(rule.column)} = {rule.value}{' '}
                                <button
                                    type="button"
                                    className="plain-action table-action"
                                    disabled={busy}
                                    onClick={() => setFilter(rule.column, '')}
                                >
                                    Remove
                                </button>
                            </p>
                        ))}
                        <div className="action-group">
                            <Button
                                variant="secondary"
                                disabled={busy || !input.filters.length}
                                onClick={() => setInput((old) => ({ ...old, filters: [] }))}
                            >
                                Clear filters
                            </Button>
                            {runButton}
                        </div>
                    </Card>
                )}
                <div className="report-content">
                    {mode === 'standard' && (
                        <Card title="Report period">
                            <div className="report-form-grid">
                                {dateFields}
                                {categoryFields}
                                {sortFields}
                                {runButton}
                            </div>
                        </Card>
                    )}
                    {result ? (
                        <>
                            <Card title={mode === 'custom' ? 'Result preview' : titleOf(result.dataset)}>
                                <p>
                                    {result.from} – {result.to} · {result.rows.length} records
                                </p>
                                {result.filters.length > 0 && (
                                    <p>
                                        {result.filters
                                            .map((rule) => columnLabel(rule.column) + ' = ' + rule.value)
                                            .join(' · ')}
                                    </p>
                                )}
                                {result.dataset === 'orderStatistics' &&
                                    result.columns.includes('customerType') &&
                                    result.columns.includes('completedCount') && (
                                        <VolumeChart result={result} />
                                    )}
                            </Card>
                            <Card
                                title={
                                    result.dataset === 'orderStatistics'
                                        ? 'Turnaround summary'
                                        : 'Report results'
                                }
                            >
                                <DataTable caption={titleOf(result.dataset)}>
                                    <thead>
                                        <tr>
                                            {result.columns.map((column) => (
                                                <th key={column}>{columnLabel(column)}</th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {result.rows
                                            .slice(page * pageSize, (page + 1) * pageSize)
                                            .map((row, index) => (
                                                <tr key={index}>
                                                    {row.map((value, column) => (
                                                        <td key={column}>
                                                            <ReportValue
                                                                column={result.columns[column]}
                                                                value={value}
                                                            />
                                                        </td>
                                                    ))}
                                                </tr>
                                            ))}
                                        {!result.rows.length && (
                                            <tr>
                                                <td colSpan={result.columns.length}>
                                                    No records match this report.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </DataTable>
                                <footer className="table-footer">
                                    {Math.min(page * pageSize + 1, result.rows.length)}–
                                    {Math.min((page + 1) * pageSize, result.rows.length)} of{' '}
                                    {result.rows.length}
                                    <div className="action-group">
                                        <Button
                                            variant="secondary"
                                            disabled={page === 0}
                                            onClick={() => setPage((value) => value - 1)}
                                        >
                                            Previous
                                        </Button>
                                        <Button
                                            variant="secondary"
                                            disabled={(page + 1) * pageSize >= result.rows.length}
                                            onClick={() => setPage((value) => value + 1)}
                                        >
                                            Next
                                        </Button>
                                    </div>
                                </footer>
                            </Card>
                        </>
                    ) : (
                        <Card title="Result preview">
                            <p>
                                {busy
                                    ? 'Waiting for report results…'
                                    : 'Choose a closed date range and run the report.'}
                            </p>
                            <p>Excel exports contain all selected report rows and columns.</p>
                        </Card>
                    )}
                </div>
            </div>
        </>
    )
}

function ReportValue({ column, value }: { column: string; value: Cell }) {
    if (value === null || value === '') return <>—</>
    if (column.endsWith('Lkr')) return <>{formatLkr(String(value))}</>
    if (column.endsWith('At') && typeof value === 'string') return <>{formatDateTime(value)}</>
    if (column === 'orderRef')
        return (
            <Link className="table-action" to={'/staff/orders?search=' + encodeURIComponent(String(value))}>
                {value}
            </Link>
        )
    if (column === 'invoiceNo')
        return (
            <Link className="table-action" to={'/staff/billing?search=' + encodeURIComponent(String(value))}>
                {value}
            </Link>
        )
    if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>
    if (['customerType', 'source', 'status', 'type', 'method'].includes(column))
        return <>{displayLabel(String(value))}</>
    return <>{value}</>
}

function VolumeChart({ result }: { result: ReportResult }) {
    const category = result.columns.indexOf('customerType'),
        completed = result.columns.indexOf('completedCount')
    const groups = new Map<string, number>()
    for (const row of result.rows) {
        const name = String(row[category])
        groups.set(name, (groups.get(name) ?? 0) + Number(row[completed] ?? 0))
    }
    const max = Math.max(1, ...groups.values())
    return (
        <div className="report-chart" aria-label="Completed orders by customer type">
            <h3>Completed orders by type</h3>
            {[...groups].map(([name, value]) => (
                <div className="report-bar-row" key={name}>
                    <span>{displayLabel(name)}</span>
                    <div className="report-bar-track">
                        <div style={{ width: (value / max) * 100 + '%' }} />
                    </div>
                    <strong>{value}</strong>
                </div>
            ))}
        </div>
    )
}
