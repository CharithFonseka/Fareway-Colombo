import { useState, type FormEvent } from 'react'
import { ApiError } from '../../api/client'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { OrderStatusBadge } from '../../components/OrderStatusBadge'
import { canAssign, categoryOf, totalItems, useOperationsQuery, type OrderRecord, type StaffRecord } from './operations-data'

export function AssignmentPanel({ order, staff, onAssigned, onConflict }: {
    order: OrderRecord; staff: ReturnType<typeof useOperationsQuery<StaffRecord[]>>
    onAssigned: (message: string) => void; onConflict: (message: string) => void
}) {
    const { request } = useAuth()
    const [staffId, setStaffId] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const eligible = staff.result.status === 'success' ? staff.result.data.filter(person => person.is_active && person.role === 'LAUNDRY_STAFF') : []
    const assignee = staff.result.status === 'success' ? staff.result.data.find(person => person.id === order.processing_staff_id) : undefined

    async function confirm(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (busy || !canAssign(order) || !eligible.some(person => person.id === staffId)) return
        setBusy(true); setError('')
        try {
            await request('/staff/processing/orders/' + encodeURIComponent(order.id) + '/assign', {
                method: 'POST', body: JSON.stringify({ staffId }),
            })
            onAssigned(order.order_ref + ' assigned successfully.')
        } catch (error) {
            const message = error instanceof ApiError ? error.message : 'Unable to confirm assignment. The order has been reloaded; check its current state.'
            if (!(error instanceof ApiError) || [404, 409].includes(error.status)) {
                onConflict(message)
            } else {
                setError(message)
            }
        } finally {
            setBusy(false)
        }
    }

    return (
        <Card title={order.order_ref}>
            <div className="assignment-panel" id="assignment-panel">
                <div><OrderStatusBadge status={order.status} /> <p className="assignment-meta">{categoryOf(order)} · {totalItems(order)} items</p></div>
                {canAssign(order) ? <form onSubmit={confirm} className="assignment-form" aria-busy={busy}>
                    <div className="form-field">
                        <label htmlFor="processing-assignee">Assigned staff</label>
                        <select id="processing-assignee" className="form-control" required
                            value={staffId} onChange={event => setStaffId(event.target.value)} disabled={busy || staff.result.status !== 'success'}>
                            <option value="">Choose laundry staff</option>
                            {eligible.map(person => <option key={person.id} value={person.id}>{person.display_name}</option>)}
                        </select>
                    </div>
                    {staff.result.status === 'loading' && <p role="status">Loading eligible staff…</p>}
                    {staff.result.status === 'error' && <div role="alert"><p>Unable to load staff directory.</p><Button variant="secondary" onClick={staff.reload}>Retry</Button></div>}
                    {staff.result.status === 'success' && !eligible.length && <p>No active laundry staff are available.</p>}
                    <div className="inline-notice">Awaiting assignment</div>
                    {error && <div className="error-message" role="alert">{error}</div>}
                    <Button type="submit" className="full-width" disabled={busy || !eligible.some(person => person.id === staffId)}>
                        {busy ? 'Assigning…' : 'Confirm assignment'}
                    </Button>
                </form> : <>
                    <dl className="record-details">
                        <div><dt>Assigned staff</dt><dd>{assignee?.display_name ?? (order.processing_staff_id ? 'Assigned' : 'Unassigned')}</dd></div>
                    </dl>
                    <div className={'inline-notice' + (order.processing_staff_id ? ' success' : '')}>
                        {order.processing_staff_id ? 'Processing staff assigned' : 'Assignment requires physically verified items.'}
                    </div>
                </>}
            </div>
        </Card>
    )
}
