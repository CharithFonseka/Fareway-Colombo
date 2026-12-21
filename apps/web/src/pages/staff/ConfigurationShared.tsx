import { useState, useId, type ReactNode, type FormEvent } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Badge } from '../../components/Badge'
import { FeedbackState } from '../../components/FeedbackState'
import { AdminDialog } from '../../components/AdminDialog'
import { useOperationsQuery } from './operations-data'
import './admin.css'

export function usePricePermission() {
    const { state } = useAuth()
    return state.status === 'signed-in' && state.user.role === 'ADMIN' && state.user.permissions.includes('EDIT_PRICES')
}
export function QueryView<T>({ query, children }: { query: ReturnType<typeof useOperationsQuery<T>>; children: (data: T) => ReactNode }) {
    if (query.result.status === 'loading') return <FeedbackState kind="loading" title="Loading" description="Fetching current records." />
    if (query.result.status === 'error') return <FeedbackState kind={query.result.code === 403 ? 'denied' : 'offline'} title="Unable to load" description={query.result.message} actions={<Button onClick={query.reload}>Retry</Button>} />
    return children(query.result.data)
}
export function ActiveBadge({ active }: { active: boolean }) {
    return <Badge variant={active ? 'success' : 'neutral'}>{active ? 'Active' : 'Inactive'}</Badge>
}
export function SelectField({ label, name, options, value, disabled = false, required = true }: {
    label: string; name: string; options: { value: string; label: string }[]; value?: string; disabled?: boolean; required?: boolean
}) {
    const id = useId()
    return <div className="form-field"><label htmlFor={id}>{label}</label><select id={id} className="form-control" name={name} defaultValue={value ?? ''} required={required} disabled={disabled}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select></div>
}
export function Tabs({ values, current, onChange }: { values: { value: string; label: string }[]; current: string; onChange: (value: string) => void }) {
    return <div className="action-group config-tabs">{values.map(option => <Button key={option.value} variant={current === option.value ? 'primary' : 'secondary'}
        aria-pressed={current === option.value} onClick={() => onChange(option.value)}>{option.label}</Button>)}</div>
}
export function Filter({ label, value, options, onChange }: { label: string; value: string; options: {value: string; label: string}[]; onChange: (v: string) => void }) {
    return <select className="form-control" aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
}
export const activeOptions = [{value:'',label:'All status'},{value:'true',label:'Active'},{value:'false',label:'Inactive'}]
export const preferences = [{value:'',label:'System default'},{value:'EMAIL',label:'Email'},{value:'WHATSAPP',label:'WhatsApp'}]
export function SaveDialog({ title, description, path, method, payload, onClose, onSaved, children, review }: {
    title: string; description?: string; path: string; method: 'POST' | 'PATCH' | 'PUT';
    payload: (fields: FormData) => object; onClose: () => void; onSaved: (result: unknown) => void; children: ReactNode; review?: (data: object) => string
}) {
    const { request } = useAuth()
    const [busy,setBusy] = useState(false)
    const [error,setError] = useState('')
    const [pending,setPending] = useState<object>()
    async function save(data: object) {
        setBusy(true); setError('')
        try { const result=await request(path,{method,body:JSON.stringify(data)}); onSaved(result) }
        catch(error) {setError(error instanceof Error ? error.message : 'Unable to save.');setPending(undefined)}
        finally {setBusy(false)}
    }
    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if(busy) return
        try { const data=payload(new FormData(event.currentTarget)); if(review) setPending(data); else void save(data) }
        catch(error) {setError(error instanceof Error ? error.message : 'Check the form.')}
    }
    return <AdminDialog title={pending ? 'Review change' : title} description={description} busy={busy} onClose={onClose}>
        <form onSubmit={submit}>
            <fieldset disabled={busy || !!pending} hidden={!!pending} className="config-fields">{children}</fieldset>
            {pending && review && <p className="inline-notice">{review(pending)}</p>}
            {error && <div className="error-message" role="alert">{error}</div>}
            <div className="dialog-actions"><Button variant="secondary" disabled={busy} onClick={pending ? () => setPending(undefined) : onClose}>{pending ? 'Back' : 'Cancel'}</Button>
                {pending ? <Button disabled={busy} onClick={() => void save(pending)}>{busy ? 'Saving…' : 'Confirm change'}</Button> : <Button type="submit" disabled={busy}>{review ? 'Review and save' : 'Save'}</Button>}</div>
        </form>
    </AdminDialog>
}
export function input(fields: FormData,key: string) {return String(fields.get(key) ?? '').trim()}
export function colomboDate(value: string) {
    if(!value) throw new Error('Choose an effective date and time.')
    const parsed = new Date(value + ':00+05:30')
    if(!Number.isFinite(parsed.getTime())) throw new Error('Invalid effective date.')
    return parsed.toISOString()
}
export function nextDate() {
    const date=new Date(Date.now()+86400000+19800000)
    return date.toISOString().slice(0,16)
}
export function matches(value: string, search: string) {return value.toLowerCase().includes(search.trim().toLowerCase())}
