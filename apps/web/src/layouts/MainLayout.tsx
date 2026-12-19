import { Link, Outlet } from 'react-router-dom'
import { ApiStatus } from '../components/ApiStatus'

export function MainLayout() {
    return (
        <div className="app-shell">
            <header className="header">
                <Link to="/" className="brand">
                    Fareway
                    <span>Laundry Management</span>
                </Link>

                <nav aria-label="Main navigation">
                    <Link
                        to="/staff/login"
                        className="button button--primary"
                    >
                        Staff Login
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
