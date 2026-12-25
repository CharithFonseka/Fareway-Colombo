import type { ReactNode } from 'react'
import { Link, Navigate, Outlet } from 'react-router-dom'
import { Button } from '../components/Button'
import { FeedbackState } from '../components/FeedbackState'
import { useAuth } from './AuthProvider'
import { canAccessModule, type StaffModule } from './navigation'

export function SessionStatus() {
    const { state, retry, signOut } = useAuth()
    return (
        <div className="centered-page">
            {state.status === 'checking' && (
                <FeedbackState kind="loading" title="Verifying your session"
                    description="Please wait while your access is checked."
                    actions={<Button variant="secondary" disabled>Please wait</Button>} />
            )}
            {state.status === 'unavailable' && (
                <FeedbackState kind="offline" title="Connection lost"
                    description="The server is currently unavailable."
                    actions={<>
                        <Button onClick={retry}>Retry</Button>
                        <Button variant="secondary" onClick={signOut}>Sign out</Button>
                    </>} />
            )}
        </div>
    )
}

export function RequireStaff() {
    const { state } = useAuth()
    if (state.status === 'signed-out') return <Navigate to="/staff/login" replace />
    if (state.status !== 'signed-in') return <SessionStatus />
    return <Outlet />
}

export function RequireModule({ module, children }: { module: StaffModule; children: ReactNode }) {
    const { state } = useAuth()
    if (state.status !== 'signed-in') return <Navigate to="/staff/login" replace />
    if (!canAccessModule(state.user, module)) {
        return <FeedbackState kind="denied" title="Access denied"
            description="Your account does not have permission to access this module."
            actions={<Link to="/staff" className="button button--primary">Return to workspace</Link>} />
    }
    return <>{children}</>
}
