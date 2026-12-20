import type {
    PermissionCode,
    StaffProfile,
    StaffRole,
} from './types'

export interface StaffModule {
    path: string
    title: string
    roles: readonly StaffRole[]
    permission?: PermissionCode
}

export const staffModules: StaffModule[] = [
    { path: 'orders', title: 'Orders', roles: ['ADMIN'] },
    {
        path: 'team',
        title: 'Staff Management',
        roles: ['ADMIN'],
    },
    {
        path: 'catalog',
        title: 'Catalog & Pricing',
        roles: ['ADMIN'],
    },
    {
        path: 'hotel',
        title: 'Hotel Management',
        roles: ['ADMIN'],
    },
    {
        path: 'corporate',
        title: 'Corporate Accounts',
        roles: ['ADMIN'],
    },
    {
        path: 'qr',
        title: 'QR Management',
        roles: ['ADMIN'],
        permission: 'MANAGE_QR',
    },
    {
        path: 'intake',
        title: 'Order Intake',
        roles: ['ROOM_BOY', 'CASHIER'],
    },
    {
        path: 'internal',
        title: 'Internal Laundry',
        roles: ['CASHIER'],
    },
    {
        path: 'processing',
        title: 'Laundry Processing',
        roles: ['ADMIN', 'LAUNDRY_STAFF'],
    },
    {
        path: 'handoff',
        title: 'Delivery & Collection',
        roles: ['ROOM_BOY', 'CASHIER'],
    },
    {
        path: 'billing',
        title: 'Billing & Payments',
        roles: ['ADMIN', 'CASHIER'],
    },
    {
        path: 'day-end',
        title: 'Day-end Closing',
        roles: ['ADMIN'],
        permission: 'CLOSE_DAY',
    },
    {
        path: 'reports',
        title: 'Reports',
        roles: ['ADMIN'],
    },
    {
        path: 'notifications',
        title: 'Notifications',
        roles: [
            'ADMIN',
            'ROOM_BOY',
            'CASHIER',
            'LAUNDRY_STAFF',
        ],
    },
]

export function canAccessModule(
    user: StaffProfile,
    module: StaffModule,
): boolean {
    return (
        module.roles.includes(user.role) &&
        (
            !module.permission ||
            user.permissions.includes(module.permission)
        )
    )
}
