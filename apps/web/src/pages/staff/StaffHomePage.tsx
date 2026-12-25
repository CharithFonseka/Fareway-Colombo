import { Link } from 'react-router-dom'

import { useAuth } from '../../auth/AuthProvider'
import { roleLabels } from '../../auth/types'
import {
    canAccessModule,
    staffModules,
} from '../../auth/navigation'
import { Card } from '../../components/Card'
import { Dashboard } from './Operations'
import { CounterQueuePage } from './CounterQueuePage'
import { lazy, Suspense } from 'react'

const ProcessingQueue=lazy(()=>import('./ProcessingPage').then(module=>({default:module.ProcessingQueue})))

export function StaffHomePage() {
    const { state } = useAuth()

    if (state.status !== 'signed-in') {
        return null
    }

    const { user } = state
    if (user.role === 'ADMIN') return <Dashboard />
    if (user.role === 'CASHIER') return <CounterQueuePage />
    if (user.role === 'ROOM_BOY') return <CounterQueuePage roomBoy />
    if (user.role === 'LAUNDRY_STAFF') return <Suspense fallback={<p role="status">Loading assigned work…</p>}><ProcessingQueue /></Suspense>

    const modules = staffModules.filter((module) =>
        canAccessModule(user, module),
    )

    return (
        <>
            <section className="workspace-heading">
                <h1>Welcome, {user.displayName}</h1>
                <p>{roleLabels[user.role]} Workspace</p>
            </section>

            <div className="workspace-grid">
                {modules.map((module) => (
                    <Card
                        key={module.path}
                        title={module.title}
                    >
                        <Link
                            to={`/staff/${module.path}`}
                            className="button button--secondary"
                        >
                            Open Module
                        </Link>
                    </Card>
                ))}
            </div>
        </>
    )
}
