import { useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { roleLabels, type PermissionCode, type StaffRole } from '../../auth/types'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'
import { FeedbackState } from '../../components/FeedbackState'
import { TextField } from '../../components/TextField'
import { AdminDialog, ConfirmDialog } from '../../components/AdminDialog'
import { permissionOptions, type AdminStaff } from './admin-data'
import { useOperationsQuery } from './operations-data'
import './admin.css'

const pageSize = 10

export function StaffAccountsPage() {
    const { state, request, refreshProfile } = useAuth()
    const query = useOperationsQuery<AdminStaff[]>('/staff')
    const [search, setSearch] = useState('')
    const [role, setRole] = useState('')
    const [status, setStatus] = useState('')
    const [page, setPage] = useState(0)
    const [selectedId, setSelectedId] = useState('')
    const [form, setForm] = useState<'new' | AdminStaff | null>(null)
    const [target, setTarget] = useState<AdminStaff | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState<{ text: string; failed?: boolean }>()
    const currentId = state.status === 'signed-in' ? state.user.id : ''

    const staff = query.result.status === 'success' ? query.result.data : []
    const filtered = staff.filter(person => {
        const term = search.trim().toLowerCase()
        return (!term || (person.display_name + ' ' + person.username).toLowerCase().includes(term))
            && (!role || person.role === role)
            && (!status || person.is_active === (status === 'active'))
    })
    const selected = filtered.find(person => person.id === selectedId) ?? filtered[0]
    const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1))
    const rows = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

    function update(message: string, selected?: string, failed = false) {
        if (selected) setSelectedId(selected)
        setNotice({ text: message, failed })
        query.reload()
    }

    async function toggleAccount() {
        if (!target || busy) return
        setBusy(true); setError('')
        try {
            await request('/staff/' + target.id + (target.is_active ? '/deactivate' : ''), {
                method: 'PATCH', ...(target.is_active ? {} : { body: JSON.stringify({ isActive: true }) }),
            })
            update('Staff account ' + (target.is_active ? 'deactivated.' : 'reactivated.'), target.id)
            setTarget(null)
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to update account.') }
        finally { setBusy(false) }
    }

    return <section className="operations admin-page">
        <header className="operation-heading"><div><h1>Staff accounts</h1><p>Manage staff roles and permissions</p></div>
            <Button onClick={() => setForm('new')}>Add staff</Button></header>
        <div className="admin-filters">
            <input className="form-control search-input" aria-label="Search staff" placeholder="Search staff" value={search}
                onChange={event => { setSearch(event.target.value); setPage(0) }} />
            <select className="form-control" aria-label="Filter role" value={role} onChange={event => { setRole(event.target.value); setPage(0) }}>
                <option value="">All roles</option>{Object.entries(roleLabels).map(([code,label]) => <option key={code} value={code}>{label}</option>)}
            </select>
            <select className="form-control" aria-label="Filter active status" value={status} onChange={event => { setStatus(event.target.value); setPage(0) }}>
                <option value="">All status</option><option value="active">Active</option><option value="inactive">Inactive</option>
            </select>
        </div>
        {notice && <div className={'inline-notice ' + (notice.failed ? 'error' : 'success')} role={notice.failed ? 'alert' : 'status'}>{notice.text}</div>}
        {query.result.status === 'loading' && <FeedbackState kind="loading" title="Loading staff" description="Fetching the staff directory." />}
        {query.result.status === 'error' && <FeedbackState kind="offline" title="Unable to load staff" description={query.result.message} actions={<Button onClick={query.reload}>Retry</Button>} />}
        {query.result.status === 'success' && <div className="admin-split">
            <Card title="Staff directory">
                {rows.length ? <DataTable caption="Staff directory">
                    <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
                    <tbody>{rows.map(person => <tr key={person.id} className={selected?.id === person.id ? 'selected-order' : undefined}>
                        <td><button type="button" className="table-action plain-action" onClick={() => setSelectedId(person.id)}>{person.display_name}</button></td>
                        <td>{person.username}</td><td>{roleLabels[person.role]}</td>
                        <td><Badge variant={person.is_active ? 'success' : 'neutral'}>{person.is_active ? 'Active' : 'Inactive'}</Badge></td>
                        <td><button type="button" className="table-action plain-action" onClick={() => { setSelectedId(person.id); setForm(person) }}>Edit →</button></td>
                    </tr>)}</tbody>
                </DataTable> : <FeedbackState kind="empty" title="No matching staff" description="Try changing your filters."
                    actions={<Button onClick={() => { setSearch(''); setRole(''); setStatus('') }}>Clear filters</Button>} />}
                <footer className="table-footer"><span>Showing {rows.length} of {filtered.length} records</span>
                    <div className="pagination"><Button variant="secondary" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button>
                        <span>Page {currentPage + 1}</span><Button variant="secondary" disabled={(currentPage + 1) * pageSize >= filtered.length} onClick={() => setPage(currentPage + 1)}>Next</Button></div></footer>
            </Card>
            {selected && <PermissionPanel key={selected.id + selected.permissions.join('|')} person={selected} currentId={currentId}
                onEdit={() => setForm(selected)} onToggle={() => { setError(''); setTarget(selected) }}
                onSaved={async () => { update('Permissions saved.', selected.id); if (selected.id === currentId) await refreshProfile() }}
                onConflict={message => update(message, selected.id, true)} />}
        </div>}
        {form && <StaffForm key={typeof form === 'string' ? form : form.id} person={form === 'new' ? undefined : form} currentId={currentId}
            onClose={() => setForm(null)} onSaved={async id => { setForm(null); update('Staff account saved.', id); if (id === currentId) await refreshProfile() }} />}
        {target && <ConfirmDialog title={target.is_active ? 'Deactivate staff account?' : 'Reactivate staff account?'}
            description={target.is_active ? target.display_name + ' will lose staff access. Assigned rooms and open orders must be resolved first.' : 'Restore access for ' + target.display_name + '.'}
            label={target.is_active ? 'Deactivate account' : 'Reactivate account'} busy={busy} error={error} onCancel={() => setTarget(null)} onConfirm={toggleAccount} />}
    </section>
}

function PermissionPanel({ person, currentId, onEdit, onToggle, onSaved, onConflict }: {
    person: AdminStaff; currentId: string; onEdit: () => void; onToggle: () => void
    onSaved: () => Promise<void>; onConflict: (message: string) => void
}) {
    const { request } = useAuth()
    const [draft, setDraft] = useState<PermissionCode[]>(person.permissions)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const changed = person.permissions.length !== draft.length || draft.some(code => !person.permissions.includes(code))
    async function save(event: FormEvent) {
        event.preventDefault()
        if (busy || !changed || !person.is_active) return
        setBusy(true); setError('')
        try {
            await request('/staff/' + person.id + '/permissions', {
                method: 'PUT', body: JSON.stringify({ expectedPermissions: person.permissions, permissions: draft }),
            })
            await onSaved()
        } catch (error) {
            const message = error instanceof Error ? error.message : 'Unable to save permissions.'
            if (error instanceof Error && 'status' in error && error.status === 409) onConflict(message)
            else setError(message)
        } finally { setBusy(false) }
    }
    return <div className="admin-side">
        <Card title={person.display_name + ' permissions'}>
            <p>{roleLabels[person.role]}</p>
            <form className="permission-form" onSubmit={save}>
                {permissionOptions.map(option => <label className="permission-row" key={option.code}>
                    <input type="checkbox" checked={draft.includes(option.code)} disabled={busy || !person.is_active}
                        onChange={event => setDraft(current => event.target.checked ? [...current, option.code] : current.filter(code => code !== option.code))} />
                    <span>{option.label}</span>
                    <small className="text-muted">{draft.includes(option.code) ? 'Granted' : 'Restricted'}</small>
                </label>)}
                {error && <div className="error-message" role="alert">{error}</div>}
                <Button type="submit" className="full-width" disabled={busy || !changed || !person.is_active}>{busy ? 'Saving…' : 'Save permissions'}</Button>
            </form>
        </Card>
        <Button variant="secondary" onClick={onEdit}>Edit account details</Button>
        <Button variant={person.is_active ? 'danger' : 'secondary'} disabled={person.id === currentId} onClick={onToggle}>
            {person.is_active ? 'Deactivate staff' : 'Reactivate staff'}
        </Button>
    </div>
}

function StaffForm({ person, currentId, onClose, onSaved }: {
    person?: AdminStaff; currentId: string; onClose: () => void; onSaved: (id: string) => Promise<void>
}) {
    const { request } = useAuth()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [showPassword, setShowPassword] = useState(false)
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy) return
        const fields = new FormData(event.currentTarget)
        const name = String(fields.get('displayName')).trim()
        const username = String(fields.get('username')).trim().toLowerCase()
        const password = String(fields.get('password') ?? '')
        const role = fields.get('role') as StaffRole | null
        const data = person ? {
            ...(name !== person.display_name ? { displayName: name } : {}),
            ...(username !== person.username ? { username } : {}),
            ...(role && role !== person.role && person.id !== currentId ? { role } : {}),
            ...(password ? { password } : {}),
        } : { displayName: name, username, role, password }
        if (!Object.keys(data).length) { setError('No account details have changed.'); return }
        setBusy(true); setError('')
        try {
            const created = await request<{ id: string }>('/staff' + (person ? '/' + person.id : ''), {
                method: person ? 'PATCH' : 'POST', body: JSON.stringify(data),
            })
            await onSaved(created.id)
        } catch (error) { setError(error instanceof Error ? error.message : 'Unable to save account.') }
        finally { setBusy(false) }
    }
    return <AdminDialog title={person ? 'Edit staff account' : 'Add staff account'} description="Staff & customers" busy={busy} onClose={onClose}>
        <form onSubmit={save} aria-busy={busy}>
            <TextField label="Display name" name="displayName" placeholder="Enter full name" defaultValue={person?.display_name} required maxLength={120} disabled={busy} />
            <TextField label="Username" name="username" placeholder="Enter username" defaultValue={person?.username} required minLength={3} maxLength={80}
                pattern="[a-zA-Z0-9._\-]+" autoComplete="off" disabled={busy} />
            <div className="form-field"><label htmlFor="staff-role">Role</label>
                <select id="staff-role" name="role" className="form-control" required defaultValue={person?.role ?? ''} disabled={busy || person?.id === currentId}>
                    <option value="">Select staff role</option>{Object.entries(roleLabels).map(([code,label]) => <option key={code} value={code}>{label}</option>)}
                </select></div>
            <div className="password-entry"><TextField label={person ? 'New password (optional)' : 'Temporary password'} name="password" type={showPassword ? 'text' : 'password'}
                placeholder="Enter password" autoComplete="new-password" required={!person} minLength={12} maxLength={128} disabled={busy} />
                <button type="button" className="password-toggle" disabled={busy} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? 'Hide' : 'Show'}</button>
            </div>
            {error && <div role="alert" className="error-message">{error}</div>}
            <div className="dialog-actions"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save account'}</Button></div>
        </form>
    </AdminDialog>
}
