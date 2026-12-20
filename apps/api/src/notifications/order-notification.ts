import type { Prisma } from '../generated/prisma/client.js';

export type CustomerOrderEvent =
    | 'RECEIVED'
    | 'PROCESSING'
    | 'READY'
    | 'DELIVERED'
    | 'COLLECTED'
    | 'CANCELLED'
    | 'INVOICE_GENERATED'
    | 'TRACKING_LINK';

export async function queueCustomerOrderNotification(
    tx: Prisma.TransactionClient,
    orderId: string,
    event: CustomerOrderEvent,
) {
    const order = await tx.laundry_order.findUnique({
        where: { id: orderId },
        select: {
            is_internal: true,
            customer: {
                select: {
                    customer_type: true,
                    is_active: true,
                    mobile: true,
                    email: true,
                    notification_channel: true,
                    corporate_account: {
                        select: {
                            registered_email: true,
                            is_active: true,
                        },
                    },
                },
            },
        },
    });

    if (
        !order ||
        order.is_internal ||
        !order.customer?.is_active
    ) {
        return;
    }

    const customer = order.customer;
    let channel: 'EMAIL' | 'WHATSAPP';
    let recipient: string;

    if (customer.customer_type === 'CORPORATE') {
        if (!customer.corporate_account?.is_active) return;

        if (customer.notification_channel === 'WHATSAPP' && /^\+[1-9]\d{7,14}$/.test(customer.mobile ?? '')) {
            channel = 'WHATSAPP'; recipient = customer.mobile!;
        } else { channel = 'EMAIL'; recipient = customer.corporate_account.registered_email; }
    } else {
        const validMobile =
            customer.mobile &&
            /^\+[1-9]\d{7,14}$/.test(customer.mobile);

        if (
            customer.notification_channel === 'WHATSAPP' &&
            validMobile
        ) {
            channel = 'WHATSAPP';
            recipient = customer.mobile!;
        } else if (customer.email) {
            channel = 'EMAIL';
            recipient = customer.email;
        } else if (validMobile) {
            channel = 'WHATSAPP';
            recipient = customer.mobile!;
        } else {
            return;
        }
    }

    const eventName = `CUSTOMER_ORDER_${event}`;

    const existing = await tx.notification.findFirst({
        where: {
            order_id: orderId,
            event_name: eventName,
            channel,
        },
        select: { id: true },
    });

    if (existing) return;

    await tx.notification.create({
        data: {
            order_id: orderId,
            event_name: eventName,
            channel,
            recipient,
            status: 'PENDING',
        },
    });
}
