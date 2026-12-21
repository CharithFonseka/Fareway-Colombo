import { useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Card } from '../../components/Card'
import { Button } from '../../components/Button'

export function Progress({ status }: { status: string }) {
    const steps = [
        ['REQUESTED', 'Requested'],
        ['RECEIVED', 'Verified'],
        ['PROCESSING', 'Processing'],
        ['READY', 'Ready'],
        ['COMPLETED', 'Completed'],
    ]
    const current = steps.findIndex(
        ([key]) => key === (['COLLECTED', 'DELIVERED'].includes(status) ? 'COMPLETED' : status),
    )
    return (
        <Card title="Order progress">
            {status === 'CANCELLED' ? (
                <p className="inline-notice">Order cancelled.</p>
            ) : (
                <ol className="order-progress" aria-label="Order progress">
                    {steps.map(([key, label], index) => (
                        <li
                            className={'progress-step ' + (index <= current ? 'reached' : '')}
                            key={key}
                            aria-current={index === current ? 'step' : undefined}
                        >
                            <span aria-hidden="true">{index + 1}</span>
                            <strong>{label}</strong>
                        </li>
                    ))}
                </ol>
            )}
        </Card>
    )
}

export function EvidenceButton({ issueId }: { issueId: string }) {
    const { request } = useAuth()
    const [error, setError] = useState(''),
        [busy, setBusy] = useState(false)
    async function view() {
        setBusy(true)
        setError('')
        try {
            const blob = await request<Blob>('/staff/photos/issues/' + issueId, { responseType: 'blob' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = 'laundry-evidence'
            a.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Evidence unavailable.')
        } finally {
            setBusy(false)
        }
    }
    return (
        <>
            <Button variant="secondary" disabled={busy} onClick={() => void view()}>
                Download evidence
            </Button>
            {error && <p role="alert">{error}</p>}
        </>
    )
}
