import { useEffect, useState } from 'react'
import { getApiHealth } from '../api/client'
import { Button } from './Button'

type ConnectionStatus =
    | 'checking'
    | 'connected'
    | 'unavailable'

export function ApiStatus() {
    const [status, setStatus] =
        useState<ConnectionStatus>('checking')

    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        const controller = new AbortController()

        getApiHealth(controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) {
                    setStatus(
                        result.status === 'ok'
                            ? 'connected'
                            : 'unavailable',
                    )
                }
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setStatus('unavailable')
                }
            })

        return () => controller.abort()
    }, [attempt])

    return (
        <div className="api-status">
            <span role="status">
                <span
                    className={`status-dot status-dot--${status}`}
                />

                {status === 'checking' && 'Connecting to API...'}
                {status === 'connected' && 'API connected'}
                {status === 'unavailable' && 'API unavailable'}
            </span>

            {status === 'unavailable' && (
                <Button
                    variant="secondary"
                    onClick={() => {
                        setStatus('checking')
                        setAttempt((value) => value + 1)
                    }}
                >
                    Retry
                </Button>
            )}
        </div>
    )
}
