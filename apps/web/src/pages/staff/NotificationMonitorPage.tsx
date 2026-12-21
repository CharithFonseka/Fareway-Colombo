import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AdminDialog } from '../../components/AdminDialog'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Filter, QueryView } from './ConfigurationShared'
import { displayLabel, formatDateTime, useOperationsQuery } from './operations-data'

export const eventLabel = (event: string) => displayLabel(event.replace(/^CUSTOMER_ORDER_/, 'ORDER_'))
const pageSize = 20
interface Delivery {
    id: string
    reference: string
    order_id: string | null
    invoice_id: string | null
    event_name: string
    channel: string
    recipientType: string
    destination: string
    status: string
    attempt_count: number
    created_at: string
    sent_at: string | null
    errorSummary: string | null
}
interface DeliverySummary {
    sent: number
    queued: number
    retrying: number
    failed: number
    events: string[]
    providers: {
        orderMessagesEnabled: boolean
        invoiceEmailEnabled: boolean
        smtpConfigured: boolean
        whatsappConfigured: boolean
        templatesConfigured: number
        templatesRequired: number
        trackingConfigured: boolean
        invoiceLinksConfigured: boolean
    }
}
function deliveryStatus(row: Delivery) {
    return row.channel === 'IN_APP'
        ? row.status === 'SENT'
            ? 'Acknowledged'
            : 'Unread'
        : ((
              { PENDING: 'Queued', SENT: 'Sent', RETRY: 'Retrying', UNDELIVERED: 'Failed' } as Record<
                  string,
                  string
              >
          )[row.status] ?? displayLabel(row.status))
}

export function NotificationMonitorPage() {
    const summary = useOperationsQuery<DeliverySummary>('/staff/workspace/notification-delivery/summary')
    const [search, setSearch] = useState(''),
        [channel, setChannel] = useState(''),
        [event, setEvent] = useState(''),
        [status, setStatus] = useState(''),
        [recipient, setRecipient] = useState(''),
        [from, setFrom] = useState(''),
        [to, setTo] = useState(''),
        [offset, setOffset] = useState(0),
        [selected, setSelected] = useState<Delivery>(),
        [settings, setSettings] = useState(false)
    const params = new URLSearchParams({
        scope: 'all',
        limit: String(pageSize),
        offset: String(offset),
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(channel ? { channel } : {}),
        ...(event ? { event } : {}),
        ...(status ? { status } : {}),
        ...(recipient ? { recipientType: recipient } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
    })
    const log = useOperationsQuery<Delivery[]>('/staff/workspace/notification-delivery?' + params)
    function change(setter: (value: string) => void, value: string) {
        setter(value)
        setOffset(0)
        setSelected(undefined)
    }
    const events = summary.result.status === 'success' ? summary.result.data.events : []
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Notification monitor</h1>
                    <p>Customer and staff delivery status</p>
                </div>
                <Button disabled={summary.result.status !== 'success'} onClick={() => setSettings(true)}>
                    Channel settings
                </Button>
            </header>
            <QueryView query={summary}>
                {(data) => (
                    <div className="metrics-grid">
                        <button
                            className="metric-card reconciled-metric monitor-metric"
                            onClick={() => change(setStatus, 'SENT')}
                        >
                            <span>Sent today</span>
                            <strong>{data.sent}</strong>
                            <small>Customer messages</small>
                        </button>
                        <button
                            className="metric-card monitor-metric"
                            onClick={() => change(setStatus, 'PENDING')}
                        >
                            <span>Queued</span>
                            <strong>{data.queued}</strong>
                            <small>Awaiting customer delivery</small>
                        </button>
                        <button
                            className="metric-card monitor-metric"
                            onClick={() => change(setStatus, 'RETRY')}
                        >
                            <span>Retrying</span>
                            <strong>{data.retrying}</strong>
                            <small>Automatic retry when configured</small>
                        </button>
                        <button
                            className="metric-card failed-metric monitor-metric"
                            onClick={() => change(setStatus, 'UNDELIVERED')}
                        >
                            <span>Failed</span>
                            <strong>{data.failed}</strong>
                            <small>Needs contact review</small>
                        </button>
                    </div>
                )}
            </QueryView>
            <div className="admin-filters">
                <input
                    aria-label="Search notification"
                    placeholder="Search order / invoice"
                    className="form-control search-input"
                    value={search}
                    onChange={(e) => change(setSearch, e.target.value)}
                />
                <Filter
                    label="Channel"
                    value={channel}
                    onChange={(value) => change(setChannel, value)}
                    options={[
                        { value: '', label: 'All channels' },
                        ...['EMAIL', 'WHATSAPP', 'SMS', 'IN_APP'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                    ]}
                />
                <Filter
                    label="Event"
                    value={event}
                    onChange={(value) => change(setEvent, value)}
                    options={[
                        { value: '', label: 'All events' },
                        ...events.map((value) => ({ value, label: eventLabel(value) })),
                    ]}
                />
                <Filter
                    label="Delivery status"
                    value={status}
                    onChange={(value) => change(setStatus, value)}
                    options={[
                        { value: '', label: 'All statuses' },
                        { value: 'PENDING', label: 'Queued / unread' },
                        { value: 'SENT', label: 'Sent / acknowledged' },
                        { value: 'RETRY', label: 'Retrying' },
                        { value: 'UNDELIVERED', label: 'Failed' },
                    ]}
                />
                <Filter
                    label="Recipient type"
                    value={recipient}
                    onChange={(value) => change(setRecipient, value)}
                    options={[
                        { value: '', label: 'All recipients' },
                        ...['GUEST', 'WALK_IN', 'CORPORATE', 'STAFF'].map((value) => ({
                            value,
                            label: displayLabel(value),
                        })),
                    ]}
                />
                <input
                    className="form-control"
                    aria-label="Queued from"
                    type="date"
                    value={from}
                    onChange={(e) => change(setFrom, e.target.value)}
                />
                <input
                    className="form-control"
                    aria-label="Queued until"
                    type="date"
                    value={to}
                    onChange={(e) => change(setTo, e.target.value)}
                />
                <Button
                    variant="secondary"
                    onClick={() => {
                        summary.reload()
                        log.reload()
                    }}
                >
                    Refresh
                </Button>
            </div>
            <QueryView query={log}>
                {(rows) => (
                    <Card title="Delivery log">
                        <DataTable caption="Notification delivery log">
                            <thead>
                                <tr>
                                    <th>Reference</th>
                                    <th>Event</th>
                                    <th>Channel</th>
                                    <th>Destination</th>
                                    <th>Attempts</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.id}>
                                        <td>
                                            <strong>{row.reference}</strong>
                                            <small>{formatDateTime(row.created_at)}</small>
                                        </td>
                                        <td>{eventLabel(row.event_name)}</td>
                                        <td>{displayLabel(row.channel)}</td>
                                        <td>
                                            {row.destination}
                                            <small>{displayLabel(row.recipientType)}</small>
                                        </td>
                                        <td>{row.attempt_count}</td>
                                        <td>
                                            <Badge
                                                variant={
                                                    row.status === 'SENT'
                                                        ? 'success'
                                                        : row.status === 'UNDELIVERED'
                                                          ? 'danger'
                                                          : row.status === 'RETRY'
                                                            ? 'warning'
                                                            : 'info'
                                                }
                                            >
                                                {deliveryStatus(row)}
                                            </Badge>
                                        </td>
                                        <td>
                                            <button
                                                className="plain-action table-action"
                                                onClick={() => setSelected(row)}
                                            >
                                                {row.status === 'UNDELIVERED' ? 'Review' : 'View'} →
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                                {!rows.length && (
                                    <tr>
                                        <td colSpan={7}>No matching delivery records.</td>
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
                                    onClick={() => setOffset((value) => Math.max(0, value - pageSize))}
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
                )}
            </QueryView>
            {selected && (
                <AdminDialog title="Notification details" onClose={() => setSelected(undefined)}>
                    <dl className="record-details">
                        <div>
                            <dt>Reference</dt>
                            <dd>{selected.reference}</dd>
                        </div>
                        <div>
                            <dt>Event</dt>
                            <dd>{eventLabel(selected.event_name)}</dd>
                        </div>
                        <div>
                            <dt>Destination</dt>
                            <dd>{selected.destination}</dd>
                        </div>
                        <div>
                            <dt>Channel</dt>
                            <dd>{displayLabel(selected.channel)}</dd>
                        </div>
                        <div>
                            <dt>Status</dt>
                            <dd>{deliveryStatus(selected)}</dd>
                        </div>
                        <div>
                            <dt>Attempts</dt>
                            <dd>{selected.attempt_count}</dd>
                        </div>
                        <div>
                            <dt>Queued</dt>
                            <dd>{formatDateTime(selected.created_at)}</dd>
                        </div>
                        <div>
                            <dt>{selected.channel === 'IN_APP' ? 'Acknowledged' : 'Sent'}</dt>
                            <dd>{formatDateTime(selected.sent_at)}</dd>
                        </div>
                    </dl>
                    {selected.errorSummary && (
                        <p className="inline-notice" role="status">
                            {selected.errorSummary}
                        </p>
                    )}
                    {selected.status === 'RETRY' && (
                        <p>Configured delivery workers check the retry queue automatically.</p>
                    )}
                    {selected.status === 'UNDELIVERED' && (
                        <p>
                            Automatic attempts were exhausted. Review the customer contact details and channel
                            configuration.
                        </p>
                    )}
                    {selected.order_id && (
                        <Link
                            className="button button--secondary full-width"
                            to={'/staff/orders/' + selected.order_id}
                        >
                            Open order
                        </Link>
                    )}
                    {selected.invoice_id && (
                        <Link
                            className="button button--secondary full-width"
                            to={'/staff/billing?search=' + encodeURIComponent(selected.reference)}
                        >
                            Open invoice
                        </Link>
                    )}
                    {selected.channel !== 'IN_APP' && (
                        <Link
                            className="button button--secondary full-width"
                            to={
                                selected.recipientType === 'CORPORATE'
                                    ? '/staff/corporate'
                                    : '/staff/customers'
                            }
                        >
                            Review contact preferences
                        </Link>
                    )}
                    <div className="dialog-actions">
                        <Button onClick={() => setSelected(undefined)}>Close</Button>
                    </div>
                </AdminDialog>
            )}
            {settings && summary.result.status === 'success' && (
                <AdminDialog title="Channel settings" onClose={() => setSettings(false)}>
                    <ProviderSettings providers={summary.result.data.providers} />
                    <div className="dialog-actions">
                        <Button onClick={() => setSettings(false)}>Close</Button>
                    </div>
                </AdminDialog>
            )}
        </section>
    )
}

function ProviderSettings({ providers: p }: { providers: DeliverySummary['providers'] }) {
    const entries = [
        { label: 'Order message worker', active: p.orderMessagesEnabled },
        { label: 'Corporate invoice email worker', active: p.invoiceEmailEnabled },
        { label: 'SMTP credentials', active: p.smtpConfigured },
        { label: 'WhatsApp credentials', active: p.whatsappConfigured },
        { label: 'Walk-in tracking link', active: p.trackingConfigured },
        { label: 'Corporate invoice access link', active: p.invoiceLinksConfigured },
    ]
    return (
        <>
            <dl className="record-details">
                {entries.map((entry) => (
                    <div key={entry.label}>
                        <dt>{entry.label}</dt>
                        <dd>
                            <Badge variant={entry.active ? 'success' : 'warning'}>
                                {entry.active ? 'Configured' : 'Setup required'}
                            </Badge>
                        </dd>
                    </div>
                ))}
                <div>
                    <dt>WhatsApp event templates</dt>
                    <dd>
                        {p.templatesConfigured} / {p.templatesRequired}
                    </dd>
                </div>
                <div>
                    <dt>Standard customer default</dt>
                    <dd>Email, with WhatsApp for an available mobile</dd>
                </div>
                <div>
                    <dt>Corporate invoice channel</dt>
                    <dd>Registered email</dd>
                </div>
            </dl>
            <p>
                SMS delivery requires a provider integration. The existing worker handles configured email and
                WhatsApp delivery.
            </p>
            <p>
                Provider configuration is managed in the backend environment. Customer notification
                preferences can be updated in customer and corporate records.
            </p>
            <Link className="button button--secondary full-width" to="/staff/customers">
                Customer preferences
            </Link>
            <Link className="button button--secondary full-width" to="/staff/corporate">
                Corporate preferences
            </Link>
        </>
    )
}
