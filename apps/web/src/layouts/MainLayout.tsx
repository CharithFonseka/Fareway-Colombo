import { Link, Outlet } from 'react-router-dom'
import { ApiStatus } from '../components/ApiStatus'
import { useAuth } from '../auth/AuthProvider'

export function MainLayout() {
    const { state } = useAuth()

    const signedIn = state.status === 'signed-in'

    return (
        <div className="app-shell">
            <header className="header">
                <Link to="/" className="brand">
                    Fareway
                    <span>Laundry Management</span>
                </Link>

                <nav aria-label="Main navigation">
                    <Link
                        to={signedIn ? '/staff' : '/staff/login'}
                        className="button button--primary"
                    >
                        {signedIn
                            ? 'Staff Workspace'
                            : 'Staff Login'}
                    </Link>
                </nav>
            </header>

            <main className="main-content">
                <Outlet />
            </main>

            <footer className="footer">
                <span>Fareway Laundry Management System</span>
                <ApiStatus />
            </footer>
        </div>
    )
}