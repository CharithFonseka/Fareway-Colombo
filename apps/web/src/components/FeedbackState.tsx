import type { ReactNode } from 'react'

type FeedbackKind =
    | 'loading'
    | 'empty'
    | 'offline'
    | 'conflict'
    | 'denied'
    | 'success'

const icons: Record<FeedbackKind, string> = {
    loading: '…',
    empty: '⌕',
    offline: '!',
    conflict: '↻',
    denied: '!',
    success: '✓',
}

interface FeedbackStateProps {
    kind: FeedbackKind
    title: string
    description: string
    actions?: ReactNode
}

export function FeedbackState({
    kind,
    title,
    description,
    actions,
}: FeedbackStateProps) {
    const role =
        kind === 'offline' || kind === 'denied' || kind === 'conflict'
            ? 'alert'
            : 'status'

    return (
        <section className="feedback-card">
            <div role={role}>
                <span
                    className={`feedback-icon feedback-icon--${kind}`}
                    aria-hidden="true"
                >
                    {icons[kind]}
                </span>

                <h2>{title}</h2>
                <p>{description}</p>
            </div>

            {actions && (
                <div className="feedback-actions">{actions}</div>
            )}
        </section>
    )
}