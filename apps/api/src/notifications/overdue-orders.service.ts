import {
    ForbiddenException,
    Injectable,
    Logger,
    OnModuleInit,
    OnModuleDestroy,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';

@Injectable()
export class OverdueOrdersService
    implements OnModuleInit, OnModuleDestroy {

    private readonly logger = new Logger(OverdueOrdersService.name);
    private timer?: ReturnType<typeof setInterval>;
    private running = false;

    constructor(private readonly prisma: PrismaService) { }

    onModuleInit() {
        this.timer = setInterval(() => {
            void this.scanOverdueOrders();
        }, 60_000);
    }

    onModuleDestroy() {
        if (this.timer) {
            clearInterval(this.timer);
        }
    }

    async scanOverdueOrders() {
        if (this.running) return;

        this.running = true;

        try {
            await this.prisma.$transaction(async (tx) => {
                const now = new Date();

                const admins = await tx.staff_user.findMany({
                    where: {
                        role: 'ADMIN',
                        is_active: true,
                    },
                    select: { id: true },
                });

                for (const admin of admins) {
                    const overdue = await tx.laundry_order.findMany({
                        where: {
                            status: {
                                in: [
                                    'RECEIVED',
                                    'PROCESSING',
                                    'READY',
                                ],
                            },
                            due_at: { lt: now },
                            notification: {
                                none: {
                                    event_name: 'ORDER_OVERDUE',
                                    channel: 'IN_APP',
                                    recipient: admin.id,
                                },
                            },
                        },
                        select: { id: true },
                        orderBy: { due_at: 'asc' },
                        take: 100,
                    });

                    if (!overdue.length) continue;

                    await tx.notification.createMany({
                        data: overdue.map((order) => ({
                            order_id: order.id,
                            event_name: 'ORDER_OVERDUE',
                            channel: 'IN_APP',
                            recipient: admin.id,
                            status: 'PENDING',
                        })),
                    });
                }
            }, {
                isolationLevel:
                    Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch {
            this.logger.warn(
                'Overdue order scan interrupted; will retry',
            );
        } finally {
            this.running = false;
        }
    }

    async listOverdue(actor: StaffPrincipal) {
        const staff = await this.prisma.staff_user.findUnique({
            where: { id: actor.id },
            select: {
                role: true,
                is_active: true,
            },
        });

        if (!staff?.is_active || staff.role !== 'ADMIN') {
            throw new ForbiddenException('Active Admin required');
        }

        const now = new Date();

        const orders = await this.prisma.laundry_order.findMany({
            where: {
                status: {
                    in: ['RECEIVED', 'PROCESSING', 'READY'],
                },
                due_at: { lt: now },
            },
            select: {
                id: true,
                order_ref: true,
                status: true,
                source: true,
                is_internal: true,
                received_at: true,
                due_at: true,
                processing_staff_id: true,
                intake_staff_id: true,
                customer: {
                    select: { customer_type: true },
                },
            },
            orderBy: { due_at: 'asc' },
        });

        return orders.map((order) => ({
            ...order,
            overdueHours: order.due_at
                ? Number((
                    (now.getTime() - order.due_at.getTime()) /
                    3_600_000
                ).toFixed(2))
                : 0,
        }));
    }
}