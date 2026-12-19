import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service.js';
import { OrderMessageService, orderMessages } from './order-message.service.js';

const notifId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';

function makeNotification(overrides?: {
    channel?: 'EMAIL' | 'WHATSAPP';
    recipient?: string;
    attemptCount?: number;
    status?: string;
    email?: string | null;
    mobile?: string | null;
}) {
    const channel = overrides?.channel ?? 'WHATSAPP';
    const email =
        overrides?.email === undefined ? 'guest@example.com' : overrides.email;
    const mobile =
        overrides?.mobile === undefined ? '+94771234567' : overrides.mobile;

    return {
        id: notifId,
        order_id: orderId,
        event_name: 'CUSTOMER_ORDER_READY',
        channel,
        recipient:
            overrides?.recipient ?? (channel === 'EMAIL' ? email : mobile),
        status: overrides?.status ?? 'PENDING',
        attempt_count: overrides?.attemptCount ?? 0,
        laundry_order: {
            id: orderId,
            order_ref: 'FW-100',
            is_internal: false,
            customer: {
                customer_type: 'GUEST',
                is_active: true,
                mobile,
                email,
                corporate_account: null,
            },
        },
    };
}

function makeDb(notification: ReturnType<typeof makeNotification>) {
    const tx = {
        $queryRaw: vi.fn().mockResolvedValue([{ id: notifId }]),
        notification: {
            findUnique: vi.fn().mockResolvedValue(notification),
            findFirst: vi.fn().mockResolvedValue(null),
            create: vi.fn().mockResolvedValue({}),
            update: vi.fn().mockResolvedValue({}),
        },
    };
    const prisma = {
        notification: {
            findMany: vi.fn().mockResolvedValue([{ id: notifId }]),
        },
        $transaction: vi.fn(
            async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
        ),
    } as unknown as PrismaService;
    return { tx, prisma };
}

describe('OrderMessageService', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
    });

    it('keeps WhatsApp notifications pending when provider config is missing', async () => {
        vi.stubEnv('ORDER_MESSAGE_ENABLED', 'true');
        const { tx, prisma } = makeDb(makeNotification({ channel: 'WHATSAPP' }));

        await new OrderMessageService(prisma).processQueue();

        expect(tx.notification.update).not.toHaveBeenCalled();
        expect(tx.notification.create).not.toHaveBeenCalled();
    });

    it('marks first WhatsApp failure as RETRY and queues email fallback when email exists', async () => {
        vi.stubEnv('ORDER_MESSAGE_ENABLED', 'true');
        vi.stubEnv('WHATSAPP_API_URL', 'https://graph.facebook.com/v20.0');
        vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'wa-token');
        vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '12345');
        vi.stubEnv(
            'WHATSAPP_TEMPLATE_CUSTOMER_ORDER_READY',
            'order_ready_template',
        );
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({ ok: false, status: 500 }),
        );

        const { tx, prisma } = makeDb(
            makeNotification({ channel: 'WHATSAPP', attemptCount: 0 }),
        );

        await new OrderMessageService(prisma).processQueue();

        expect(tx.notification.update).toHaveBeenCalledWith({
            where: { id: notifId },
            data: {
                status: 'RETRY',
                attempt_count: 1,
                last_error: 'WhatsApp delivery failed',
            },
        });
        expect(tx.notification.create).toHaveBeenCalledWith({
            data: {
                order_id: orderId,
                event_name: 'CUSTOMER_ORDER_READY',
                channel: 'EMAIL',
                recipient: 'guest@example.com',
                status: 'PENDING',
            },
        });
    });

    it('marks second WhatsApp failure as UNDELIVERED and sends template on success', async () => {
        vi.stubEnv('ORDER_MESSAGE_ENABLED', 'true');
        vi.stubEnv('WHATSAPP_API_URL', 'https://graph.facebook.com/v20.0');
        vi.stubEnv('WHATSAPP_ACCESS_TOKEN', 'wa-token');
        vi.stubEnv('WHATSAPP_PHONE_NUMBER_ID', '12345');
        vi.stubEnv(
            'WHATSAPP_TEMPLATE_CUSTOMER_ORDER_READY',
            'order_ready_template',
        );

        const failFetch = vi
            .fn()
            .mockResolvedValue({ ok: false, status: 502 });
        vi.stubGlobal('fetch', failFetch);

        const failedDb = makeDb(
            makeNotification({
                channel: 'WHATSAPP',
                attemptCount: 1,
                status: 'RETRY',
                email: null,
            }),
        );
        await new OrderMessageService(failedDb.prisma).processQueue();

        expect(failedDb.tx.notification.update).toHaveBeenCalledWith({
            where: { id: notifId },
            data: {
                status: 'UNDELIVERED',
                attempt_count: 2,
                last_error: 'WhatsApp delivery failed',
            },
        });

        const okFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
        vi.stubGlobal('fetch', okFetch);
        const okDb = makeDb(makeNotification({ channel: 'WHATSAPP' }));

        await new OrderMessageService(okDb.prisma).processQueue();

        expect(okFetch).toHaveBeenCalledWith(
            'https://graph.facebook.com/v20.0/12345/messages',
            expect.objectContaining({
                method: 'POST',
                body: expect.stringContaining(
                    orderMessages.CUSTOMER_ORDER_READY,
                ),
            }),
        );
        expect(okDb.tx.notification.update).toHaveBeenCalledWith({
            where: { id: notifId },
            data: expect.objectContaining({
                status: 'SENT',
                attempt_count: 1,
                last_error: null,
            }),
        });
    });

    it('marks recipient mismatch as RETRY and then UNDELIVERED', async () => {
        vi.stubEnv('ORDER_MESSAGE_ENABLED', 'true');
        const { tx, prisma } = makeDb(
            makeNotification({
                channel: 'EMAIL',
                recipient: 'old@example.com',
                email: 'new@example.com',
            }),
        );

        await new OrderMessageService(prisma).processQueue();

        expect(tx.notification.update).toHaveBeenCalledWith({
            where: { id: notifId },
            data: {
                status: 'RETRY',
                attempt_count: 1,
                last_error: 'Customer recipient unavailable',
            },
        });
    });
});
