import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Filter, QueryView } from './ConfigurationShared'
import { displayLabel, formatDateTime, useOperationsQuery } from './operations-data'

interface AuditRow {
    id: string
    actor_staff_id: string | null
    entity_name: string
    entity_id: string
    action: string
    occurred_at: string
    details: unknown
    staff_user: { display_name: string; role: string } | null
    reference?: string
    orderId?: string
    invoiceId?: string
}
interface AuditFilters {
    actions: string[]
    entities: string[]
}
const pageSize = 20
const detailLabel = (name: string) =>
    name
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replaceAll('_', ' ')
        .replace(/^./, (value) => value.toUpperCase())

export function AuditHistoryPage() {
    const filters = useOperationsQuery<AuditFilters>('/staff/workspace/audit/filters')
    const [search, setSearch] = useState(''),
        [action, setAction] = useState(''),
        [role, setRole] = useState(''),
        [entity, setEntity] = useState(''),
        [from, setFrom] = useState(''),
        [to, setTo] = useState(''),
        [offset, setOffset] = useState(0),
        [selected, setSelected] = useState('')
    const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String(offset),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(action ? { action } : {}),
        ...(role ? { role } : {}),
        ...(entity ? { entity } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
    })
    const query = useOperationsQuery<AuditRow[]>('/staff/workspace/audit?' + params)
    function change(setter: (value: string) => void, value: string) {
        setter(value)
        setOffset(0)
        setSelected('')
    }
    const options = filters.result.status === 'success' ? filters.result.data : { actions: [], entities: [] }
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Audit history</h1>
                    <p>Read-only records · Search by staff, event or reference</p>
                </div>
            </header>
            <div className="admin-filters">
                <input
                    aria-label="Search audit history"
                    placeholder="Search reference / actor"
                    className="form-control search-input"
                    value={search}
                    onChange={(e) => change(setSearch, e.target.value)}
                />
                <Filter
                    label="Action"
                    value={action}
                    onChange={(value) => change(setAction, value)}
                    options={[
                        { value: '', label: 'All actions' },
                        ...options.actions.map((value) => ({ value, label: displayLabel(value) })),
                    ]}
                />
                <Filter
                    label="Actor role"
                    value={role}
                    onChange={(value) => change(setRole, value)}
                    options={[
                        { value: '', label: 'All roles' },
                        ...['ADMIN', 'CASHIER', 'ROOM_BOY', 'LAUNDRY_STAFF'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                        { value: 'SYSTEM', label: 'No staff actor' },
                    ]}
                />
                <Filter
                    label="Entity"
                    value={entity}
                    onChange={(value) => change(setEntity, value)}
                    options={[
                        { value: '', label: 'All entities' },
                        ...options.entities.map((value) => ({ value, label: displayLabel(value) })),
                    ]}
                />
                <input
                    type="date"
                    className="form-control"
                    aria-label="Event from date"
                    value={from}
                    onChange={(e) => change(setFrom, e.target.value)}
                />
                <input
                    type="date"
                    className="form-control"
                    aria-label="Event until date"
                    value={to}
                    onChange={(e) => change(setTo, e.target.value)}
                />
                <Button
                    variant="secondary"
                    onClick={() => {
                        query.reload()
                        filters.reload()
                    }}
                >
                    Refresh
                </Button>
            </div>
            {filters.result.status === 'error' && (
                <p role="status" className="inline-notice">
                    Filter options could not be loaded. Search and date filters are available.
                </p>
            )}
            <QueryView query={query}>
                {(rows) => {
                    const row = rows.find((item) => item.id === selected) ?? rows[0]
                    return (
                        <div className="admin-split">
                            <Card title="Audit log">
                                <DataTable caption="Read-only audit events">
                                    <thead>
                                        <tr>
                                            <th>Time</th>
                                            <th>Actor</th>
                                            <th>Action</th>
                                            <th>Reference</th>
                                            <th>Details</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {rows.map((event) => (
                                            <tr key={event.id}>
                                                <td>
                                                    <strong>{formatDateTime(event.occurred_at)}</strong>
                                                </td>
                                                <td>
                                                    {event.staff_user?.display_name ?? 'System / customer'}
                                                    {event.staff_user && (
                                                        <small>{displayLabel(event.staff_user.role)}</small>
                                                    )}
                                                </td>
                                                <td>{displayLabel(event.action)}</td>
                                                <td>
                                                    {event.reference ?? displayLabel(event.entity_name)}
                                                    <small>
                                                        {event.reference
                                                            ? displayLabel(event.entity_name)
                                                            : event.entity_id.slice(0, 8)}
                                                    </small>
                                                </td>
                                                <td>
                                                    <button
                                                        className="plain-action table-action"
                                                        aria-pressed={event.id === row?.id}
                                                        onClick={() => setSelected(event.id)}
                                                    >
                                                        View →
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                        {!rows.length && (
                                            <tr>
                                                <td colSpan={5}>No matching audit events.</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </DataTable>
                                <footer className="table-footer">
                                    Showing {rows.length} records{' '}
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
                                            disabled={rows.length < pageSize}
                                            onClick={() => setOffset((value) => value + pageSize)}
                                        >
                                            Next
                                        </Button>
                                    </div>
                                </footer>
                            </Card>
                            <Card title="Event details">
                                {row ? (
                                    <>
                                        <h3>{displayLabel(row.action)}</h3>
                                        <p>
                                            {row.reference ?? displayLabel(row.entity_name)} ·{' '}
                                            {formatDateTime(row.occurred_at)}
                                        </p>
                                        <dl className="record-details">
                                            <div>
                                                <dt>Actor</dt>
                                                <dd>
                                                    {row.staff_user?.display_name ??
                                                        'No staff actor recorded'}
                                                </dd>
                                            </div>
                                            <div>
                                                <dt>Entity</dt>
                                                <dd>{displayLabel(row.entity_name)}</dd>
                                            </div>
                                            <div>
                                                <dt>Entity ID</dt>
                                                <dd>{row.entity_id}</dd>
                                            </div>
                                        </dl>
                                        <AuditDetails value={row.details} />
                                        <p className="inline-notice">Read-only evidence</p>
                                        {row.orderId && (
                                            <Link
                                                className="button button--secondary full-width"
                                                to={'/staff/orders/' + row.orderId}
                                            >
                                                Open related order
                                            </Link>
                                        )}
                                        {row.invoiceId && (
                                            <Link
                                                className="button button--secondary full-width"
                                                to={
                                                    '/staff/billing?search=' +
                                                    encodeURIComponent(row.reference ?? '')
                                                }
                                            >
                                                Open related invoice
                                            </Link>
                                        )}
                                    </>
                                ) : (
                                    <p>Select an audit event to inspect its recorded details.</p>
                                )}
                            </Card>
                        </div>
                    )
                }}
            </QueryView>
        </section>
    )
}

function AuditDetails({ value }: { value: unknown }) {
    if (value === null || typeof value !== 'object')
        return <p>{value === null ? 'No additional details recorded.' : String(value)}</p>
    const entries = Object.entries(value)
    if (!entries.length) return <p>No additional values were recorded for this event.</p>
    return (
        <dl className="record-details audit-values">
            {entries.map(([key, entry]) => (
                <div key={key}>
                    <dt>{detailLabel(key)}</dt>
                    <dd>
                        {entry !== null && typeof entry === 'object' ? (
                            Array.isArray(entry) && entry.every((item) => typeof item !== 'object') ? (
                                entry.map(String).join(', ')
                            ) : (
                                <AuditDetails value={entry} />
                            )
                        ) : (
                            String(entry ?? '—')
                        )}
                    </dd>
                </div>
            ))}
        </dl>
    )
}
