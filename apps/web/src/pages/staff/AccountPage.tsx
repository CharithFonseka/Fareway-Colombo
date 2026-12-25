import { useAuth } from '../../auth/AuthProvider'
import { roleLabels, type PermissionCode } from '../../auth/types'
import { Badge } from '../../components/Badge'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DataTable } from '../../components/DataTable'

const permissions: ReadonlyArray<{ code: PermissionCode; label: string }> = [
    { code: 'EDIT_PRICES', label: 'Edit prices' },
    { code: 'APPLY_DISCOUNTS', label: 'Apply discounts' },
    { code: 'CLOSE_DAY', label: 'Close business day' },
    { code: 'ADJUST_INVOICES', label: 'Adjust invoices' },
    { code: 'APPROVE_HIGH_VALUE_ORDER', label: 'Approve high-value orders' },
    { code: 'MANAGE_QR', label: 'Manage QR codes' },
]

export function AccountPage() {
    const { state, signOut } = useAuth()
    if (state.status !== 'signed-in') return null
    const { user, session } = state
    const expires = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short',
    }).format(new Date(session.expiresAt))

    return (
        <>
            <header className="workspace-heading">
                <h1>My account</h1>
                <p>Manage your session</p>
            </header>
            <div className="account-grid">
                <div>
                    <section className="card">
                        <div className="account-identity">
                            <span className="staff-avatar account-avatar" aria-hidden="true">
                                {user.displayName.slice(0, 1).toUpperCase()}
                            </span>
                            <div>
                                <h2>{user.displayName}</h2>
                                <p>{roleLabels[user.role]} · Staff account</p>
                                <Badge variant="success">Active session</Badge>
                            </div>
                        </div>
                        <dl className="account-details">
                            <div><dt>Username</dt><dd>{user.username}</dd></div>
                            <div><dt>Session expires (Colombo)</dt><dd>{expires}</dd></div>
                        </dl>
                    </section>
                    <div className="account-actions">
                        <Button variant="secondary" onClick={signOut}>Sign out</Button>
                    </div>
                </div>
                <Card title="Permissions">
                    <DataTable caption="Current staff permission grants">
                        <thead><tr><th scope="col">Permission</th><th scope="col">Access</th></tr></thead>
                        <tbody>
                            {permissions.map(({ code, label }) => {
                                const allowed = user.permissions.includes(code)
                                return (
                                    <tr key={code}>
                                        <th scope="row" className="account-permission">{label}</th>
                                        <td><Badge variant={allowed ? 'success' : 'neutral'}>
                                            {allowed ? 'Allowed' : 'Unavailable'}
                                        </Badge></td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </DataTable>
                </Card>
            </div>
        </>
    )
}
