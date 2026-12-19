import {
    Injectable,
    Logger,
    OnModuleDestroy,
    OnModuleInit,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import nodemailer from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';

@Injectable()
export class InvoiceEmailService
    implements OnModuleInit, OnModuleDestroy {

    private readonly logger = new Logger(InvoiceEmailService.name);
    private timer?: ReturnType<typeof setInterval>;
    private running = false;

    constructor(private readonly prisma: PrismaService) { }

    onModuleInit() {
        if (process.env.INVOICE_EMAIL_ENABLED !== 'true') {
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

    private configuration() {
        const secret = process.env.CORPORATE_INVOICE_LINK_SECRET;
        const viewUrl = process.env.CORPORATE_INVOICE_VIEW_URL;
        const ttlHours = Number(
            process.env.CORPORATE_INVOICE_LINK_TTL_HOURS,
        );

        if (
            !secret ||
            secret.length < 32 ||
            !viewUrl ||
            !Number.isSafeInteger(ttlHours) ||
            ttlHours <= 0 ||
            !process.env.SMTP_HOST ||
            !process.env.SMTP_USER ||
            !process.env.SMTP_PASSWORD ||
            !process.env.SMTP_FROM
        ) {
            throw new Error('Invoice email configuration incomplete');
        }

        const url = new URL(viewUrl);

        if (url.protocol !== 'https:') {
            throw new Error('Invoice view URL must use HTTPS');
        }

        return {
            secret,
            viewUrl,
            ttlHours,
        };
    }

    async processQueue() {
        if (
            this.running ||
            process.env.INVOICE_EMAIL_ENABLED !== 'true'
        ) {
            return;
        }

        this.running = true;

        try {
            const config = this.configuration();

            const transporter = nodemailer.createTransport({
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

            const pending = await this.prisma.notification.findMany({
                where: {
                    channel: 'EMAIL',
                    event_name: 'CORPORATE_INVOICE_EMAIL',
                    status: { in: ['PENDING', 'RETRY'] },
                },
                select: { id: true },
                orderBy: { created_at: 'asc' },
                take: 10,
            });

            for (const entry of pending) {
                try {
                    const delivery = await this.prisma.$transaction(
                        async (tx) => {
                            const locked = await tx.$queryRaw<
                                { id: string }[]
                            >`
                                SELECT id
                                FROM notification
                                WHERE id = ${entry.id}::uuid
                                FOR UPDATE SKIP LOCKED
                            `;

                            if (!locked.length) return null;

                            const notification =
                                await tx.notification.findUnique({
                                    where: { id: entry.id },
                                    include: {
                                        invoice: {
                                            include: {
                                                customer: {
                                                    include: {
                                                        corporate_account: true,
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
                                )
                            ) {
                                return null;
                            }

                            const invoice = notification.invoice;
                            const account =
                                invoice?.customer.corporate_account;

                            if (
                                !invoice ||
                                invoice.invoice_type !== 'CORPORATE' ||
                                !invoice.customer.is_active ||
                                !account?.is_active ||
                                notification.recipient !==
                                account.registered_email
                            ) {
                                const attempts =
                                    notification.attempt_count + 1;

                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        attempt_count: attempts,
                                        status: attempts >= 2
                                            ? 'UNDELIVERED'
                                            : 'RETRY',
                                        last_error:
                                            'Corporate recipient unavailable',
                                    },
                                });

                                return null;
                            }

                            let expiresAt =
                                invoice.access_expires_at;

                            if (!expiresAt || expiresAt <= new Date()) {
                                expiresAt = new Date(
                                    Date.now() +
                                    config.ttlHours * 3_600_000,
                                );
                            }

                            const token = createHmac(
                                'sha256',
                                config.secret,
                            )
                                .update(JSON.stringify([
                                    invoice.id,
                                    account.registered_email,
                                    expiresAt.toISOString(),
                                ]))
                                .digest('base64url');

                            const tokenHash = hashQrToken(token);

                            await tx.invoice.update({
                                where: { id: invoice.id },
                                data: {
                                    access_token_hash: tokenHash,
                                    access_expires_at: expiresAt,
                                },
                            });

                            const link = new URL(config.viewUrl);
                            link.hash = `token=${token}`;

                            return {
                                invoiceId: invoice.id,
                                invoiceNo: invoice.invoice_no,
                                recipient: account.registered_email,
                                tokenHash,
                                link: link.toString(),
                            };
                        },
                    );

                    if (!delivery) continue;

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
                                });

                            if (
                                !notification ||
                                !['PENDING', 'RETRY'].includes(
                                    notification.status,
                                )
                            ) {
                                return;
                            }

                            const invoice =
                                await tx.invoice.findUnique({
                                    where: {
                                        id: delivery.invoiceId,
                                    },
                                    select: {
                                        access_token_hash: true,
                                        access_expires_at: true,
                                        customer: {
                                            select: {
                                                is_active: true,
                                                corporate_account: {
                                                    select: {
                                                        is_active: true,
                                                        registered_email: true,
                                                    },
                                                },
                                            },
                                        },
                                    },
                                });

                            const account =
                                invoice?.customer.corporate_account;

                            if (
                                !invoice?.customer.is_active ||
                                !account?.is_active ||
                                account.registered_email !==
                                delivery.recipient ||
                                invoice.access_token_hash !==
                                delivery.tokenHash ||
                                !invoice.access_expires_at ||
                                invoice.access_expires_at <= new Date()
                            ) {
                                return;
                            }

                            const attempts =
                                notification.attempt_count + 1;

                            try {
                                const result =
                                    await transporter.sendMail({
                                        from: process.env.SMTP_FROM,
                                        to: delivery.recipient,
                                        subject:
                                            `Fareway Laundry Invoice ${delivery.invoiceNo}`,
                                        text: [
                                            'Your laundry invoice is available.',
                                            '',
                                            delivery.link,
                                            '',
                                            'Use this secure link to view your invoice.',
                                        ].join('\n'),
                                    });

                                if (result.accepted.length === 0) {
                                    throw new Error('Email not accepted');
                                }
                            } catch {
                                await tx.notification.update({
                                    where: { id: entry.id },
                                    data: {
                                        status: attempts >= 2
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
                        `Email queue processing interrupted: ${entry.id}`,
                    );
                }
            }
        } catch {
            this.logger.warn(
                'Invoice email worker unavailable',
            );
        } finally {
            this.running = false;
        }
    }
}