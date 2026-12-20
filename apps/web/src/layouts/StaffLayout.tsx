import { Link, NavLink, Outlet } from 'react-router-dom'

import { useAuth } from '../auth/AuthProvider'
import {
    canAccessModule,
    staffModules,
} from '../auth/navigation'
import { roleLabels } from '../auth/types'
import { Button } from '../components/Button'

export function StaffLayout() {
    const { state, signOut } = useAuth()

    if (state.status !== 'signed-in') {
        return null
    }

    const { user } = state

    const modules = staffModules.filter((module) =>
        canAccessModule(user, module),
    )

    return (
        <div className="staff-shell">
            <aside className="staff-sidebar">
                <Link to="/staff" className="staff-brand">
                    Fareway
                    <span>Laundry Management</span>
                </Link>

                <nav
                    className="staff-navigation"
                    aria-label="Staff navigation"
                >
                    <NavLink to="/staff" end>
                        Dashboard
                    </NavLink>

                    {modules.map((module) => (
                        <NavLink
                            key={module.path}
                            to={`/staff/${module.path}`}
                        >
                            {module.title}
                        </NavLink>
                    ))}
                </nav>
            </aside>

            <div className="staff-main">
                <header className="staff-topbar">
                    <div className="staff-profile">
                        <strong>{user.displayName}</strong>
                        <span>{roleLabels[user.role]}</span>
                    </div>

                    <Button
                        variant="secondary"
                        onClick={() => signOut()}
                    >
                        Sign Out
                    </Button>
                </header>

                <main className="staff-content">
                    <Outlet />
                </main>
            </div>
        </div>
    )
}
