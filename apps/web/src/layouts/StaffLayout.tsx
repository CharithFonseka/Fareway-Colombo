import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { canAccessModule, roleNavigation, staffModules } from '../auth/navigation'
import { roleLabels } from '../auth/types'
import logo from '../assets/fairway-logo.png'

function staffPath(path: string) {
    return path ? '/staff/' + path : '/staff'
}

export function StaffLayout() {
    const { state, signOut } = useAuth()
    const { pathname } = useLocation()

    if (state.status !== 'signed-in') return null

    const { user } = state
    const allowedModules = staffModules.filter(module => canAccessModule(user, module))
    const groups = roleNavigation[user.role].map(group => ({
        ...group,
        paths: group.paths.filter(path =>
            path === '' || allowedModules.some(module => module.path === path),
        ),
    })).filter(group => group.paths.length > 0)

    function isCurrent(path: string) {
        const destination = staffPath(path)
        return pathname === destination || (path !== '' && pathname.startsWith(destination + '/'))
    }

    const currentGroup = groups.find(group => group.paths.some(isCurrent))
    const today = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Colombo',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    }).format(new Date())

    return (
        <div className="staff-shell">
            <aside className="staff-sidebar">
                <Link to="/staff" className="staff-brand brand-lockup">
                    <img src={logo} alt="" className="brand-logo" />
                    <div className="brand-text">
                        <strong>Fairway Laundry</strong>
                        <span>{roleLabels[user.role]} workspace</span>
                    </div>
                </Link>

                <nav className="staff-navigation" aria-label="Staff navigation">
                    {groups.map(group => (
                        <Link
                            key={group.label}
                            to={staffPath(group.paths[0])}
                            className={group === currentGroup ? 'staff-nav-link active' : 'staff-nav-link'}
                            aria-current={isCurrent(group.paths[0]) ? 'page' : undefined}
                        >
                            <span aria-hidden="true">{group.icon}</span>
                            {group.label}
                        </Link>
                    ))}
                </nav>

                {currentGroup && currentGroup.paths.length > 1 && (
                    <nav className="staff-subnav" aria-label={currentGroup.label + ' pages'}>
                        <span>{currentGroup.label}</span>
                        {currentGroup.paths.map(path => (
                            <NavLink key={path} to={staffPath(path)} end={path === ''}>
                                {path === ''
                                    ? user.role === 'ADMIN' ? 'Dashboard' : 'Workspace'
                                    : allowedModules.find(module => module.path === path)?.title}
                            </NavLink>
                        ))}
                    </nav>
                )}

                <div className="staff-sidebar-footer">
                    <NavLink to="/staff/account">My account</NavLink>
                    <button type="button" onClick={signOut}>Sign out</button>
                </div>
            </aside>

            <div className="staff-main">
                <header className="staff-topbar">
                    <strong className="staff-property">Fairway Colombo</strong>
                    <div className="staff-topbar-right">
                        <span className="staff-date">{today}</span>
                        <Link to="/staff/account" className="staff-account-link">
                            <span className="staff-avatar" aria-hidden="true">
                                {user.displayName.slice(0, 1).toUpperCase()}
                            </span>
                            <div className="staff-profile">
                                <strong>{user.displayName}</strong>
                                <span>{roleLabels[user.role]}</span>
                            </div>
                        </Link>
                    </div>
                </header>
                <main className="staff-content">
                    <Outlet />
                </main>
            </div>
        </div>
    )
}
