import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { apiRequest, ApiError } from '../../api/client'
import { servicesByItem, type AvailableService } from '../../api/available-services'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Badge } from '../../components/Badge'
import { formatLkr, formatDateTime } from '../staff/operations-data'
import { validMobile, normalizedMobile, maskMobile } from '../staff/counter-data'
import logo from '../../assets/fairway-logo.png'
import laundryPhoto from '../../assets/laundry-login.png'
import './customer.css'

export type CustomerType = 'GUEST' | 'WALK_IN' | 'CORPORATE'
export const labels: Record<CustomerType, string> = {
    GUEST: 'Hotel guest',
    WALK_IN: 'Personal laundry',
    CORPORATE: 'Company laundry',
}
export const post = <T,>(path: string, data: object, signal?: AbortSignal) =>
    apiRequest<T>(path, { method: 'POST', body: JSON.stringify(data), signal, cache: 'no-store' })
export const fragment = (name: string, value: string) => '#' + new URLSearchParams({ [name]: value })
export const useFragment = (name: string) => new URLSearchParams(useLocation().hash.slice(1)).get(name) ?? ''
export function CustomerShell({ label, children }: { label: string; children: ReactNode }) {
    return (
        <main className="customer-shell">
            <header className="customer-header">
                <img src={logo} alt="" />
                <div>
                    <strong>Fairway Laundry</strong>
                    <small>{label}</small>
                </div>
            </header>
            <section className="customer-content">{children}</section>
        </main>
    )
}
export function Heading({ title, subtitle, step }: { title: string; subtitle?: string; step?: number }) {
    const heading = useRef<HTMLHeadingElement>(null)
    useEffect(() => { heading.current?.focus() }, [title])
    return (
        <header className="customer-heading">
            <h1 ref={heading} tabIndex={-1}>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
            {step && (
                <div className="customer-progress" aria-label={'Step ' + step + ' of 3'}>
                    <span style={{ width: (step / 3) * 100 + '%' }} />
                </div>
            )}
        </header>
    )
}
export function ErrorNotice({ message }: { message: string }) {
    return message ? (
        <p className="error-message" role="alert">
            {message}
        </p>
    ) : null
}
export function MoneyRow({
    label,
    value,
    strong = false,
}: {
    label: string
    value: string | null
    strong?: boolean
}) {
    return (
        <div className={'customer-money-row' + (strong ? ' customer-total' : '')}>
            <span>{label}</span>
            <strong>{value === null ? 'Pending' : formatLkr(value)}</strong>
        </div>
    )
}
type QrContext = {
    kind: 'ROOM' | 'COUNTER'
    roomNo?: string
    customerTypes: string[]
    availableServices: AvailableService[]
}
type CatalogItem = { id: string; name: string; handling_note?: string | null }
type Tier = { id: string; name: string; turnaround_hours: number; surcharge_percent: string }
type Catalog = { items: CatalogItem[]; services: CatalogItem[]; tiers: Tier[] }
type Line = { itemTypeId: string; serviceTypeId: string; quantity: number }
type Quote = {
    lines: (Line & { unitPriceLkr: string; amountLkr: string })[]
    subtotalLkr: string
    surchargeLkr: string
    taxLkr: string | null
    totalBeforeTaxLkr: string
    totalLkr: string | null
}
type Submitted = {
    orderId: string
    orderRef: string
    status: string
    submittedAt: string
    turnaroundHours: number
    trackingToken?: string
}
export function useQrCatalog(token: string, type: CustomerType) {
    const [state, setState] = useState<{
            key: string
            context?: QrContext
            catalog?: Catalog
            error?: string
        }>(),
        [revision, setRevision] = useState(0)
    const key = token + '|' + type + '|' + revision
    useEffect(() => {
        if (!token || token.length > 128) return
        const abort = new AbortController()
        Promise.all([
            post<QrContext>('/ordering/qr', { qrToken: token }, abort.signal),
            apiRequest<CatalogItem[]>('/catalog/items', { signal: abort.signal }),
            apiRequest<CatalogItem[]>('/catalog/services', { signal: abort.signal }),
            apiRequest<Tier[]>('/catalog/tiers', { signal: abort.signal }),
        ])
            .then(([context, items, services, tiers]) => {
                if (!abort.signal.aborted)
                    setState(
                        context.customerTypes.includes(type)
                            ? { key, context, catalog: { items, services, tiers } }
                            : { key, error: 'This QR code does not match your selected laundry service.' },
                    )
            })
            .catch(() => {
                if (!abort.signal.aborted)
                    setState({
                        key,
                        error: 'Unable to validate this QR code. Scan the latest code or contact hotel staff.',
                    })
            })
        return () => abort.abort()
    }, [token, type, key])
    return {
        state:
            !token || token.length > 128
                ? {
                      key,
                      error: 'Scan an active room or counter QR code to begin.',
                      context: undefined,
                      catalog: undefined,
                  }
                : state?.key === key
                  ? state
                  : undefined,
        retry: () => setRevision((v) => v + 1),
    }
}
export function CustomerOrderPage({ type }: { type: CustomerType }) {
    const token = useFragment('qr'),
        { state, retry } = useQrCatalog(token, type)
    return (
        <CustomerShell label={labels[type]}>
            {!state ? (
                <p role="status">Checking QR code and laundry services…</p>
            ) : state.error ? (
                <>
                    <Heading title="QR unavailable" subtitle="Fairway Colombo" />
                    <Card title="Laundry ordering unavailable">
                        <ErrorNotice message={state.error} />
                        <Button className="full-width" onClick={retry}>
                            Try again
                        </Button>
                        <Link className="button button--secondary full-width" to="/">
                            Return home
                        </Link>
                    </Card>
                </>
            ) : state.context && state.catalog ? (
                <OrderFlow
                    key={token + type}
                    type={type}
                    token={token}
                    context={state.context}
                    catalog={state.catalog}
                />
            ) : null}
        </CustomerShell>
    )
}
function OrderFlow({
    type,
    token,
    context,
    catalog,
}: {
    type: CustomerType
    token: string
    context: QrContext
    catalog: Catalog
}) {
    const guest = type === 'GUEST',
        walk = type === 'WALK_IN',
        company = type === 'CORPORATE',
        room = 'Room ' + (context.roomNo ?? ''),
        [step, setStep] = useState(0),
        [picker, setPicker] = useState<{ index: number; service: string }>(),
        [name, setName] = useState(''),
        [mobile, setMobile] = useState('+94'),
        [email, setEmail] = useState(''),
        [contract, setContract] = useState<{ email: string; availableServices: AvailableService[] }>(),
        [standardServices, setStandardServices] = useState(context.availableServices),
        [handlingNote, setHandlingNote] = useState(''),
        [lines, setLines] = useState<Line[]>([]),
        [query, setQuery] = useState(''),
        [tierId, setTierId] = useState(
            catalog.tiers.find((tier) => tier.name.toLowerCase() === 'normal')?.id ??
                [...catalog.tiers].sort((a, b) => b.turnaround_hours - a.turnaround_hours)[0]?.id ??
                '',
        ),
        [quote, setQuote] = useState<Quote>(),
        [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [result, setResult] = useState<Submitted>(),
        [uncertain, setUncertain] = useState(false),
        [copy, setCopy] = useState('')
    const allowed = servicesByItem(company ? contract?.availableServices ?? [] : standardServices),
        tier = catalog.tiers.find((t) => t.id === tierId),
        count = lines.reduce((sum, line) => sum + line.quantity, 0),
        countLabel = count + (count === 1 ? ' item' : ' items'),
        contextText = guest ? room : company ? 'Company order' : 'Counter order',
        valid =
            !!tierId &&
            lines.length > 0 &&
            lines.length <= 100 &&
            new Set(lines.map((line) => line.itemTypeId + ':' + line.serviceTypeId)).size === lines.length &&
            lines.every(
                (line) =>
                    allowed.get(line.itemTypeId)?.has(line.serviceTypeId) &&
                    Number.isInteger(line.quantity) &&
                    line.quantity > 0 &&
                    line.quantity <= 100000,
            )
    useEffect(() => {
        if (step !== 1 || company || !valid || busy) return
        const controller = new AbortController()
        const timer = setTimeout(() => {
            post<Quote>(
                '/ordering/quote',
                { qrToken: token, customerType: type, serviceTierId: tierId, items: lines },
                controller.signal,
            )
                .then((data) => {
                    if (!controller.signal.aborted) setQuote(data)
                })
                .catch(() => {
                    /* Review provides a retry and the server error. */
                })
        }, 650)
        return () => {
            clearTimeout(timer)
            controller.abort()
        }
    }, [step, company, valid, busy, token, type, tierId, lines])
    function setQuantity(id: string, quantity: number, service?: string, index = -1) {
        setQuote(undefined)
        setLines((old) =>
            index < 0
                ? quantity > 0
                    ? [...old, { itemTypeId: id, serviceTypeId: service ?? '', quantity }]
                    : old
                : quantity <= 0
                  ? old.filter((_, i) => i !== index)
                  : old.map((line, i) =>
                        i === index
                            ? { ...line, quantity, serviceTypeId: service ?? line.serviceTypeId }
                            : line,
                    ),
        )
    }
    function refreshLines(pairs: AvailableService[]) {
        const current = servicesByItem(pairs)
        setLines((old) => old.filter((line) => current.get(line.itemTypeId)?.has(line.serviceTypeId)))
        setQuote(undefined)
    }
    async function loadContract() {
        const registeredEmail = email.trim().toLowerCase()
        const result = await post<{ availableServices: AvailableService[] }>(
            '/ordering/corporate-identity',
            { qrToken: token, registeredEmail },
        )
        if (contract?.email !== registeredEmail) {
            setLines([])
            setQuery('')
            setHandlingNote('')
        } else {
            refreshLines(result.availableServices)
        }
        setContract({ email: registeredEmail, availableServices: result.availableServices })
        return result.availableServices
    }
    async function recoverUnavailableServices() {
        setStep(1)
        setQuote(undefined)
        try {
            if (company) {
                await loadContract()
            } else {
                const data = await post<QrContext>('/ordering/qr', { qrToken: token })
                setStandardServices(data.availableServices)
                refreshLines(data.availableServices)
            }
            setError('The services available for your order have changed. Check your items and service speed before continuing.')
        } catch {
            setStep(0)
            setError('Unable to refresh available services. Scan the QR code again or ask at the laundry counter.')
        }
    }
    async function identify() {
        setError('')
        if (walk && (!name.trim() || !validMobile(mobile))) {
            setError('Enter your name and an international mobile number.')
            return
        }
        if (company) {
            setBusy(true)
            try {
                const pairs = await loadContract()
                if (!pairs.length) {
                    setError('No services are available for this company. Please contact the laundry counter.')
                    return
                }
            } catch (err) {
                setError(
                    err instanceof ApiError && err.status === 404
                        ? 'Company account unavailable. Contact the cashier.'
                        : 'Unable to validate your company. Please try again.',
                )
                return
            } finally {
                setBusy(false)
            }
        }
        setStep(1)
    }
    async function review() {
        if (!valid || busy) return
        setError('')
        setBusy(true)
        try {
            if (!company)
                setQuote(
                    await post<Quote>('/ordering/quote', {
                        qrToken: token,
                        customerType: type,
                        serviceTierId: tierId,
                        items: lines,
                    }),
                )
            setStep(2)
        } catch (err) {
            if (err instanceof ApiError && err.status === 422) await recoverUnavailableServices()
            else setError(err instanceof Error ? err.message : 'Unable to calculate estimate.')
        } finally {
            setBusy(false)
        }
    }
    async function submit() {
        if (busy || uncertain || !valid) return
        setError('')
        setBusy(true)
        try {
            const body = {
                qrToken: token,
                serviceTierId: tierId,
                items: lines,
                ...(handlingNote.trim() ? { handlingNote: handlingNote.trim() } : {}),
                ...(walk
                    ? { name: name.trim(), mobile: normalizedMobile(mobile) }
                    : company
                      ? { registeredEmail: email.trim() }
                      : {}),
            }
            const data = await post<Submitted>(
                guest ? '/guest/orders' : walk ? '/walk-in/orders' : '/corporate/orders',
                body,
            )
            setResult(data)
            setStep(3)
        } catch (err) {
            if (!(err instanceof ApiError) || err.status >= 500) {
                setUncertain(true)
                setError('Submission may have been received. Check with staff before submitting again.')
            } else if (err.status === 422) await recoverUnavailableServices()
            else if (guest && err.status === 409)
                setError('A pending request may already exist. Open My laundry or contact your room boy.')
            else setError(err.message)
        } finally {
            setBusy(false)
        }
    }
    async function copyText(value: string) {
        try {
            await navigator.clipboard.writeText(value)
            setCopy('Copied')
        } catch {
            setCopy('Unable to copy. Select the reference or link manually.')
        }
    }
    const history = '/guest/history' + fragment('qr', token),
        entry = '/order' + fragment('qr', token),
        track = result?.trackingToken ? '/walk-in/track' + fragment('token', result.trackingToken) : ''
    if (step === 0)
        return (
            <>
                <Heading
                    title={guest ? 'Laundry service' : walk ? 'Personal laundry' : 'Company laundry'}
                    subtitle={guest ? room + ' · Fairway Colombo' : 'Start a laundry request'}
                />
                {guest ? (
                    <>
                        <section className="customer-hero">
                            <div>
                                <small>Your stay</small>
                                <h2>Fresh laundry</h2>
                                <p>Collected at your room</p>
                            </div>
                            <img src={laundryPhoto} alt="Freshly laundered towels and clothing" />
                        </section>
                        <h2>Choose a service</h2>
                        {[...catalog.tiers]
                            .sort((a, b) => b.turnaround_hours - a.turnaround_hours)
                            .map((t) => (
                                <button
                                    className="customer-choice"
                                    key={t.id}
                                    onClick={() => setTierId(t.id)}
                                    aria-pressed={tierId === t.id}
                                >
                                    <span>
                                        <strong>{t.name}</strong>
                                        <small>{t.turnaround_hours} hours after verification</small>
                                    </span>
                                    <b>{t.turnaround_hours}h</b>
                                </button>
                            ))}
                    </>
                ) : (
                    <>
                        <div className="customer-tabs">
                            <Link
                                to={'/walk-in/order' + fragment('qr', token)}
                                className={walk ? 'selected' : ''}
                            >
                                Personal
                            </Link>
                            <Link
                                to={'/corporate/order' + fragment('qr', token)}
                                className={company ? 'selected' : ''}
                            >
                                Company
                            </Link>
                        </div>
                        <Card title={walk ? 'Bring your items' : 'Registered company account'}>
                            <p>
                                {walk
                                    ? 'Bring your items to the laundry counter after you submit. Pay when you collect.'
                                    : 'Use your registered company email. Orders are billed under your agreed contract.'}
                            </p>
                        </Card>
                        <form
                            id="customer-identification"
                            onSubmit={(event) => {
                                event.preventDefault()
                                void identify()
                            }}
                        >
                            {walk ? (
                                <>
                                    <label>
                                        Full name
                                        <input
                                            className="form-control"
                                            required
                                            maxLength={120}
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                        />
                                    </label>
                                    <label>
                                        Mobile number
                                        <input
                                            className="form-control"
                                            required
                                            type="tel"
                                            value={mobile}
                                            onChange={(e) => setMobile(e.target.value)}
                                            maxLength={30}
                                        />
                                    </label>
                                </>
                            ) : (
                                <label>
                                    Company email
                                    <input
                                        className="form-control"
                                        required
                                        type="email"
                                        value={email}
                                        disabled={busy}
                                        maxLength={254}
                                        onChange={(e) => setEmail(e.target.value)}
                                    />
                                </label>
                            )}
                        </form>
                        <p className="customer-info">
                            {walk
                                ? 'A secure tracking link will be available after submission.'
                                : 'Ask the counter if your account is not found.'}
                        </p>
                    </>
                )}
                <ErrorNotice message={error} />
                <div className="customer-actions">
                    {guest ? (
                        <>
                            <Button onClick={() => setStep(1)}>Start laundry request</Button>
                            <Link className="button button--secondary" to={history}>
                                My laundry
                            </Link>
                        </>
                    ) : (
                        <Button type="submit" form="customer-identification" disabled={busy}>
                            Continue to items
                        </Button>
                    )}
                </div>
            </>
        )
    if (picker) {
        const line = lines[picker.index]
        const item = catalog.items.find((row) => row.id === line.itemTypeId)
        const choices = catalog.services.filter((service) =>
            allowed.get(line.itemTypeId)?.has(service.id) &&
            !lines.some((other, i) => i !== picker.index && other.itemTypeId === line.itemTypeId &&
                other.serviceTypeId === service.id),
        )
        return (
            <>
                <Heading title="Choose a service" subtitle={item?.name + ' · Select one service'} />
                <fieldset className="service-picker">
                    <legend className="sr-only">Service for {item?.name}</legend>
                    {choices.map((service) => (
                        <label key={service.id}>
                            <input
                                type="radio"
                                name="service"
                                value={service.id}
                                checked={picker.service === service.id}
                                onChange={() => setPicker({ ...picker, service: service.id })}
                            />
                            {service.name}
                        </label>
                    ))}
                </fieldset>
                <small>{company ? 'Your agreed contract rates apply.' : 'Rates update from the current quote.'}</small>
                <div className="customer-actions">
                    <Button
                        disabled={!picker.service}
                        onClick={() => {
                            setQuantity(line.itemTypeId, line.quantity, picker.service, picker.index)
                            setPicker(undefined)
                        }}
                    >
                        Apply service
                    </Button>
                    <Button variant="secondary" onClick={() => setPicker(undefined)}>Back to items</Button>
                </div>
            </>
        )
    }
    if (step === 1)
        return (
            <>
                <Heading title="Select your items" subtitle={contextText + ' · Step 1 of 3'} step={1} />
                <label className="customer-search">
                    <input
                        className="form-control"
                        aria-label="Search garments"
                        placeholder="Search garments"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                </label>
                {!allowed.size ? (
                    <ErrorNotice message="No priced services are available. Please contact the laundry counter." />
                ) : !catalog.items.some((item) => allowed.has(item.id) && item.name.toLowerCase().includes(query.toLowerCase())) && (
                    <p role="status">No matching garments. Try another search.</p>
                )}
                {catalog.items
                    .filter((item) => allowed.has(item.id) && item.name.toLowerCase().includes(query.toLowerCase()))
                    .map((item) => {
                        const services = catalog.services.filter((service) => allowed.get(item.id)?.has(service.id))
                        const selected = lines
                            .map((line, index) => ({ line, index }))
                            .filter((row) => row.line.itemTypeId === item.id)
                        const editors = selected.length ? selected : [{ line: undefined, index: -1 }]
                        return (
                            <div className="customer-garment-group" key={item.id}>
                                {editors.map(({ line, index }, position) => {
                                    const qty = line?.quantity ?? 0,
                                        suffix = position ? ' ' + (position + 1) : '',
                                        priced = quote?.lines.find(
                                            (row) =>
                                                row.itemTypeId === item.id &&
                                                row.serviceTypeId === line?.serviceTypeId,
                                        )
                                    return (
                                        <article className="customer-item" key={index}>
                                            <div>
                                                <strong>{item.name}</strong>
                                                {qty > 0 ? (
                                                    <Button
                                                        variant="secondary"
                                                        className="customer-service"
                                                        aria-label={'Service for ' + item.name + suffix}
                                                        disabled={busy}
                                                        onClick={() => setPicker({ index, service: line?.serviceTypeId ?? '' })}
                                                    >
                                                        {services.find((service) => service.id === line?.serviceTypeId)?.name ?? 'Select service'}
                                                    </Button>
                                                ) : (
                                                    <small>Select quantity</small>
                                                )}
                                                {company && <small>Contract pricing</small>}
                                                {!company && priced && (
                                                    <small>{formatLkr(priced.unitPriceLkr)} / item</small>
                                                )}
                                            </div>
                                            <div className="quantity-controls">
                                                <Button
                                                    variant="secondary"
                                                    aria-label={'Remove ' + item.name + suffix}
                                                    disabled={!qty || busy}
                                                    onClick={() =>
                                                        setQuantity(item.id, qty - 1, undefined, index)
                                                    }
                                                >
                                                    −
                                                </Button>
                                                <span>{qty}</span>
                                                <Button
                                                    variant="secondary"
                                                    aria-label={'Add ' + item.name + suffix}
                                                    disabled={qty >= 100000 || busy}
                                                    onClick={() =>
                                                        setQuantity(item.id, qty + 1, undefined, index)
                                                    }
                                                >
                                                    +
                                                </Button>
                                            </div>
                                        </article>
                                    )
                                })}
                                {selected.length > 0 &&
                                    selected.length < services.length &&
                                    selected.every((row) => row.line.serviceTypeId) && (
                                        <button
                                            className="table-action plain-action"
                                            disabled={busy || lines.length >= 100}
                                            onClick={() => setQuantity(item.id, 1)}
                                        >
                                            Add another service for {item.name}
                                        </button>
                                    )}
                            </div>
                        )
                    })}
                <h2>Service speed</h2>
                <div className="customer-tiers">
                    {[...catalog.tiers]
                        .sort((a, b) => b.turnaround_hours - a.turnaround_hours)
                        .map((t) => (
                            <button
                                className={tierId === t.id ? 'selected' : ''}
                                aria-pressed={tierId === t.id}
                                disabled={busy}
                                key={t.id}
                                onClick={() => {
                                    setTierId(t.id)
                                    setQuote(undefined)
                                }}
                            >
                                <strong>{t.name}</strong>
                                <small>{t.turnaround_hours} hours</small>
                            </button>
                        ))}
                </div>
                <label>Special handling (optional)<textarea className="form-control" maxLength={300} value={handlingNote} disabled={busy} onChange={event=>setHandlingNote(event.target.value)} placeholder="Instructions for the laundry team" /></label>
                <ErrorNotice message={error} />
                <div className="customer-actions">
                    {company ? (
                        <p>{countLabel} · Contract rates</p>
                    ) : (
                        <MoneyRow
                            label={countLabel + ' · Estimate'}
                            value={quote?.totalLkr ?? quote?.totalBeforeTaxLkr ?? null}
                        />
                    )}
                    <Button disabled={!valid || busy} onClick={() => void review()}>
                        {busy ? 'Calculating…' : 'Review request'}
                    </Button>
                    <Button variant="secondary" disabled={busy} onClick={() => setStep(0)}>
                        Edit identification
                    </Button>
                </div>
            </>
        )
    if (step === 2)
        return (
            <>
                <Heading title="Review request" subtitle={contextText + ' · Step 2 of 3'} step={2} />
                <Card title={guest ? room : walk ? name : 'Registered company account'}>
                    <p>
                        {walk ? maskMobile(mobile) : company ? email : contextText} · {tier?.name} ·{' '}
                        {tier?.turnaround_hours} hours after verification
                    </p>
                    <Button variant="secondary" disabled={busy || uncertain} onClick={() => setStep(0)}>
                        Edit identification
                    </Button>
                </Card>
                {handlingNote.trim() && <Card title="Special handling"><p className="order-handling-note">{handlingNote.trim()}</p></Card>}
                <h2>Selected items</h2>
                {lines.map((line) => (
                    <article className="customer-item" key={line.itemTypeId + ':' + line.serviceTypeId}>
                        <div>
                            <strong>
                                {catalog.items.find((item) => item.id === line.itemTypeId)?.name} ×{' '}
                                {line.quantity}
                            </strong>
                            <small>
                                {catalog.services.find((service) => service.id === line.serviceTypeId)?.name}
                            </small>
                        </div>
                        <strong>
                            {company
                                ? line.quantity
                                : quote?.lines.find(
                                        (item) =>
                                            item.itemTypeId === line.itemTypeId &&
                                            item.serviceTypeId === line.serviceTypeId,
                                    )
                                  ? formatLkr(
                                        quote.lines.find(
                                            (item) =>
                                                item.itemTypeId === line.itemTypeId &&
                                                item.serviceTypeId === line.serviceTypeId,
                                        )!.amountLkr,
                                    )
                                  : '—'}
                        </strong>
                    </article>
                ))}
                {quote ? (
                    <Card title="Bill summary">
                        <MoneyRow label="Subtotal" value={quote.subtotalLkr} />
                        <MoneyRow label="Tier surcharge" value={quote.surchargeLkr} />
                        <MoneyRow label="Estimated tax" value={quote.taxLkr} />
                        <MoneyRow
                            label="Estimated total"
                            value={quote.totalLkr ?? quote.totalBeforeTaxLkr}
                            strong
                        />
                    </Card>
                ) : (
                    <Card title="Contract billing">
                        <p>{countLabel} · Final amount uses verified counts and agreed company rates.</p>
                    </Card>
                )}
                <p className="customer-info">
                    {guest
                        ? 'Charged to your hotel bill'
                        : walk
                          ? 'Bring your items to the counter. Pay on collection.'
                          : 'Deliver items under your company account.'}
                </p>
                <ErrorNotice message={error} />
                {guest && error && (
                    <Link className="button button--secondary full-width" to={history}>
                        My laundry
                    </Link>
                )}
                <div className="customer-actions">
                    <Button disabled={busy || uncertain} onClick={() => void submit()}>
                        {busy ? 'Submitting…' : company ? 'Submit company request' : 'Submit request'}
                    </Button>
                    <Button variant="secondary" disabled={busy || uncertain} onClick={() => setStep(1)}>
                        Edit items
                    </Button>
                </div>
            </>
        )
    return result ? (
        <>
            <Heading title="Request confirmed" subtitle="Step 3 of 3" step={3} />
            <div className="customer-confirmation">
                <span className="customer-confirm-icon" aria-hidden="true">
                    ✓
                </span>
                <h2>{result.orderRef}</h2>
                <p>Reference number</p>
                <Badge variant="success">Request received</Badge>
                <Button variant="secondary" onClick={() => void copyText(result.orderRef)}>
                    Copy reference
                </Button>
            </div>
            <Card title={countLabel + ' · ' + tier?.name + ' (' + result.turnaroundHours + 'h)'}>
                <p>Submitted {formatDateTime(result.submittedAt)}</p>
                <p>
                    {guest
                        ? 'Your room boy will collect your items.'
                        : walk
                          ? 'Bring your items to the counter. Pay when you collect.'
                          : 'Deliver items under your company account. Invoices go to the registered company email.'}
                </p>
                <p>Time starts after items are verified.</p>
            </Card>
            <p>
                {lines
                    .map(
                        (line) =>
                            line.quantity +
                            ' × ' +
                            catalog.items.find((item) => item.id === line.itemTypeId)?.name,
                    )
                    .join(' · ')}
            </p>
            {copy && <p role="status">{copy}</p>}
            <div className="customer-actions">
                {guest && (
                    <Link className="button button--primary" to={history}>
                        Track my laundry
                    </Link>
                )}
                {track && (
                    <>
                        <Link className="button button--primary" to={track}>
                            Track order
                        </Link>
                        <Button
                            variant="secondary"
                            onClick={() => void copyText(new URL(track, window.location.origin).href)}
                        >
                            Copy tracking link
                        </Button>
                    </>
                )}
                <Link className={'button ' + (company ? 'button--primary' : 'button--secondary')} to={entry}>
                    Done
                </Link>
            </div>
        </>
    ) : null
}
