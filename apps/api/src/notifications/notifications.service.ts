import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type { Prisma } from '../generated/prisma/client.js';

const actionEvents = [
    'HIGH_VALUE_ORDER_APPROVAL_REQUESTED',
    'ORDER_OVERDUE',
    'ORDER_READY',
    'ORDER_REQUESTED',
    'STAFF_ASSISTED_ORDER_REQUESTED',
    'ORDER_ASSIGNED',
    'INTERNAL_ORDER_REQUESTED',
    'INTERNAL_ORDER_READY',
    'WALK_IN_ORDER_REQUESTED',
    'CORPORATE_ORDER_REQUESTED',
];

@Injectable()
export class NotificationsService {
    constructor(private readonly prisma: PrismaService) {}

    private async requireActive(actor: StaffPrincipal, db: Prisma.TransactionClient = this.prisma) {
        const staff = await db.staff_user.findUnique({
            where: { id: actor.id },
            select: { is_active: true },
        });

        if (!staff?.is_active) {
            throw new ForbiddenException('Active staff required');
        }
    }

    async list(
        actor: StaffPrincipal,
        query: {
            offset: number;
            limit: number;
            status?: 'PENDING' | 'SENT';
            actionNeeded?: 'true';
        } = { offset: 0, limit: 100 },
    ) {
        await this.requireActive(actor);

        return this.prisma.notification.findMany({
            where: {
                recipient: actor.id,
                channel: 'IN_APP',
                status:
                    query.actionNeeded || query.status === 'PENDING'
                        ? 'PENDING'
                        : (query.status ?? { in: ['PENDING', 'SENT'] }),
                ...(query.actionNeeded ? { event_name: { in: actionEvents } } : {}),
            },
            select: {
                id: true,
                order_id: true,
                invoice_id: true,
                event_name: true,
                status: true,
                created_at: true,
                sent_at: true,
                laundry_order: {
                    select: {
                        order_ref: true,
                        is_internal: true,
                        customer: { select: { customer_type: true } },
                        guest_stay_laundry_order_guest_stay_idToguest_stay: {
                            select: { room: { select: { room_no: true } } },
                        },
                    },
                },
                invoice: { select: { invoice_no: true, invoice_type: true } },
            },
            orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
            skip: query.offset,
            take: query.limit,
        });
    }

    async summary(actor: StaffPrincipal) {
        await this.requireActive(actor);
        const scope = { recipient: actor.id, channel: 'IN_APP' };
        const [unread, total, actionNeeded] = await Promise.all([
            this.prisma.notification.count({ where: { ...scope, status: 'PENDING' } }),
            this.prisma.notification.count({
                where: { ...scope, status: { in: ['PENDING', 'SENT'] } },
            }),
            this.prisma.notification.count({
                where: { ...scope, status: 'PENDING', event_name: { in: actionEvents } },
            }),
        ]);
        return { unread, total, actionNeeded };
    }

    async acknowledgeMany(actor: StaffPrincipal, ids: string[]) {
        return this.prisma.$transaction(async (tx) => {
            await this.requireActive(actor, tx);
            const uniqueIds = [...new Set(ids)];
            const scope = {
                id: { in: uniqueIds },
                recipient: actor.id,
                channel: 'IN_APP',
                status: { in: ['PENDING', 'SENT'] },
            };
            if ((await tx.notification.count({ where: scope })) !== uniqueIds.length)
                throw new NotFoundException('Notification not found');
            const updated = await tx.notification.updateMany({
                where: { ...scope, status: 'PENDING' },
                data: {
                    status: 'SENT',
                    sent_at: new Date(),
                    attempt_count: { increment: 1 },
                    last_error: null,
                },
            });
            return { acknowledged: updated.count };
        });
    }

    async acknowledge(actor: StaffPrincipal, notificationId: string) {
        return this.prisma.$transaction(async (tx) => {
            const staff = await tx.staff_user.findUnique({
                where: { id: actor.id },
                select: { is_active: true },
            });

            if (!staff?.is_active) {
                throw new ForbiddenException('Active staff required');
            }

            const notification = await tx.notification.findFirst({
                where: {
                    id: notificationId,
                    recipient: actor.id,
                    channel: 'IN_APP',
                    status: { in: ['PENDING', 'SENT'] },
                },
                select: { id: true, status: true },
            });

            if (!notification) {
                throw new NotFoundException('Notification not found');
            }

            if (notification.status === 'PENDING') {
                await tx.notification.updateMany({
                    where: {
                        id: notificationId,
                        recipient: actor.id,
                        channel: 'IN_APP',
                        status: 'PENDING',
                    },
                    data: {
                        status: 'SENT',
                        sent_at: new Date(),
                        attempt_count: { increment: 1 },
                        last_error: null,
                    },
                });
            }

            return {
                notificationId,
                status: 'SENT',
            };
        });
    }
}
