import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { apiRequest, ApiError } from '../api/client'
import { FeedbackState } from '../components/FeedbackState'
import { Button } from '../components/Button'
import { Card } from '../components/Card'
import logo from '../assets/fairway-logo.png'

type QrContext = { kind: 'ROOM' | 'COUNTER'; roomNo?: string; customerTypes: string[] }

export function QrEntryPage() {
    const { hash } = useLocation()
    const token = new URLSearchParams(hash.slice(1)).get('qr') ?? ''
    const [result, setResult] = useState<{ token: string; data?: QrContext; invalid?: boolean }>()
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        if (!token || token.length > 128) return
        const controller = new AbortController()
        apiRequest<QrContext>('/ordering/qr', { method: 'POST', body: JSON.stringify({ qrToken: token }), signal: controller.signal })
            .then(data => { if (!controller.signal.aborted) setResult({ token, data }) })
            .catch((error: unknown) => {
                if (!controller.signal.aborted) setResult({ token, invalid: error instanceof ApiError && [400, 404].includes(error.status) })
            })
        return () => controller.abort()
    }, [token, attempt])

    const current = result?.token === token ? result : undefined
    const fragment = '#' + new URLSearchParams({ qr: token }).toString()
    return <main className="qr-entry">
        <header className="qr-entry-header"><img src={logo} alt="" /><strong>Fairway Colombo · Laundry</strong></header>
        <div className="qr-entry-content">
            {!token || token.length > 128 || current?.invalid ? <FeedbackState kind="denied" title="QR code unavailable"
                description="Please scan an active laundry QR code or contact hotel staff." /> :
                !current ? <FeedbackState kind="loading" title="Checking QR code" description="Please wait while the QR code is validated." /> :
                    !current.data ? <FeedbackState kind="offline" title="Unable to validate QR"
                        description="Please retry your connection." actions={<Button onClick={() => { setResult(undefined); setAttempt(value => value + 1) }}>Retry</Button>} /> :
                        <Card title={current.data.kind === 'ROOM' ? 'Room ' + current.data.roomNo : 'Laundry counter'}>
                            <p>{current.data.kind === 'ROOM' ? 'Your room QR is valid.' : 'Choose your customer type to continue.'}</p>
                            <div className="qr-entry-actions">
                                {current.data.customerTypes.includes('GUEST') && <Link to={'/guest/order' + fragment} className="button button--primary full-width">Guest laundry</Link>}
                                {current.data.customerTypes.includes('WALK_IN') && <Link to={'/walk-in/order' + fragment} className="button button--primary full-width">Walk-in laundry</Link>}
                                {current.data.customerTypes.includes('CORPORATE') && <Link to={'/corporate/order' + fragment} className="button button--secondary full-width">Corporate laundry</Link>}
                            </div>
                        </Card>}
        </div>
    </main>
}
