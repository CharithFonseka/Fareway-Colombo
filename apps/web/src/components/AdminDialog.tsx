import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Button } from './Button'

export function AdminDialog({ title, description, busy = false, onClose, children }: {
    title: string
    description?: string
    busy?: boolean
    onClose: () => void
    children: ReactNode
}) {
    const ref = useRef<HTMLDialogElement>(null)
    const titleId = useId()
    const descriptionId = useId()

    useEffect(() => {
        const dialog = ref.current
        if (!dialog) return
        if (!dialog.open) dialog.showModal()
        return () => { if (dialog.open) dialog.close() }
    }, [])

    return (
        <dialog ref={ref} className="admin-dialog" aria-labelledby={titleId}
            aria-describedby={description ? descriptionId : undefined}
            onCancel={event => { event.preventDefault(); if (!busy) onClose() }}>
            <header className="admin-dialog-heading">
                <h2 id={titleId}>{title}</h2>
                <button type="button" aria-label="Close dialog" className="dialog-close" disabled={busy} onClick={onClose}>×</button>
            </header>
            {description && <p id={descriptionId} className="text-muted">{description}</p>}
            {children}
        </dialog>
    )
}

export function ConfirmDialog({ title, description, label, busy, error, onCancel, onConfirm }: {
    title: string; description: string; label: string; busy: boolean; error?: string
    onCancel: () => void; onConfirm: () => void
}) {
    return <AdminDialog title={title} description={description} busy={busy} onClose={onCancel}>
        {error && <div className="error-message" role="alert">{error}</div>}
        <div className="dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
            <Button disabled={busy} onClick={onConfirm}>{busy ? 'Please wait…' : label}</Button>
        </div>
    </AdminDialog>
}
