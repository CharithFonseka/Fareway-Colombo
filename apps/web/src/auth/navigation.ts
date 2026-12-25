import type { PermissionCode, StaffProfile, StaffRole } from './types'

export interface StaffModule {
    path: string
    title: string
    roles: readonly StaffRole[]
    permission?: PermissionCode
}

export const staffModules: StaffModule[] = [
    { path: 'orders', title: 'Orders', roles: ['ADMIN'] },
    { path: 'approvals', title: 'Approval centre', roles: ['ADMIN'] },
    { path: 'hotel', title: 'Rooms & guest stays', roles: ['ADMIN'] },
    { path: 'qr', title: 'QR management', roles: ['ADMIN'] },
    { path: 'team', title: 'Staff accounts', roles: ['ADMIN'] },
    { path: 'customers', title: 'Customers', roles: ['ADMIN', 'CASHIER'] },
    { path: 'corporate', title: 'Corporate accounts', roles: ['ADMIN'] },
    { path: 'catalog', title: 'Item & service catalog', roles: ['ADMIN'] },
    { path: 'tiers', title: 'Service tiers', roles: ['ADMIN'] },
    { path: 'pricing', title: 'Pricing tables', roles: ['ADMIN'] },
    { path: 'billing-config', title: 'Billing configuration', roles: ['ADMIN'] },
    { path: 'corporate-billing', title: 'Corporate billing', roles: ['ADMIN'] },
    { path: 'billing', title: 'Financial records', roles: ['ADMIN', 'CASHIER'] },
    { path: 'folios', title: 'Guest folio posting', roles: ['ADMIN', 'CASHIER'] },
    { path: 'day-end', title: 'Day-end close', roles: ['ADMIN'] },
    { path: 'reports', title: 'Reports', roles: ['ADMIN'] },
    { path: 'audit', title: 'Audit', roles: ['ADMIN'] },
    { path: 'notification-delivery', title: 'Delivery monitor', roles: ['ADMIN'] },
    { path: 'intake', title: 'Orders', roles: ['CASHIER', 'ROOM_BOY'] },
    { path: 'new-order', title: 'New order', roles: ['CASHIER'] },
    { path: 'new-guest-request', title: 'New guest request', roles: ['ROOM_BOY'] },
    { path: 'internal', title: 'Internal laundry', roles: ['CASHIER'] },
    { path: 'handoff', title: 'Delivery & collection', roles: ['CASHIER', 'ROOM_BOY'] },
    { path: 'processing', title: 'Assigned work', roles: ['ADMIN', 'LAUNDRY_STAFF'] },
    { path: 'ready-staging', title: 'Ready staging', roles: ['LAUNDRY_STAFF'] },
    { path: 'notifications', title: 'Staff notifications', roles: ['ADMIN', 'CASHIER', 'ROOM_BOY', 'LAUNDRY_STAFF'] },
]

export function canAccessModule(user: StaffProfile, module: StaffModule): boolean {
    return module.roles.includes(user.role) &&
        (!module.permission || user.permissions.includes(module.permission))
}

interface NavigationGroup {
    label: string
    icon: string
    paths: string[]
}

export const roleNavigation: Record<StaffRole, NavigationGroup[]> = {
    ADMIN: [
        { label: 'Operations', icon: '▥', paths: ['', 'approvals'] },
        { label: 'Orders', icon: '▤', paths: ['orders'] },
        { label: 'Hotel & QR', icon: '▣', paths: ['hotel', 'qr'] },
        { label: 'Staff & customers', icon: '◉', paths: ['team', 'customers', 'corporate'] },
        { label: 'Catalog & pricing', icon: '▦', paths: ['catalog', 'tiers', 'pricing'] },
        { label: 'Billing & close', icon: '◷', paths: ['billing-config', 'corporate-billing', 'billing', 'folios', 'day-end'] },
        { label: 'Reports', icon: '▧', paths: ['reports'] },
        { label: 'Audit', icon: '≡', paths: ['audit'] },
        { label: 'Notifications', icon: '◇', paths: ['notification-delivery', 'notifications'] },
    ],
    CASHIER: [
        { label: 'Orders', icon: '▤', paths: ['', 'intake'] },
        { label: 'New order', icon: '⊞', paths: ['new-order', 'internal'] },
        { label: 'Ready queue', icon: '▣', paths: ['handoff'] },
        { label: 'Billing', icon: '◷', paths: ['billing', 'folios'] },
        { label: 'Customers', icon: '◉', paths: ['customers'] },
        { label: 'Notifications', icon: '◇', paths: ['notifications'] },
    ],
    LAUNDRY_STAFF: [
        { label: 'My work', icon: '▤', paths: ['', 'processing'] },
        { label: 'Ready staging', icon: '▣', paths: ['ready-staging'] },
        { label: 'Notifications', icon: '◇', paths: ['notifications'] },
    ],
    ROOM_BOY: [
        { label: 'Requests', icon: '▤', paths: ['', 'intake'] },
        { label: 'New request', icon: '⊞', paths: ['new-guest-request'] },
        { label: 'Delivery', icon: '▣', paths: ['handoff'] },
        { label: 'Notifications', icon: '◇', paths: ['notifications'] },
    ],
}
