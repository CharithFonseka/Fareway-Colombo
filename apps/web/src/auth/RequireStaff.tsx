import type { ReactNode } from 'react'
import { Link, Navigate, Outlet } from 'react-router-dom'

import { Button } from '../components/Button'
import { Card } from '../components/Card'
import { useAuth } from './AuthProvider'
import {
    canAccessModule,
    type StaffModule,
} from './navigation'

export function SessionStatus() {
    const { state, retry, signOut } = useAuth()

    return (
        <div className="centered-page">
            <Card title="Staff Session">
                {state.status === 'checking' && (
                    <p role="status">
                        Verifying your session...
                    </p>
                )}

                {state.status === 'unavailable' && (
                    <>
                        <p role="alert">
                            The server is currently unavailable.
                        </p>

                        <div className="action-group">
                            <Button onClick={retry}>
                                Retry
                            </Button>

                            <Button
                                variant="secondary"
                                onClick={() => signOut()}
                            >
                                Sign Out
                            </Button>
                        </div>
                    </>
                )}
            </Card>
        </div>
    )
}

export function RequireStaff() {
    const { state } = useAuth()

    if (state.status === 'signed-out') {
        return <Navigate to="/staff/login" replace />
    }

    if (state.status !== 'signed-in') {
        return <SessionStatus />
    }

    return <Outlet />
}

export function RequireModule({
    module,
    children,
}: {
    module: StaffModule
    children: ReactNode
}) {
    const { state } = useAuth()

    if (state.status !== 'signed-in') {
        return <Navigate to="/staff/login" replace />
    }

    if (!canAccessModule(state.user, module)) {
        return (
            <Card title="Access Denied">
                <p>
                    Your account does not have permission
                    to access this module.
                </p>

                <Link
                    to="/staff"
                    className="button button--secondary"
                >
                    Return to Workspace
                </Link>
            </Card>
        )
    }

    return <>{children}</>
}
