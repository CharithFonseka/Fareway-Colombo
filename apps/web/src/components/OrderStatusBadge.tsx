import { Badge } from './Badge'

const statuses = {
    REQUESTED: { label: 'Requested', variant: 'neutral' },
    RECEIVED: { label: 'Received', variant: 'info' },
    PROCESSING: { label: 'Processing', variant: 'info' },
    READY: { label: 'Ready', variant: 'success' },
    DELIVERED: { label: 'Delivered', variant: 'success' },
    COLLECTED: { label: 'Collected', variant: 'success' },
    CANCELLED: { label: 'Cancelled', variant: 'danger' },
} as const

export function OrderStatusBadge({ status }: { status: string }) {
    const definition = statuses[status as keyof typeof statuses]

    return (
        <Badge variant={definition?.variant ?? 'neutral'}>
            {definition?.label ?? status.replaceAll('_', ' ')}
        </Badge>
    )
}