import {
    Injectable,
    Logger,
    OnModuleDestroy,
    OnModuleInit,
} from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { trackingLink } from './tracking-link.js';

export const orderMessages = {
    CUSTOMER_ORDER_RECEIVED:
        'Your laundry items have been received and verified.',
    CUSTOMER_ORDER_PROCESSING:
        'Your laundry is now being processed.',
    CUSTOMER_ORDER_READY:
        'Your laundry is ready for delivery or collection.',
    CUSTOMER_ORDER_DELIVERED:
        'Your laundry has been delivered.',
    CUSTOMER_ORDER_COLLECTED:
        'Your laundry has been collected.',
    CUSTOMER_ORDER_CANCELLED: 'Your laundry request has been cancelled.',
    CUSTOMER_ORDER_INVOICE_GENERATED: 'Your laundry invoice has been generated.',
    CUSTOMER_ORDER_TRACKING_LINK: 'Track your laundry order using this link:',
} as const;

type OrderMessageEvent = keyof typeof orderMessages;

function isOrderMessageEvent(value: string): value is OrderMessageEvent {
    return Object.hasOwn(orderMessages, value);
}

@Injectable()
export class OrderMessageService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger(OrderMessageService.name);
    private timer?: ReturnType<typeof setInterval>;
    private running = false;

    constructor(private readonly prisma: PrismaService) { }

    onModuleInit() {
        if (process.env.ORDER_MESSAGE_ENABLED !== 'true') {
            return;
        }

        this.timer = setInterval(() => {
            void this.processQueue();
        }, 60_000);
    }

    onModuleDestroy() {
        if (this.timer) {
            clearInterval(this.timer);
        }
    }

    private smtpTransporter() {
        if (
            !process.env.SMTP_HOST ||
            !process.env.SMTP_USER ||
            !process.env.SMTP_PASSWORD ||
            !process.env.SMTP_FROM
        ) {
            return null;
        }

        return nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: Number(process.env.SMTP_PORT ?? 587),
            secure: process.env.SMTP_SECURE === 'true',
            requireTLS: process.env.SMTP_SECURE !== 'true',
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASSWORD,
            },
            connectionTimeout: 10_000,
            greetingTimeout: 10_000,
            socketTimeout: 15_000,
        });
    }

    private whatsAppConfig(eventName: OrderMessageEvent) {
        const apiUrl = process.env.WHATSAPP_API_URL;
        const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
        const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
        const templateName = process.env[`WHATSAPP_TEMPLATE_${eventName}`];

        if (!apiUrl || !accessToken || !phoneNumberId || !templateName) {
            return null;
        }

        return {
            apiUrl: apiUrl.replace(/\/+$/, ''),
            accessToken,
            phoneNumberId,
            templateName,
            languageCode: process.env.WHATSAPP_TEMPLATE_LANGUAGE ?? 'en',
        };
    }

    private verifyRecipient(
        notification: {
            channel: string;
            recipient: string;
            laundry_order: {
                is_internal: boolean;
                customer: {
                    customer_type: string;
                    is_active: boolean;
                    mobile: string | null;
                    email: string | null;
                    corporate_account: {
                        is_active: boolean;
                        registered_email: string;
                    } | null;
                } | null;
            } | null;
        },
    ): { valid: true; fallbackEmail: string | null } | { valid: false } {
        const order = notification.laundry_order;
        const customer = order?.customer;

        if (!order || order.is_internal || !customer?.is_active) {
            return { valid: false };
        }

        if (notification.channel === 'EMAIL') {
            if (customer.customer_type === 'CORPORATE') {
                const account = customer.corporate_account;
                if (
                    !account?.is_active ||
                    account.registered_email !== notification.recipient
                ) {
                    return { valid: false };
                }
                return { valid: true, fallbackEmail: null };
            }

            if (!customer.email || customer.email !== notification.recipient) {
                return { valid: false };
            }
            return { valid: true, fallbackEmail: null };
        }

        if (notification.channel === 'WHATSAPP') {
            if (
                (customer.customer_type === 'CORPORATE' && !customer.corporate_account?.is_active) ||
                !customer.mobile ||
                !/^\+[1-9]\d{7,14}$/.test(customer.mobile) ||
                customer.mobile !== notification.recipient
            ) {
                return { valid: false };
            }
            return { valid: true, fallbackEmail: customer.customer_type === 'CORPORATE' ? customer.corporate_account?.registered_email ?? null : customer.email ?? null };
        }

        return { valid: false };
    }

    private async queueEmailFallback(
        tx: Prisma.TransactionClient,
        orderId: string,
        eventName: OrderMessageEvent,
        email: string,
    ) {
        const existing = await tx.notification.findFirst({
            where: {
                order_id: orderId,
                event_name: eventName,
                channel: 'EMAIL',
            },
            select: { id: true },
        });

        if (existing) return;

        await tx.notification.create({
            data: {
                order_id: orderId,
                event_name: eventName,
                channel: 'EMAIL',
                recipient: email,
                status: 'PENDING',
            },
        });
    }

    async processQueue() {
        if (
            this.running ||
            process.env.ORDER_MESSAGE_ENABLED !== 'true'
        ) {
            return;
        }

        this.running = true;

        try {
            const pending = await this.prisma.notification.findMany({
                where: {
                    event_name: { in: Object.keys(orderMessages) },
                    channel: { in: ['EMAIL', 'WHATSAPP'] },
                    status: { in: ['PENDING', 'RETRY'] },
                },
                select: { id: true },
                orderBy: { created_at: 'asc' },
                take: 10,
            });

            for (const entry of pending) {
                try {
                    await this.prisma.$transaction(
                        async (tx) => {
                            const locked = await tx.$queryRaw<
                                { id: string }[]
                            >`
                                SELECT id
                                FROM notification
                                WHERE id = ${entry.id}::uuid
                                FOR UPDATE SKIP LOCKED
                            `;

                            if (!locked.length) return;

                            const notification =
                                await tx.notification.findUnique({
                                    where: { id: entry.id },
                                    include: {
                                        laundry_order: {
                                            select: {
                                                id: true,
                                                order_ref: true,
                                                tracking_token_hash: true,
                                                is_internal: true,
                                                customer: {
                                                    select: {
                                                        customer_type: true,
                                                        is_active: true,
                                                        mobile: true,
                                                        email: true,
                                                        corporate_account: {
                                                            select: {
                                                                is_active: true,
                                                                registered_email: true,
                                                            },
                                                        },
                                                    },
                                                },
                                            },
                                        },
                                    },
                                });

                            if (
                                !notification ||
                                !['PENDING', 'RETRY'].includes(
                                    notification.status,
                                ) ||
                                !isOrderMessageEvent(notification.event_name)
                            ) {
                                return;
                            }

                            const verified = this.verifyRecipient(notification);
                            const attempts = notification.attempt_count + 1;

                            if (!verified.valid || !notification.order_id) {
                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        attempt_count: attempts,
                                        status:
                                            attempts >= 2
                                                ? 'UNDELIVERED'
                                                : 'RETRY',
                                        last_error:
                                            'Customer recipient unavailable',
                                    },
                                });
                                return;
                            }

                            const orderRef =
                                notification.laundry_order!.order_ref;
                            let message: string = orderMessages[notification.event_name];
                            if (notification.event_name === 'CUSTOMER_ORDER_TRACKING_LINK') {
                                const link = trackingLink(orderRef, notification.laundry_order!.tracking_token_hash);
                                if (!link) {
                                    await tx.notification.update({ where: { id: entry.id }, data: { attempt_count: attempts, status: attempts >= 2 ? 'UNDELIVERED' : 'RETRY', last_error: 'Tracking link configuration unavailable' } });
                                    return;
                                }
                                message = `${message} ${link}`;
                            }

                            if (notification.channel === 'WHATSAPP') {
                                const wa = this.whatsAppConfig(
                                    notification.event_name,
                                );

                                // Keep WhatsApp notifications pending until
                                // Fareway provides its provider config and
                                // approved message templates.
                                if (!wa) {
                                    return;
                                }

                                try {
                                    const response = await fetch(
                                        `${wa.apiUrl}/${wa.phoneNumberId}/messages`,
                                        {
                                            method: 'POST',
                                            signal: AbortSignal.timeout(15_000),
                                            headers: {
                                                Authorization: `Bearer ${wa.accessToken}`,
                                                'Content-Type':
                                                    'application/json',
                                            },
                                            body: JSON.stringify({
                                                messaging_product: 'whatsapp',
                                                to: notification.recipient,
                                                type: 'template',
                                                template: {
                                                    name: wa.templateName,
                                                    language: {
                                                        code: wa.languageCode,
                                                    },
                                                    components: [
                                                        {
                                                            type: 'body',
                                                            parameters: [
                                                                {
                                                                    type: 'text',
                                                                    text: orderRef,
                                                                },
                                                                {
                                                                    type: 'text',
                                                                    text: message,
                                                                },
                                                            ],
                                                        },
                                                    ],
                                                },
                                            }),
                                        },
                                    );

                                    if (!response.ok) {
                                        throw new Error(
                                            `WhatsApp HTTP ${response.status}`,
                                        );
                                    }
                                } catch {
                                    await tx.notification.update({
                                        where: { id: entry.id },
                                        data: {
                                            status:
                                                attempts >= 2
                                                    ? 'UNDELIVERED'
                                                    : 'RETRY',
                                            attempt_count: attempts,
                                            last_error:
                                                'WhatsApp delivery failed',
                                        },
                                    });

                                    if (verified.fallbackEmail) {
                                        await this.queueEmailFallback(
                                            tx,
                                            notification.order_id,
                                            notification.event_name,
                                            verified.fallbackEmail,
                                        );
                                    }
                                    return;
                                }

                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        status: 'SENT',
                                        sent_at: new Date(),
                                        attempt_count: attempts,
                                        last_error: null,
                                    },
                                });
                                return;
                            }

                            const transporter = this.smtpTransporter();
                            if (!transporter) {
                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        status:
                                            attempts >= 2
                                                ? 'UNDELIVERED'
                                                : 'RETRY',
                                        attempt_count: attempts,
                                        last_error:
                                            'SMTP configuration incomplete',
                                    },
                                });
                                return;
                            }

                            try {
                                const result = await transporter.sendMail({
                                    from: process.env.SMTP_FROM,
                                    to: notification.recipient,
                                    subject: `Fareway Laundry Order ${orderRef}`,
                                    text: `${message}\n\nOrder reference: ${orderRef}`,
                                });

                                if (result.accepted.length === 0) {
                                    throw new Error('Email not accepted');
                                }
                            } catch {
                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        status:
                                            attempts >= 2
                                                ? 'UNDELIVERED'
                                                : 'RETRY',
                                        attempt_count: attempts,
                                        last_error: 'SMTP delivery failed',
                                    },
                                });
                                return;
                            }

                            await tx.notification.update({
                                where: { id: entry.id },
                                data: {
                                    status: 'SENT',
                                    sent_at: new Date(),
                                    attempt_count: attempts,
                                    last_error: null,
                                },
                            });
                        },
                        { timeout: 60_000 },
                    );
                } catch {
                    this.logger.warn(
                        `Order message processing interrupted: ${entry.id}`,
                    );
                }
            }
        } catch {
            this.logger.warn('Order message worker unavailable');
        } finally {
            this.running = false;
        }
    }
}
