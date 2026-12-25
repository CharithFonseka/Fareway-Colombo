import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { TextField } from '../../components/TextField'
import { AdminDialog, ConfirmDialog } from '../../components/AdminDialog'
import { isCheckoutBlocked, qrStatus, type ActiveStay, type AdminStaff, type Guest, type QrEntry, type Room } from './admin-data'
import { displayLabel, formatDateTime, formatLkr, isOverdue, useOperationsQuery } from './operations-data'
import './admin.css'

export function HotelManagementPage() {
    const { request } = useAuth()
    const [revision, setRevision] = useState(0)
    const rooms = useOperationsQuery<Room[]>('/hotel/rooms', revision)
    const stays = useOperationsQuery<ActiveStay[]>('/hotel/stays/active', revision)
    const staff = useOperationsQuery<AdminStaff[]>('/staff', revision)
    const codes = useOperationsQuery<QrEntry[]>('/hotel/qr/directory', revision)
    const [search, setSearch] = useState('')
    const [occupancy, setOccupancy] = useState('')
    const [roomBoy, setRoomBoy] = useState('')
    const [roomStatus, setRoomStatus] = useState('active')
    const [selectedId, setSelectedId] = useState('')
    const [newRoom, setNewRoom] = useState(false)
    const [checkin, setCheckin] = useState(false)
    const [confirmation, setConfirmation] = useState<{ stay: ActiveStay; action: 'checkout' | 'rotate' }>()
    const [accessCode, setAccessCode] = useState<{ code: string; room: string }>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const roomRows = rooms.result.status === 'success' ? rooms.result.data : []
    const activeStays = stays.result.status === 'success' ? stays.result.data : []
    const directory = codes.result.status === 'success' ? codes.result.data : []
    const staffRows = staff.result.status === 'success' ? staff.result.data : []
    const boys = staffRows.filter(person => person.role === 'ROOM_BOY' && person.is_active)
    const stayByRoom = new Map(activeStays.map(stay => [stay.room.id, stay]))
    const qrByRoom = new Map(directory.map(entry => [entry.roomId, entry]))
    const available = roomRows.filter(room => room.is_active && !stayByRoom.has(room.id))
    const filtered = roomRows.filter(room => {
        const stay = stayByRoom.get(room.id)
        return room.room_no.toLowerCase().includes(search.trim().toLowerCase())
            && (!roomStatus || room.is_active === (roomStatus === 'active'))
            && (!roomBoy || room.assigned_room_boy_id === roomBoy)
            && (!occupancy || (occupancy === 'occupied' ? !!stay
                : occupancy === 'available' ? !stay && room.is_active : !!stay && isCheckoutBlocked(stay)))
    })
    const selected = filtered.find(room => room.id === selectedId) ?? filtered.find(room => stayByRoom.has(room.id)) ?? filtered[0]
    const selectedStay = selected ? stayByRoom.get(selected.id) : undefined
    const results = [rooms.result, stays.result, staff.result, codes.result]
    const ready = results.every(result => result.status === 'success')
    const failed = results.some(result => result.status === 'error')

    function refresh(message?: string, id?: string) {
        if (message) setNotice(message)
        if (id) setSelectedId(id)
        setRevision(value => value + 1)
    }

    async function confirm() {
        if (!confirmation || busy) return
        const { stay, action } = confirmation
        setBusy(true); setError('')
        try {
            if (action === 'checkout') {
                await request('/hotel/stays/' + stay.id + '/check-out', { method: 'PATCH' })
                refresh('Guest checked out.', stay.room.id)
            } else {
                const result = await request<{ accessCode: string }>('/hotel/stays/' + stay.id + '/access-code/rotate', { method: 'POST' })
                setAccessCode({ code: result.accessCode, room: stay.room.room_no })
                refresh('Stay access code regenerated.', stay.room.id)
            }
            setConfirmation(undefined)
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to complete the action.') }
        finally { setBusy(false) }
    }

    return <section className="operations admin-page">
        <header className="operation-heading"><div><h1>Rooms & guest stays</h1><p>Manage active stays and room assignments</p></div>
            <div className="action-group"><Button variant="secondary" disabled={!ready} onClick={() => setNewRoom(true)}>Add room</Button>
                <Button disabled={!ready || !available.length} onClick={() => setCheckin(true)}>Check in guest</Button></div>
        </header>
        {notice && <div className="inline-notice success" role="status">{notice}</div>}
        {failed ? <FeedbackState kind="offline" title="Unable to load rooms" description="Check the connection and retry." actions={<Button onClick={() => refresh()}>Retry</Button>} />
            : !ready ? <FeedbackState kind="loading" title="Loading" description="Fetching hotel and stay records." /> : <>
                <div className="metrics-grid three-metrics">
                    <button className="metric-card" onClick={() => setOccupancy('occupied')}><span>Occupied</span><strong>{activeStays.length}</strong><small>Current guests</small></button>
                    <button className="metric-card" onClick={() => setOccupancy('available')}><span>Available</span><strong>{available.length}</strong><small>Rooms free</small></button>
                    <button className="metric-card warning-metric" onClick={() => setOccupancy('blocked')}><span>Checkout blocked</span><strong>{activeStays.filter(isCheckoutBlocked).length}</strong><small>Open laundry or folio</small></button>
                </div>
                <div className="admin-filters">
                    <input className="form-control search-input" aria-label="Search room number" placeholder="Search room number" value={search} onChange={event => setSearch(event.target.value)} />
                    <select className="form-control" aria-label="Room status" value={roomStatus} onChange={event => setRoomStatus(event.target.value)}>
                        <option value="">All rooms</option><option value="active">Active rooms</option><option value="inactive">Inactive rooms</option>
                    </select>
                    <select className="form-control" aria-label="Occupancy" value={occupancy} onChange={event => setOccupancy(event.target.value)}>
                        <option value="">All occupancy</option><option value="occupied">Occupied</option><option value="available">Available</option><option value="blocked">Checkout blocked</option>
                    </select>
                    <select className="form-control" aria-label="Filter room boy" value={roomBoy} onChange={event => setRoomBoy(event.target.value)}>
                        <option value="">All room boys</option>{staffRows.filter(person => person.role === 'ROOM_BOY').map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                    </select>
                </div>
                <div className="admin-split">
                    <Card title="Room directory">
                        {filtered.length ? <DataTable caption="Room directory">
                            <thead><tr><th>Room</th><th>Occupancy</th><th>Room boy</th><th>Laundry</th><th>QR</th></tr></thead>
                            <tbody>{filtered.map(room => {
                                const stay = stayByRoom.get(room.id)
                                const orders = stay?.laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay ?? []
                                const overdue = orders.filter(isOverdue).length
                                const entry = qrByRoom.get(room.id)
                                return <tr key={room.id} className={selected?.id === room.id ? 'selected-order' : undefined}>
                                    <td><button type="button" className="plain-action table-action" onClick={() => setSelectedId(room.id)}>{room.room_no}</button></td>
                                    <td><Badge>{stay ? 'Occupied' : room.is_active ? 'Available' : 'Inactive'}</Badge></td>
                                    <td>{staffRows.find(person => person.id === room.assigned_room_boy_id)?.display_name ?? 'Unassigned'}</td>
                                    <td className={overdue ? 'overdue-text' : undefined}>{overdue ? overdue + ' overdue' : orders.length ? orders.length + ' open' : 'None'}</td>
                                    <td><Link to={'/staff/qr?room=' + room.id}><Badge variant={entry && qrStatus(entry) === 'Active' ? 'success' : 'warning'}>{entry ? qrStatus(entry) : 'Missing'}</Badge></Link></td>
                                </tr>
                            })}</tbody>
                        </DataTable> : <FeedbackState kind="empty" title="No matching rooms" description="Add a room or change your filters." actions={<Button onClick={() => setNewRoom(true)}>Add room</Button>} />}
                        <footer className="table-footer"><span>Showing {filtered.length} rooms</span></footer>
                    </Card>
                    {selected && <RoomPanel key={selected.id + selected.assigned_room_boy_id} room={selected} stay={selectedStay} boys={boys}
                        onSaved={() => refresh('Room boy assignment saved.', selected.id)}
                        onCheckin={() => { setSelectedId(selected.id); setCheckin(true) }}
                        onCheckout={stay => { setError(''); setConfirmation({ stay, action: 'checkout' }) }}
                        onRotate={stay => { setError(''); setConfirmation({ stay, action: 'rotate' }) }} />}
                </div>
            </>}
        {newRoom && <RoomForm boys={boys} onClose={() => setNewRoom(false)} onSaved={id => { setNewRoom(false); refresh('Room added.', id) }} />}
        {checkin && <CheckinForm rooms={available} selected={selected?.id}
            roomBoys={staffRows} onClose={() => setCheckin(false)} onSaved={(id,code,number) => { setCheckin(false); refresh('Guest checked in.', id); setAccessCode({ code, room: number }) }} />}
        {confirmation && <ConfirmDialog
            title={confirmation.action === 'checkout' ? 'Check out guest?' : 'Regenerate stay access code?'}
            description={confirmation.action === 'checkout'
                ? 'Confirm checkout for room ' + confirmation.stay.room.room_no + '. The server will check any unfinished laundry and folio charges.'
                : 'The previous access code for room ' + confirmation.stay.room.room_no + ' will stop working immediately.'}
            label={confirmation.action === 'checkout' ? 'Confirm checkout' : 'Regenerate code'}
            busy={busy} error={error} onCancel={() => setConfirmation(undefined)} onConfirm={confirm} />}
        {accessCode && <AdminDialog title="Guest stay access code" description={'Room ' + accessCode.room + ' · Share securely with the current guest.'} onClose={() => setAccessCode(undefined)}>
            <div className="secret-display">{accessCode.code}</div>
            <p className="text-muted">This code is shown once. Keep it private. It is not a password account.</p>
            <div className="dialog-actions"><Button onClick={() => setAccessCode(undefined)}>Done</Button></div>
        </AdminDialog>}
    </section>
}

function RoomPanel({ room, stay, boys, onSaved, onCheckin, onCheckout, onRotate }: {
    room: Room; stay?: ActiveStay; boys: AdminStaff[]; onSaved: () => void; onCheckin: () => void
    onCheckout: (stay: ActiveStay) => void; onRotate: (stay: ActiveStay) => void
}) {
    const { request } = useAuth()
    const [draft, setDraft] = useState(room.assigned_room_boy_id ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [blockersOpen, setBlockersOpen] = useState(false)
    const blocked = !!stay && isCheckoutBlocked(stay)
    async function save(event: FormEvent) {
        event.preventDefault()
        if (busy || !room.is_active) return
        setBusy(true); setError('')
        try {
            await request('/hotel/rooms/' + room.id + '/room-boy', { method: 'PATCH', body: JSON.stringify({ roomBoyId: draft || null }) })
            onSaved()
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to assign room boy.') }
        finally { setBusy(false) }
    }
    return <div className="admin-side">
        <Card title={'Room ' + room.room_no + (stay ? ' · Current stay' : '')}>
            {stay ? <>
                <dl className="record-details">
                    <div><dt>Guest</dt><dd>{stay.customer.name}</dd></div>
                    <div><dt>Check-in</dt><dd>{formatDateTime(stay.checked_in_at)}</dd></div>
                    <div><dt>Laundry</dt><dd>{stay.laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay.length} unfinished</dd></div>
                    <div><dt>Folio</dt><dd>{stay.folio_posting.length ? formatLkr(stay.pendingFolioTotalLkr) + ' pending' : 'None pending'}</dd></div>
                    <div><dt>Checkout</dt><dd><Badge variant={blocked ? 'warning' : 'success'}>{blocked ? 'Blocked' : 'Available'}</Badge></dd></div>
                </dl>
                {blocked ? <Button className="full-width" onClick={() => setBlockersOpen(value => !value)} aria-expanded={blockersOpen}>{blockersOpen ? 'Hide checkout blockers' : 'View checkout blockers'}</Button>
                    : <Button className="full-width" onClick={() => onCheckout(stay)}>Check out guest</Button>}
                {blockersOpen && <div className="checkout-blockers">
                    {stay.laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay.map(order =>
                        <Link key={order.id} className="table-action" to={'/staff/orders/' + order.id}>{order.order_ref} · {displayLabel(order.status)} →</Link>)}
                    {stay.folio_posting.map(folio => <p key={folio.id}>{folio.invoice_folio_posting_invoice_idToinvoice.invoice_no} · {formatLkr(folio.amount_lkr)} · {displayLabel(folio.status)}</p>)}
                </div>}
                <Button variant="secondary" className="full-width" onClick={() => onRotate(stay)}>Regenerate access code</Button>
            </> : <><p>{room.is_active ? 'Available for guest check-in.' : 'Inactive room.'}</p>
                <Button className="full-width" disabled={!room.is_active} onClick={onCheckin}>Check in guest</Button></>}
        </Card>
        <Card title="Room boy assignment">
            <form onSubmit={save}>
                <div className="form-field"><label htmlFor="room-assignee">Assigned room boy</label>
                    <select id="room-assignee" className="form-control" value={draft} disabled={busy || !room.is_active} onChange={event => setDraft(event.target.value)}>
                        <option value="">Unassigned</option>
                        {room.assigned_room_boy_id && !boys.some(person => person.id === room.assigned_room_boy_id) && <option value={room.assigned_room_boy_id}>Inactive current assignee</option>}
                        {boys.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                    </select></div>
                <p className="text-muted">Changes apply to future requests. Existing orders retain their intake assignment.</p>
                {error && <div role="alert" className="error-message">{error}</div>}
                <Button className="full-width" type="submit" disabled={busy || !room.is_active || draft === (room.assigned_room_boy_id ?? '')}>{busy ? 'Saving…' : 'Save assignment'}</Button>
            </form>
        </Card>
    </div>
}

function RoomForm({ boys, onClose, onSaved }: { boys: AdminStaff[]; onClose: () => void; onSaved: (id: string) => void }) {
    const { request } = useAuth()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        const fields = new FormData(event.currentTarget)
        const boy = String(fields.get('boy') ?? '')
        setBusy(true); setError('')
        try {
            const room = await request<Room>('/hotel/rooms', { method: 'POST', body: JSON.stringify({
                roomNo: String(fields.get('roomNo')).trim(), ...(boy ? { assignedRoomBoyId: boy } : {}),
            }) })
            onSaved(room.id)
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to add room.') }
        finally { setBusy(false) }
    }
    return <AdminDialog title="Add room" description="Create a room and optionally assign a room boy." busy={busy} onClose={onClose}>
        <form onSubmit={save}>
            <TextField label="Room number" name="roomNo" placeholder="Enter room number" required maxLength={20} disabled={busy} />
            <div className="form-field"><label htmlFor="new-room-boy">Assigned room boy</label>
                <select id="new-room-boy" name="boy" className="form-control" disabled={busy}><option value="">Unassigned</option>
                    {boys.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select></div>
            {error && <div role="alert" className="error-message">{error}</div>}
            <div className="dialog-actions"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add room'}</Button></div>
        </form>
    </AdminDialog>
}

function colomboInputTime() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date())
    const value = (type: string) => parts.find(part => part.type === type)?.value ?? ''
    return value('year') + '-' + value('month') + '-' + value('day') + 'T' + value('hour') + ':' + value('minute')
}

function CheckinForm({ rooms, selected, roomBoys, onClose, onSaved }: {
    rooms: Room[]; selected?: string; roomBoys: AdminStaff[]; onClose: () => void
    onSaved: (roomId: string, code: string, roomNo: string) => void
}) {
    const { request } = useAuth()
    const [roomId, setRoomId] = useState(rooms.find(room => room.id === selected)?.id ?? rooms[0]?.id ?? '')
    const [kind, setKind] = useState<'new' | 'existing'>('new')
    const [guestId, setGuestId] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const room = rooms.find(room => room.id === roomId)
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!room || busy || (kind === 'existing' && !guestId)) return
        const fields = new FormData(event.currentTarget)
        const mobile = String(fields.get('mobile') ?? '').trim()
        const email = String(fields.get('email') ?? '').trim()
        const customer = kind === 'new' ? {
            kind, name: String(fields.get('guestName')).trim(), ...(mobile ? { mobile } : {}), ...(email ? { email } : {}),
        } : { kind, customerId: guestId }
        const checkedInAt = new Date(String(fields.get('checkIn')) + ':00+05:30')
        if (!Number.isFinite(checkedInAt.getTime()) || checkedInAt.getTime() > Date.now()) {
            setError('Check-in time cannot be in the future.'); return
        }
        setBusy(true); setError('')
        try {
            const stay = await request<{ accessCode: string }>('/hotel/stays', { method: 'POST', body: JSON.stringify({
                roomId, checkedInAt: checkedInAt.toISOString(), customer,
            }) })
            onSaved(room.id, stay.accessCode, room.room_no)
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to check in guest.') }
        finally { setBusy(false) }
    }
    return <AdminDialog title="Check in guest" description="New stay · Available rooms" busy={busy} onClose={onClose}>
        <form onSubmit={save}>
            <div className="form-field"><label htmlFor="checkin-room">Room</label>
                <select id="checkin-room" className="form-control" value={roomId} required disabled={busy} onChange={event => setRoomId(event.target.value)}>
                    <option value="">Select room</option>{rooms.map(room => <option key={room.id} value={room.id}>{room.room_no}</option>)}
                </select></div>
            <div className="action-group guest-kind">
                <Button variant={kind === 'new' ? 'primary' : 'secondary'} disabled={busy} onClick={() => setKind('new')}>New guest</Button>
                <Button variant={kind === 'existing' ? 'primary' : 'secondary'} disabled={busy} onClick={() => setKind('existing')}>Existing guest</Button>
            </div>
            {kind === 'new' ? <>
                <TextField label="Guest name" name="guestName" required placeholder="Enter guest name" maxLength={120} disabled={busy} />
                <TextField label="Mobile number (optional)" name="mobile" placeholder="Enter mobile" maxLength={20} disabled={busy} />
                <TextField label="Email (optional)" name="email" type="email" maxLength={160} disabled={busy} />
            </> : <GuestLookup value={guestId} onChange={setGuestId} disabled={busy} />}
            <TextField label="Check-in date and time (Colombo)" type="datetime-local" name="checkIn" defaultValue={colomboInputTime()} max={colomboInputTime()} required disabled={busy} />
            <p className="text-muted">Assigned room boy: {roomBoys.find(person => person.id === room?.assigned_room_boy_id)?.display_name ?? 'Unassigned'}</p>
            {error && <div role="alert" className="error-message">{error}</div>}
            <div className="dialog-actions"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || !room || (kind === 'existing' && !guestId)}>{busy ? 'Checking in…' : 'Confirm check-in'}</Button></div>
        </form>
    </AdminDialog>
}

function GuestLookup({ value, onChange, disabled }: { value: string; onChange: (id: string) => void; disabled: boolean }) {
    const [search, setSearch] = useState('')
    const [term, setTerm] = useState('')
    const query = useOperationsQuery<Guest[]>('/hotel/guests?' + new URLSearchParams({ search: term }))
    return <>
        <div className="form-field"><label htmlFor="find-guest">Find an existing guest</label>
            <div className="action-group">
                <input id="find-guest" className="form-control" value={search} onChange={event => setSearch(event.target.value)} disabled={disabled} />
                <Button variant="secondary" disabled={disabled} onClick={() => { onChange(''); setTerm(search.trim()) }}>Search</Button>
            </div></div>
        {query.result.status === 'error' && <p role="alert">Guest lookup unavailable. <button type="button" onClick={query.reload}>Retry</button></p>}
        <div className="form-field"><label htmlFor="existing-guest">Existing guest</label>
            <select id="existing-guest" className="form-control" value={value} required disabled={disabled || query.result.status !== 'success'} onChange={event => onChange(event.target.value)}>
                <option value="">Choose guest</option>{query.result.status === 'success' && query.result.data.map(guest => <option key={guest.id} value={guest.id}>{guest.name} {guest.mobile ?? ''}</option>)}
            </select></div>
    </>
}
