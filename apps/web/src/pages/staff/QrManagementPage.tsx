import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ConfirmDialog } from '../../components/AdminDialog'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { qrKey, qrStatus, type QrEntry } from './admin-data'
import { formatDate, useOperationsQuery } from './operations-data'
import './admin.css'

interface IssuedCode { id: string; label: string; url: string }

export function QrManagementPage() {
    const { state, request } = useAuth()
    const [params, setParams] = useSearchParams()
    const query = useOperationsQuery<QrEntry[]>('/hotel/qr/directory')
    const [search, setSearch] = useState('')
    const [kind, setKind] = useState('')
    const [status, setStatus] = useState('')
    const [page, setPage] = useState(0)
    const [issued, setIssued] = useState<IssuedCode>()
    const [confirmation, setConfirmation] = useState<{ entry: QrEntry; action: 'generate' | 'deactivate' }>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const canManage = state.status === 'signed-in' && state.user.role === 'ADMIN' && state.user.permissions.includes('MANAGE_QR')
    const entries = query.result.status === 'success' ? query.result.data : []
    const filtered = entries.filter(entry => entry.label.toLowerCase().includes(search.trim().toLowerCase()) &&
        (!kind || kind === entry.kind) && (!status || status === qrStatus(entry)))
    const pageSize = 10
    const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1))
    const rows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    const selected = filtered.find(entry => qrKey(entry) === params.get('room')) ?? rows[0]
    const selectedIssued = selected && selected.code?.id === issued?.id && qrStatus(selected) === 'Active' ? issued : undefined

    async function confirm() {
        if (!confirmation || busy || !canManage || !confirmation.entry.enabled && confirmation.action === 'generate') return
        const { entry, action } = confirmation
        setBusy(true); setError('')
        try {
            if (action === 'generate') {
                const created = await request<{ id: string; token: string }>(
                    entry.kind === 'COUNTER' ? '/hotel/qr/counter/rotate' : '/hotel/rooms/' + entry.roomId + '/qr/rotate',
                    { method: 'POST' },
                )
                const link = new URL('/order', window.location.origin)
                link.hash = new URLSearchParams({ qr: created.token }).toString()
                setIssued({ id: created.id, label: entry.label, url: link.toString() })
                setNotice('QR generated. Print or download it now; its private token cannot be recovered later.')
            } else {
                if (!entry.code || qrStatus(entry) !== 'Active') return
                await request('/hotel/qr/' + entry.code.id + '/deactivate', { method: 'PATCH' })
                if (entry.code.id === issued?.id) setIssued(undefined)
                setNotice('QR deactivated. The old token no longer works.')
            }
            setParams({ room: qrKey(entry) }, { replace: true })
            setConfirmation(undefined)
            setStatus('')
            query.reload()
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to complete the QR action.'); query.reload() }
        finally { setBusy(false) }
    }

    return <section className="operations admin-page">
        <header className="operation-heading"><div><h1>QR code management</h1><p>Room and counter codes</p></div>
            <Button disabled={!canManage || !selected?.enabled || busy} onClick={() => {
                if (selected) { setError(''); setConfirmation({ entry: selected, action: 'generate' }) }
            }}>Generate QR</Button></header>
        {!canManage && <div className="inline-notice">View access only. The MANAGE_QR permission is required to generate, regenerate or deactivate codes.</div>}
        {notice && <div className="inline-notice success" role="status">{notice}</div>}
        <div className="admin-filters">
            <input className="form-control search-input" placeholder="Search room or counter" aria-label="Search room or counter"
                value={search} onChange={event => { setSearch(event.target.value); setPage(0) }} />
            <select className="form-control" aria-label="QR kind" value={kind} onChange={event => { setKind(event.target.value); setPage(0) }}>
                <option value="">All kinds</option><option value="ROOM">Room</option><option value="COUNTER">Counter</option>
            </select>
            <select className="form-control" aria-label="QR status" value={status} onChange={event => { setStatus(event.target.value); setPage(0) }}>
                <option value="">All status</option><option value="Active">Active</option><option value="Revoked">Revoked</option><option value="Missing">Missing</option>
            </select>
        </div>
        {query.result.status === 'loading' && <FeedbackState kind="loading" title="Loading QR directory" description="Fetching room and counter QR metadata." />}
        {query.result.status === 'error' && <FeedbackState kind="offline" title="Unable to load QR directory" description={query.result.message} actions={<Button onClick={query.reload}>Retry</Button>} />}
        {query.result.status === 'success' && <div className="admin-split">
            <Card title="QR directory">
                {rows.length ? <DataTable caption="QR directory">
                    <thead><tr><th>Room / label</th><th>Type</th><th>Generated</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>{rows.map(entry => <tr key={qrKey(entry)} className={selected && qrKey(selected) === qrKey(entry) ? 'selected-order' : undefined}>
                        <td><strong>{entry.label}</strong></td><td>{entry.kind === 'ROOM' ? 'Room' : 'Counter'}</td>
                        <td>{formatDate(entry.code?.created_at ?? null)}</td>
                        <td><Badge variant={qrStatus(entry) === 'Active' ? 'success' : qrStatus(entry) === 'Revoked' ? 'neutral' : 'warning'}>{qrStatus(entry)}</Badge></td>
                        <td><button type="button" className="plain-action table-action" onClick={() => setParams({ room: qrKey(entry) })}>View →</button></td>
                    </tr>)}</tbody>
                </DataTable> : <FeedbackState kind="empty" title="No matching QR records" description="Try changing the filters." />}
                <footer className="table-footer"><span>Showing {rows.length} of {filtered.length} records</span><div className="pagination">
                    <Button variant="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                    <span>Page {currentPage + 1}</span><Button variant="secondary" disabled={(currentPage + 1) * pageSize >= filtered.length} onClick={() => setPage(currentPage + 1)}>Next</Button></div></footer>
            </Card>
            {selected && <div className="admin-side">
                <section className="card qr-panel">
                    <h2>{selected.label}</h2><p>Scan for laundry</p>
                    <Badge variant={qrStatus(selected) === 'Active' ? 'success' : 'warning'}>{qrStatus(selected)}</Badge>
                    {selectedIssued ? <QrPrint code={selectedIssued} /> : <div className="qr-unavailable">
                        <p>{selected.code ? 'The original QR token cannot be recovered. Regenerate to obtain a new printable code.' : 'No QR code has been generated.'}</p>
                    </div>}
                    {selected.enabled && <Button variant={qrStatus(selected) === 'Active' ? 'secondary' : 'primary'} className="full-width" disabled={!canManage || busy} onClick={() => {
                        setError(''); setConfirmation({ entry: selected, action: 'generate' })
                    }}>{qrStatus(selected) === 'Active' ? 'Regenerate code' : 'Generate QR'}</Button>}
                </section>
                {qrStatus(selected) === 'Active' && <Button variant="secondary" disabled={!canManage || busy} onClick={() => {
                    setError(''); setConfirmation({ entry: selected, action: 'deactivate' })
                }}>Deactivate QR</Button>}
                <p className="text-muted qr-note">A replaced or deactivated code stops working immediately.</p>
            </div>}
        </div>}
        {confirmation && <ConfirmDialog title={confirmation.action === 'deactivate' ? 'Deactivate ' + confirmation.entry.label + ' QR?' : 'Generate ' + confirmation.entry.label + ' QR?'}
            description={confirmation.action === 'deactivate' ? 'The current QR will stop working immediately. Generate and display a replacement before accepting new requests.'
                : qrStatus(confirmation.entry) === 'Active' ? 'The previous QR will be revoked immediately. Print and display the replacement.' : 'A new unique QR will be generated. Print or download it before leaving this page.'}
            label={confirmation.action === 'deactivate' ? 'Deactivate QR' : 'Generate QR'} busy={busy} error={error} onCancel={() => setConfirmation(undefined)} onConfirm={confirm} />}
    </section>
}

function QrPrint({ code }: { code: IssuedCode }) {
    const [image, setImage] = useState<{ url: string; src: string }>()
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        let cancelled = false
        QRCode.toDataURL(code.url, { width: 384, margin: 4, errorCorrectionLevel: 'M' })
            .then(src => { if (!cancelled) setImage({ url: code.url, src }) })
            .catch(() => { if (!cancelled) setFailed(true) })
        return () => { cancelled = true }
    }, [code.url])
    const src = image?.url === code.url ? image.src : undefined
    return <>
        {src ? <>
            <div className="qr-print"><h2>Fairway Laundry · {code.label}</h2>
                <img src={src} alt={'Scannable laundry ordering QR for ' + code.label} />
                <p>Scan for laundry</p></div>
            <Button className="full-width" onClick={() => window.print()}>Print QR</Button>
            <a className="button button--secondary full-width" href={src} download={'fairway-' + code.label.toLowerCase().replaceAll(' ', '-') + '.png'}>Download QR</a>
        </> : failed ? <p role="alert">Unable to render QR. Use the link below to retain the issued token.</p> : <p role="status">Rendering QR…</p>}
        <label htmlFor="qr-order-link" className="text-muted">Ordering link</label>
        <input id="qr-order-link" className="form-control" readOnly value={code.url} onFocus={event => event.currentTarget.select()} />
        {['localhost', '127.0.0.1', '::1', '[::1]'].includes(window.location.hostname) && <p className="text-muted">Local development link. Generate from the deployed website for guest devices.</p>}
    </>
}
