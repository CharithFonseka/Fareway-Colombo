import type { Prisma } from '../generated/prisma/client.js';

type OrderChannel = {
    source: string;
    guest_stay_id: string | null;
    is_internal: boolean;
    qr_code?: { qr_kind: string } | null;
    customer?: { customer_type: string } | null;
};

export function isSupportedOrder(order: OrderChannel): boolean {
    if (order.source !== 'QR' && order.source !== 'STAFF') return false;
    if (order.is_internal)
        return order.source === 'STAFF' && !order.guest_stay_id;
    if (order.guest_stay_id)
        return !order.customer || order.customer.customer_type === 'GUEST';
    const type = order.customer?.customer_type;
    return (
        (type === 'WALK_IN' || type === 'CORPORATE') &&
        (order.source === 'STAFF' || order.qr_code?.qr_kind === 'COUNTER')
    );
}

export const supportedOrderWhere: Prisma.laundry_orderWhereInput[] = [
    {
        source: { in: ['QR', 'STAFF'] },
        guest_stay_id: { not: null },
        is_internal: false,
    },
    { source: 'STAFF', is_internal: true, guest_stay_id: null },
    {
        source: 'QR',
        guest_stay_id: null,
        is_internal: false,
        qr_code: { is: { qr_kind: 'COUNTER' } },
        customer: { is: { customer_type: { in: ['WALK_IN', 'CORPORATE'] } } },
    },
    {
        source: 'STAFF',
        guest_stay_id: null,
        is_internal: false,
        customer: { is: { customer_type: { in: ['WALK_IN', 'CORPORATE'] } } },
    },
];
