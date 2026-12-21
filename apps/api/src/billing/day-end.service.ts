import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { colomboBusinessDate } from './business-date.js';
import type {
    OpenDayInput,
    CloseDayInput,
} from './day-end.schemas.js';

@Injectable()
export class DayEndService {
    constructor(private readonly prisma: PrismaService) { }

    private async requireAdmin(
        tx: Prisma.TransactionClient,
        actorId: string,
    ) {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: {
                role: true,
                is_active: true,
            },
        });

        if (!staff?.is_active || staff.role !== 'ADMIN') {
            throw new ForbiddenException('Active Admin required');
        }
    }

    private async requirePermission(tx: Prisma.TransactionClient, actorId: string) {
        await this.requireAdmin(tx, actorId);

        const permission =
            await tx.staff_permission_grant.findFirst({
                where: {
                    staff_user_id: actorId,
                    permission_code: 'CLOSE_DAY',
                    revoked_at: null,
                },
            });

        if (!permission) {
            throw new ForbiddenException(
                'CLOSE_DAY permission required',
            );
        }
    }

    private async transaction<T>(
        work: (tx: Prisma.TransactionClient) => Promise<T>,
    ): Promise<T> {
        try {
            return await this.prisma.$transaction(work, {
                isolationLevel:
                    Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch (error) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                ['P2002', 'P2034'].includes(String(error.code))
            ) {
                throw new ConflictException(
                    'Day-end record changed; reload and retry',
                );
            }

            throw error;
        }
    }

    private async expectedCash(
        tx: Prisma.TransactionClient,
        businessDate: Date,
        openingFloat: Prisma.Decimal,
    ) {
        const receipts = await tx.payment.aggregate({
            where: {
                business_date: businessDate,
                method: 'CASH',
                status: 'SETTLED',
            },
            _sum: { amount_lkr: true },
        });

        return openingFloat.plus(
            receipts._sum.amount_lkr ?? 0,
        );
    }

    async open(actor: StaffPrincipal, input: OpenDayInput) {
        return this.transaction(async (tx) => {
            await this.requirePermission(tx, actor.id);

            const businessDate = new Date(
                `${input.businessDate}T00:00:00.000Z`,
            );

            if (businessDate > colomboBusinessDate(new Date())) {
                throw new BadRequestException(
                    'Cannot open a future business date',
                );
            }

            if (
                new Set(input.tasks.map((task) => task.toLowerCase()))
                    .size !== input.tasks.length
            ) {
                throw new BadRequestException(
                    'Duplicate checklist tasks',
                );
            }

            const existing = await tx.day_end_close.findUnique({
                where: { business_date: businessDate },
            });

            if (existing) {
                throw new ConflictException(
                    'Business date already exists',
                );
            }

            const openingFloat =
                new Prisma.Decimal(input.openingFloatLkr);

            const expectedCash = await this.expectedCash(
                tx,
                businessDate,
                openingFloat,
            );

            const day = await tx.day_end_close.create({
                data: {
                    business_date: businessDate,
                    opening_float_lkr: openingFloat,
                    expected_cash_lkr: expectedCash,
                    status: 'OPEN',
                },
            });

            await tx.day_end_task.createMany({
                data: input.tasks.map((task) => ({
                    day_end_close_id: day.id,
                    task_name: task,
                })),
            });

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'day_end_close',
                    entity_id: day.id,
                    action: 'OPEN_BUSINESS_DAY',
                    details: {
                        businessDate: input.businessDate,
                        openingFloatLkr: openingFloat.toFixed(2),
                    },
                },
            });

            return day;
        });
    }

    async getDay(actor: StaffPrincipal, id: string) {
        await this.requireAdmin(this.prisma, actor.id);

        const day = await this.prisma.day_end_close.findUnique({
            where: { id },
            include: { day_end_task: true },
        });

        if (!day) {
            throw new NotFoundException('Business day not found');
        }

        const expected = day.status === 'CLOSED'
            ? day.expected_cash_lkr
            : await this.expectedCash(
                this.prisma,
                day.business_date,
                day.opening_float_lkr,
            );

        const payments = await this.prisma.payment.groupBy({
            by: ['method', 'status'],
            where: {
                business_date: day.business_date,
            },
            _sum: { amount_lkr: true },
            _count: { _all: true },
        });

        return {
            ...day,
            expected_cash_lkr: expected.toFixed(2),
            payments,
        };
    }

    async listDays(actor: StaffPrincipal, offset: number, limit: number) {
        await this.requireAdmin(this.prisma, actor.id);
        const [rows,total] = await Promise.all([
            this.prisma.day_end_close.findMany({
                orderBy: { business_date: 'desc' }, skip: offset, take: limit,
                select: { id: true, business_date: true, status: true },
            }),
            this.prisma.day_end_close.count(),
        ]);
        return { rows, total };
    }

    async completeTask(
        actor: StaffPrincipal,
        dayId: string,
        taskId: string,
    ) {
        return this.transaction(async (tx) => {
            await this.requirePermission(tx, actor.id);

            const day = await tx.day_end_close.findUnique({
                where: { id: dayId },
                select: { status: true },
            });

            if (!day || day.status !== 'OPEN') {
                throw new ConflictException(
                    'Business day is not open',
                );
            }

            const updated = await tx.day_end_task.updateMany({
                where: {
                    id: taskId,
                    day_end_close_id: dayId,
                    is_complete: false,
                },
                data: {
                    is_complete: true,
                    completed_by_staff_id: actor.id,
                    completed_at: new Date(),
                },
            });

            if (updated.count !== 1) {
                throw new ConflictException(
                    'Task missing or already completed',
                );
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'day_end_task',
                    entity_id: taskId,
                    action: 'COMPLETE_DAY_END_TASK',
                    details: { dayId },
                },
            });

            return { taskId, isComplete: true };
        });
    }

    async close(
        actor: StaffPrincipal,
        dayId: string,
        input: CloseDayInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requirePermission(tx, actor.id);

            const day = await tx.day_end_close.findUnique({
                where: { id: dayId },
                include: { day_end_task: true },
            });

            if (!day || day.status !== 'OPEN') {
                throw new ConflictException(
                    'Business day is not open',
                );
            }

            if (
                day.day_end_task.length === 0 ||
                day.day_end_task.some((task) => !task.is_complete)
            ) {
                throw new ConflictException(
                    'Complete every day-end task first',
                );
            }

            const expected = await this.expectedCash(
                tx,
                day.business_date,
                day.opening_float_lkr,
            );

            const counted = new Prisma.Decimal(
                input.countedCashLkr,
            );

            if (!expected.eq(counted)) {
                throw new ConflictException({
                    message: 'Cash reconciliation mismatch',
                    expectedCashLkr: expected.toFixed(2),
                    countedCashLkr: counted.toFixed(2),
                    differenceLkr: counted.minus(expected).toFixed(2),
                });
            }

            await tx.payment.updateMany({
                where: {
                    business_date: day.business_date,
                    day_end_close_id: null,
                },
                data: {
                    day_end_close_id: dayId,
                },
            });

            const closedAt = new Date();

            const updated = await tx.day_end_close.updateMany({
                where: {
                    id: dayId,
                    status: 'OPEN',
                },
                data: {
                    expected_cash_lkr: expected,
                    counted_cash_lkr: counted,
                    status: 'CLOSED',
                    approved_by_staff_id: actor.id,
                    closed_at: closedAt,
                },
            });

            if (updated.count !== 1) {
                throw new ConflictException(
                    'Business day changed; retry',
                );
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'day_end_close',
                    entity_id: dayId,
                    action: 'CLOSE_BUSINESS_DAY',
                    details: {
                        expectedCashLkr: expected.toFixed(2),
                        countedCashLkr: counted.toFixed(2),
                    },
                },
            });

            return {
                dayId,
                status: 'CLOSED',
                expectedCashLkr: expected.toFixed(2),
                countedCashLkr: counted.toFixed(2),
                closedAt,
            };
        });
    }
}
