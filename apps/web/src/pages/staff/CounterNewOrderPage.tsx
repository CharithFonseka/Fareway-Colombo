import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { ApiError } from '../../api/client'
import { servicesByItem, type AvailableService } from '../../api/available-services'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { Badge } from '../../components/Badge'
import { QueryView, Tabs } from './ConfigurationShared'
import { formatDateTime, formatLkr, useOperationsQuery } from './operations-data'
import {
    maskMobile,
    normalizedMobile,
    validMobile,
    type CounterIdentity,
    type CounterCustomer,
    type CounterOrder,
    type CounterItem,
    type CounterTier,
    type CounterQuote,
    type OrderLine,
} from './counter-data'

export function CounterNewOrderPage() {
    const [params] = useSearchParams()
    const [category, setCategory] = useState(params.get('type') === 'CORPORATE' ? 'CORPORATE' : 'WALK_IN')
    const [identity, setIdentity] = useState<CounterIdentity>()
    if (identity) return <OrderEditor identity={identity} onBack={() => setIdentity(undefined)} />
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>Customer lookup</h1>
                    <p>Find an existing customer or company</p>
                </div>
            </header>
            <Tabs
                current={category}
                values={[
                    { value: 'WALK_IN', label: 'Personal / walk-in' },
                    { value: 'CORPORATE', label: 'Company' },
                    { value: 'GUEST', label: 'Guest' },
                ]}
                onChange={setCategory}
            />
            {category === 'GUEST' ? (
                <Card title="Guest order lookup">
                    <p>
                        Search existing guest orders within your assigned cashier scope. Room boys submit
                        guest requests against active stays.
                    </p>
                    <Link className="button button--primary" to="/staff/intake?category=GUEST">
                        Find guest request
                    </Link>
                </Card>
            ) : (
                <CustomerLookup
                    key={category}
                    category={category as 'WALK_IN' | 'CORPORATE'}
                    onSelect={setIdentity}
                />
            )}
        </section>
    )
}

function CustomerLookup({
    category,
    onSelect,
}: {
    category: 'WALK_IN' | 'CORPORATE'
    onSelect: (identity: CounterIdentity) => void
}) {
    const [value, setValue] = useState(''),
        [searched, setSearched] = useState(''),
        [revision, setRevision] = useState(0),
        [name, setName] = useState(''),
        [error, setError] = useState('')
    const walk = category === 'WALK_IN'
    const query = useOperationsQuery<CounterCustomer[]>(
        '/staff/workspace/customers?category=' +
            category +
            (searched
                ? (walk ? '&mobile=' : '&search=') + encodeURIComponent(searched)
                : '&search=__no_lookup__'),
        revision,
    )
    function search(event: FormEvent) {
        event.preventDefault()
        setError('')
        if (walk && !validMobile(value)) {
            setError('Enter an international mobile number beginning with +.')
            return
        }
        if (!value.trim()) {
            setError('Enter company name or registered email.')
            return
        }
        setSearched(walk ? normalizedMobile(value) : value.trim())
        setRevision((n) => n + 1)
    }
    const current = walk ? normalizedMobile(value) : value.trim()
    const matched =
        searched && current === searched && query.result.status === 'success' ? query.result.data : undefined
    return (
        <div className="admin-split">
            <div className="admin-side">
                <Card title={walk ? 'Find by mobile number' : 'Find company'}>
                    <form className="counter-search-form" onSubmit={search}>
                        <label className="report-field">
                            {walk ? 'Mobile number' : 'Company name or registered email'}
                            <input
                                className="form-control"
                                aria-label={walk ? 'Mobile number' : 'Company name or registered email'}
                                type={walk ? 'tel' : 'search'}
                                placeholder={walk ? '+94 7X XXX XXXX' : 'Search company'}
                                value={value}
                                onChange={(e) => {
                                    setValue(e.target.value)
                                    setError('')
                                }}
                                required
                            />
                        </label>
                        <Button type="submit">Search</Button>
                    </form>
                    {error && (
                        <p className="error-message" role="alert">
                            {error}
                        </p>
                    )}
                    {searched && current === searched && (
                        <QueryView query={query}>
                            {(rows) => (
                                <p>
                                    {rows.length} matching {walk ? 'customer' : 'company'}
                                    {rows.length === 1 ? '' : 's'}
                                </p>
                            )}
                        </QueryView>
                    )}
                </Card>
                {matched &&
                    matched.map((customer) => (
                        <CustomerMatch key={customer.id} customer={customer} onSelect={onSelect} />
                    ))}
                {matched?.length === 0 && (
                    <Card title="No matching account">
                        <p>
                            {walk
                                ? 'You can enter a new customer after confirming the mobile number.'
                                : 'Ask an Administrator to provision or activate the corporate account.'}
                        </p>
                    </Card>
                )}
            </div>
            <Card title={walk ? 'New customer' : 'Company account'}>
                {walk ? (
                    <>
                        <p>New customer identity is saved with the order.</p>
                        <label className="report-field">
                            Full name
                            <input
                                className="form-control"
                                aria-label="Full name"
                                maxLength={120}
                                value={name}
                                onChange={(e) => setName(e.target.value)}
                            />
                        </label>
                        <label className="report-field">
                            Verified mobile
                            <input
                                className="form-control"
                                aria-label="Verified mobile"
                                value={matched?.length === 0 ? searched : ''}
                                readOnly
                            />
                        </label>
                        <p>Notification preference follows the configured system default.</p>
                        <Button
                            className="full-width"
                            disabled={
                                !matched || matched.length !== 0 || !name.trim() || !validMobile(searched)
                            }
                            onClick={() => onSelect({ type: 'WALK_IN', name: name.trim(), mobile: searched })}
                        >
                            Continue with new customer
                        </Button>
                    </>
                ) : (
                    <p>
                        Select a registered active company. Corporate accounts are maintained by
                        Administrators.
                    </p>
                )}
            </Card>
        </div>
    )
}

function CustomerMatch({
    customer,
    onSelect,
}: {
    customer: CounterCustomer
    onSelect: (identity: CounterIdentity) => void
}) {
    const pending = useOperationsQuery<{ rows: CounterOrder[]; total: number }>(
        '/staff/workspace/orders?customerId=' + customer.id + '&source=QR&status=REQUESTED&limit=100',
    )
    const account = customer.corporate_account
    const active = customer.is_active && (customer.customer_type === 'WALK_IN' || account?.is_active === true)
    function next() {
        if (!active) return
        if (customer.customer_type === 'WALK_IN' && customer.mobile)
            onSelect({ type: 'WALK_IN', id: customer.id, name: customer.name, mobile: customer.mobile })
        else if (account)
            onSelect({
                type: 'CORPORATE',
                id: customer.id,
                name: customer.name,
                email: account.registered_email,
                accountId: account.id,
            })
    }
    return (
        <Card title={customer.customer_type === 'WALK_IN' ? 'Matched customer' : 'Matched company'}>
            <div className="operation-heading">
                <h3>{customer.name}</h3>
                <Badge variant={active ? 'success' : 'warning'}>{active ? 'Active' : 'Inactive'}</Badge>
            </div>
            <p>
                {customer.customer_type === 'WALK_IN'
                    ? maskMobile(customer.mobile)
                    : (account?.registered_email ?? '—')}
            </p>
            {account && (
                <p>
                    {account.billing_cycle === 'DAILY' ? 'Daily' : 'Monthly'} billing · {account.credit_days}{' '}
                    credit days
                </p>
            )}
            <QueryView query={pending}>
                {(data) => (
                    <>
                        {data.rows.length > 0 ? (
                            <>
                                <h3>Pending QR requests</h3>
                                {data.rows.map((order) => (
                                    <p key={order.id}>
                                        <Link className="table-action" to={'/staff/intake/' + order.id}>
                                            {order.order_ref} · {formatDateTime(order.submitted_at)} →
                                        </Link>
                                    </p>
                                ))}
                            </>
                        ) : (
                            <p>No pending QR requests.</p>
                        )}
                        <Button disabled={!active} onClick={next}>
                            {data.total ? 'Create separate new order' : 'Continue to new order'}
                        </Button>
                    </>
                )}
            </QueryView>
        </Card>
    )
}

export function InternalLaundryPage() {
    return <OrderEditor identity={{ type: 'INTERNAL' }} />
}

type AssignedStay = {
    id: string
    room: { room_no: string }
    checked_in_at: string
    laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay: {
        id: string
        order_ref: string
        status: string
    }[]
}
export function RoomBoyNewOrderPage() {
    const stays = useOperationsQuery<AssignedStay[]>('/staff/workspace/assigned-stays')
    const [identity, setIdentity] = useState<CounterIdentity>()
    const [search, setSearch] = useState('')
    if (identity)
        return (
            <OrderEditor
                identity={identity}
                onBack={() => {
                    setIdentity(undefined)
                    stays.reload()
                }}
            />
        )
    return (
        <section className="operations admin-page">
            <header className="operation-heading">
                <div>
                    <h1>New guest request</h1>
                    <p>Create for an assigned active guest stay</p>
                </div>
                <Button variant="secondary" onClick={stays.reload}>
                    Refresh
                </Button>
            </header>
            <Card title="Room / active stay">
                <label className="report-field">
                    Find room
                    <input
                        className="form-control"
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Room number"
                    />
                </label>
                <QueryView query={stays}>
                    {(data) => {
                        const rows = data.filter((stay) =>
                            stay.room.room_no.toLowerCase().includes(search.toLowerCase()),
                        )
                        return (
                            <>
                                {rows.length === 0 && <p>No matching assigned active stays.</p>}
                                {rows.map((stay) => (
                                    <div key={stay.id} className="record-details">
                                        <div>
                                            <strong>Room {stay.room.room_no}</strong>
                                            <Badge variant="success">Active</Badge>
                                        </div>
                                        <p>Checked in {formatDateTime(stay.checked_in_at)}</p>
                                        {stay
                                            .laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay
                                            .length ? (
                                            <>
                                                {stay.laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay.map(
                                                    (order) => (
                                                        <p key={order.id}>
                                                            <Link to={'/staff/intake/' + order.id}>
                                                                {order.order_ref} · {order.status}
                                                            </Link>
                                                        </p>
                                                    ),
                                                )}
                                                <p>Review the existing request before creating another.</p>
                                                <Button
                                                    variant="secondary"
                                                    onClick={() =>
                                                        setIdentity({
                                                            type: 'GUEST',
                                                            name: 'Room ' + stay.room.room_no,
                                                            stayId: stay.id,
                                                        })
                                                    }
                                                >
                                                    Review new request
                                                </Button>
                                            </>
                                        ) : (
                                            <Button
                                                onClick={() =>
                                                    setIdentity({
                                                        type: 'GUEST',
                                                        name: 'Room ' + stay.room.room_no,
                                                        stayId: stay.id,
                                                    })
                                                }
                                            >
                                                Select room
                                            </Button>
                                        )}
                                    </div>
                                ))}
                            </>
                        )
                    }}
                </QueryView>
            </Card>
        </section>
    )
}

type EditorProps = { identity: CounterIdentity; onBack?: () => void }

function OrderEditor(props: EditorProps) {
    const { identity } = props
    if (identity.type === 'INTERNAL') return <CatalogEditor {...props} />
    const params = new URLSearchParams({ customerType: identity.type })
    if (identity.type === 'CORPORATE') params.set('corporateAccountId', identity.accountId)
    return <PricedEditor {...props} path={'/staff/workspace/available-services?' + params} />
}

function PricedEditor({ path, ...props }: EditorProps & { path: string }) {
    const query = useOperationsQuery<AvailableService[]>(path)
    return (
        <QueryView query={query}>
            {(pairs) => <CatalogEditor {...props} allowed={servicesByItem(pairs)} reloadRates={query.reload} />}
        </QueryView>
    )
}

type RateProps = {
    allowed?: Map<string, Set<string>>
    reloadRates?: () => void
}

function CatalogEditor({ identity, onBack, allowed, reloadRates }: EditorProps & RateProps) {
    const items = useOperationsQuery<CounterItem[]>('/catalog/items'),
        services = useOperationsQuery<CounterItem[]>('/catalog/services'),
        tiers = useOperationsQuery<CounterTier[]>('/catalog/tiers')
    return (
        <section className="operations admin-page">
            <QueryView query={items}>
                {(itemData) => (
                    <QueryView query={services}>
                        {(serviceData) => (
                            <QueryView query={tiers}>
                                {(tierData) => (
                                    <OrderForm
                                        identity={identity}
                                        items={itemData.filter((item) => !allowed || allowed.has(item.id))}
                                        allowed={allowed}
                                        reloadRates={reloadRates}
                                        services={serviceData}
                                        tiers={tierData}
                                        onBack={onBack}
                                    />
                                )}
                            </QueryView>
                        )}
                    </QueryView>
                )}
            </QueryView>
        </section>
    )
}

function OrderForm({
    identity,
    allowed,
    reloadRates,
    items,
    services,
    tiers,
    onBack,
}: EditorProps & RateProps & {
    items: CounterItem[]
    services: CounterItem[]
    tiers: CounterTier[]
}) {
    const { request } = useAuth()
    const navigate = useNavigate()
    const internal = identity.type === 'INTERNAL'
    const [needsRefresh, setNeedsRefresh] = useState(false)
    const [tier, setTier] = useState(tiers.find((t) => t.name === 'Normal')?.id ?? tiers[0]?.id ?? '')
    const [handlingNote, setHandlingNote] = useState('')
    const [lines, setLines] = useState<OrderLine[]>([{ itemTypeId: '', serviceTypeId: '', quantity: 1 }])
    const [quote, setQuote] = useState<{ signature: string; data: CounterQuote }>(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [review, setReview] = useState(false)
    const count = lines.reduce((sum, line) => sum + (Number.isFinite(line.quantity) ? line.quantity : 0), 0)
    const signature = JSON.stringify({ tier, lines })
    const estimate = quote?.signature === signature ? quote.data : undefined
    const valid =
        !!tier &&
        lines.length > 0 &&
        lines.every(
            (line) =>
                !!line.itemTypeId &&
                !!line.serviceTypeId &&
                (!allowed || allowed.get(line.itemTypeId)?.has(line.serviceTypeId)) &&
                Number.isInteger(line.quantity) &&
                line.quantity > 0 &&
                line.quantity <= 100000,
        ) &&
        new Set(lines.map((line) => line.itemTypeId + ':' + line.serviceTypeId)).size === lines.length
    function update(index: number, field: keyof OrderLine, value: string | number) {
        setLines((old) => old.map((line, i) => {
            if (i !== index) return line
            if (field === 'itemTypeId' && allowed && !allowed.get(String(value))?.has(line.serviceTypeId))
                return { ...line, itemTypeId: String(value), serviceTypeId: '' }
            return { ...line, [field]: value }
        }))
        setReview(false)
        setError('')
    }
    async function preview() {
        if (!valid || busy) return
        setBusy(true)
        setError('')
        setReview(false)
        try {
            if (!internal) {
                const data = await request<CounterQuote>('/staff/workspace/quote', {
                    method: 'POST',
                    body: JSON.stringify({
                        customerType: identity.type,
                        serviceTierId: tier,
                        items: lines,
                        ...(identity.type === 'CORPORATE' ? { corporateAccountId: identity.accountId } : {}),
                    }),
                })
                setQuote({ signature, data })
            }
            setReview(true)
        } catch (err) {
            if (err instanceof ApiError && err.status === 422 && reloadRates) setNeedsRefresh(true)
            setError(err instanceof Error ? err.message : 'Unable to calculate pricing.')
        } finally {
            setBusy(false)
        }
    }
    async function submit() {
        if (!valid || !review || busy || (!internal && !estimate)) return
        setBusy(true)
        setError('')
        try {
            const payload = {
                serviceTierId: tier,
                items: lines,
                ...(handlingNote.trim() ? { handlingNote: handlingNote.trim() } : {}),
                ...(identity.type === 'WALK_IN'
                    ? { name: identity.name, mobile: identity.mobile }
                    : identity.type === 'CORPORATE'
                      ? { registeredEmail: identity.email }
                      : identity.type === 'GUEST'
                        ? { guestStayId: identity.stayId }
                        : {}),
            }
            const path =
                identity.type === 'WALK_IN'
                    ? '/staff/orders/walk-in'
                    : identity.type === 'CORPORATE'
                      ? '/staff/corporate/orders'
                      : identity.type === 'GUEST'
                        ? '/staff/orders/guest'
                        : '/staff/internal/orders'
            const result = await request<{ orderId: string; orderRef: string; trackingToken?: string }>(
                path,
                { method: 'POST', body: JSON.stringify(payload) },
            )
            navigate('/staff/intake/' + result.orderId, { replace: true, state: { created: true } })
        } catch (err) {
            if (err instanceof ApiError && err.status === 422 && reloadRates) setNeedsRefresh(true)
            setError(err instanceof Error ? err.message : 'Unable to create order.')
            setBusy(false)
        }
    }
    return (
        <>
            <header className="operation-heading">
                <div>
                    <h1>
                        {internal
                            ? 'Internal laundry'
                            : identity.type === 'WALK_IN'
                              ? 'New walk-in order'
                              : identity.type === 'GUEST'
                                ? 'New guest request'
                                : 'New corporate order'}
                    </h1>
                    <p>
                        {internal
                            ? 'Hotel items · Non-billable'
                            : identity.name +
                              (identity.type === 'WALK_IN'
                                  ? ' · ' + maskMobile(identity.mobile)
                                  : identity.type === 'CORPORATE'
                                    ? ' · ' + identity.email
                                    : ' · Active guest stay')}
                    </p>
                </div>
                <div className="action-group">
                    {onBack && (
                        <Button variant="secondary" disabled={busy} onClick={onBack}>
                            Change customer
                        </Button>
                    )}
                    <Button
                        disabled={!valid || busy || !review || (!internal && !estimate)}
                        onClick={() => void submit()}
                    >
                        Save requested order
                    </Button>
                </div>
            </header>
            {needsRefresh && (
                <p className="inline-notice" role="status">
                    The current order could not be priced. Refreshing clears this draft and reloads the available services.
                    <Button disabled={busy} variant="secondary" onClick={reloadRates}>Reload services</Button>
                </p>
            )}
            {allowed && !items.length && (
                <p role="alert" className="error-message">
                    No services are priced for this customer. Ask an administrator to check the current rates.
                </p>
            )}
            {internal && (
                <p className="inline-notice">Internal order · No customer, pricing or payment required.</p>
            )}
            {error && (
                <p role="alert" className="error-message">
                    {error}
                </p>
            )}
            <div className="admin-split">
                <div className="admin-side">
                    <Card title={internal ? 'Item and service details' : 'Item editor'}>
                        <DataTable caption="Order item editor">
                            <thead>
                                <tr>
                                    <th>Item</th>
                                    <th>Service</th>
                                    <th>Quantity</th>
                                    {!internal && (
                                        <>
                                            <th>Rate</th>
                                            <th>Amount</th>
                                        </>
                                    )}
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>
                                {lines.map((line, index) => {
                                    const priced = estimate?.lines.find(
                                        (row) =>
                                            row.itemTypeId === line.itemTypeId &&
                                            row.serviceTypeId === line.serviceTypeId,
                                    )
                                    return (
                                        <tr key={index}>
                                            <td>
                                                <select
                                                    className="form-control"
                                                    aria-label={'Item ' + (index + 1)}
                                                    disabled={busy}
                                                    value={line.itemTypeId}
                                                    onChange={(e) =>
                                                        update(index, 'itemTypeId', e.target.value)
                                                    }
                                                >
                                                    <option value="">Choose item</option>
                                                    {items.map((item) => (
                                                        <option key={item.id} value={item.id}>
                                                            {item.name}
                                                        </option>
                                                    ))}
                                                </select>
                                                {items.find((item) => item.id === line.itemTypeId)
                                                    ?.handling_note && (
                                                    <small>
                                                        {
                                                            items.find((item) => item.id === line.itemTypeId)
                                                                ?.handling_note
                                                        }
                                                    </small>
                                                )}
                                            </td>
                                            <td>
                                                <select
                                                    className="form-control"
                                                    aria-label={'Service ' + (index + 1)}
                                                    disabled={busy || !line.itemTypeId}
                                                    value={line.serviceTypeId}
                                                    onChange={(e) =>
                                                        update(index, 'serviceTypeId', e.target.value)
                                                    }
                                                >
                                                    <option value="">Choose service</option>
                                                    {services.filter((service) =>
                                                        !allowed || allowed.get(line.itemTypeId)?.has(service.id),
                                                    ).map((service) => (
                                                        <option key={service.id} value={service.id}>
                                                            {service.name}
                                                        </option>
                                                    ))}
                                                </select>
                                            </td>
                                            <td>
                                                <input
                                                    className="form-control counter-quantity"
                                                    aria-label={'Quantity ' + (index + 1)}
                                                    type="number"
                                                    min={1}
                                                    max={100000}
                                                    step={1}
                                                    disabled={busy}
                                                    value={Number.isNaN(line.quantity) ? '' : line.quantity}
                                                    onChange={(e) =>
                                                        update(index, 'quantity', e.target.valueAsNumber)
                                                    }
                                                />
                                            </td>
                                            {!internal && (
                                                <>
                                                    <td>{priced ? formatLkr(priced.unitPriceLkr) : '—'}</td>
                                                    <td>{priced ? formatLkr(priced.amountLkr) : '—'}</td>
                                                </>
                                            )}
                                            <td>
                                                <Button
                                                    variant="secondary"
                                                    disabled={busy || lines.length === 1}
                                                    onClick={() => {
                                                        setLines((old) => old.filter((_, i) => i !== index))
                                                        setReview(false)
                                                    }}
                                                >
                                                    Remove
                                                </Button>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </DataTable>
                        <Button
                            variant="secondary"
                            disabled={busy || lines.length >= 100}
                            onClick={() => {
                                setLines((old) => [
                                    ...old,
                                    { itemTypeId: '', serviceTypeId: '', quantity: 1 },
                                ])
                                setReview(false)
                            }}
                        >
                            Add item
                        </Button>
                    </Card>
                    <Card title={internal ? 'Internal handoff' : 'Service & handling'}>
                        <label className="report-field">
                            Service tier
                            <select
                                className="form-control"
                                aria-label="Service tier"
                                value={tier}
                                disabled={busy}
                                onChange={(e) => {
                                    setTier(e.target.value)
                                    setReview(false)
                                }}
                            >
                                {tiers.map((row) => (
                                    <option key={row.id} value={row.id}>
                                        {row.name} · {row.turnaround_hours} hours
                                    </option>
                                ))}
                            </select>
                        </label>
                        <p>
                            Catalog handling notes appear with each item. Turnaround starts at verified
                            physical receipt.
                        </p>
                        <Button disabled={!valid || busy} onClick={() => void preview()}>
                            {busy ? 'Please wait…' : 'Review intake'}
                        </Button>
                    </Card>
                </div>
                <Card title={internal ? 'Internal order review' : 'Bill summary'}>
                    <dl className="record-details">
                        <div>
                            <dt>Declared items</dt>
                            <dd>{count}</dd>
                        </div>
                        {internal ? (
                            <>
                                <div>
                                    <dt>Billing</dt>
                                    <dd>Non-billable</dd>
                                </div>
                                <div>
                                    <dt>Source</dt>
                                    <dd>Staff</dd>
                                </div>
                            </>
                        ) : (
                            <>
                                <div>
                                    <dt>Subtotal</dt>
                                    <dd>{estimate ? formatLkr(estimate.subtotalLkr) : '—'}</dd>
                                </div>
                                <div>
                                    <dt>Tier surcharge</dt>
                                    <dd>{estimate ? formatLkr(estimate.surchargeLkr) : '—'}</dd>
                                </div>
                                <div>
                                    <dt>Estimated tax</dt>
                                    <dd>{estimate?.taxLkr != null ? formatLkr(estimate.taxLkr) : '—'}</dd>
                                </div>
                                <div>
                                    <dt>Estimated total</dt>
                                    <dd>
                                        <strong>
                                            {estimate?.totalLkr != null ? formatLkr(estimate.totalLkr) : '—'}
                                        </strong>
                                    </dd>
                                </div>
                            </>
                        )}
                        <div>
                            <dt>Next step</dt>
                            <dd>Physical verification</dd>
                        </div>
                    </dl>
                    <label className="report-field">Special handling (optional)<textarea className="form-control" maxLength={300} value={handlingNote} disabled={busy} onChange={event=>{setHandlingNote(event.target.value);setReview(false)}} /></label>
                    {review && handlingNote.trim() && <p className="order-handling-note">{handlingNote.trim()}</p>}
                    {review && (
                        <p className="inline-notice success">
                            Ready to save as Requested. Confirm physical receipt on the next screen.
                        </p>
                    )}
                    <Button
                        className="full-width"
                        disabled={!valid || busy}
                        onClick={() => void (review ? submit() : preview())}
                    >
                        {review ? 'Save and verify items' : 'Review intake'}
                    </Button>
                </Card>
            </div>
        </>
    )
}
