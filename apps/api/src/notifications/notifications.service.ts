import {
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';

@Injectable()
export class NotificationsService {
    constructor(private readonly prisma: PrismaService) { }

    async list(actor: StaffPrincipal) {
        const staff = await this.prisma.staff_user.findUnique({
            where: { id: actor.id },
            select: { is_active: true },
        });

        if (!staff?.is_active) {
            throw new ForbiddenException('Active staff required');
        }

        return this.prisma.notification.findMany({
            where: {
                recipient: actor.id,
                channel: 'IN_APP',
                status: { in: ['PENDING', 'SENT'] },
            },
            select: {
                id: true,
                order_id: true,
                invoice_id: true,
                event_name: true,
                status: true,
                created_at: true,
                sent_at: true,
            },
            orderBy: { created_at: 'desc' },
            take: 100,
        });
    }

    async acknowledge(
        actor: StaffPrincipal,
        notificationId: string,
    ) {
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
                throw new NotFoundException(
                    'Notification not found',
                );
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