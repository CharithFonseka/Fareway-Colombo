import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { ReportsService } from './reports.service.js';

const admin: StaffPrincipal = {
    id: 'admin',
    username: 'admin',
    displayName: 'Admin',
    role: 'ADMIN',
};
const closed = {
    business_date: new Date('2026-12-20T00:00:00Z'),
    closed_at: new Date('2026-12-20T15:00:00Z'),
};

function fixture() {
    const payment = (business_date: string, recorded_at: string, amount: string) => ({
        method: 'CASH',
        status: 'SETTLED',
        amount_lkr: new Prisma.Decimal(amount),
        business_date: new Date(business_date + 'T00:00:00Z'),
        recorded_at: new Date(recorded_at),
    });
    const tx = {
        staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ADMIN', is_active: true }) },
        day_end_close: {
            findFirst: vi.fn().mockResolvedValue(closed),
            findMany: vi.fn().mockResolvedValue([closed]),
        },
        laundry_order: { findMany: vi.fn().mockResolvedValue([]) },
        invoice_adjustment: { findMany: vi.fn().mockResolvedValue([]) },
        item_issue: { findMany: vi.fn().mockResolvedValue([]) },
        invoice: { findMany: vi.fn().mockResolvedValue([]) },
        payment: {
            findMany: vi
                .fn()
                .mockResolvedValue([
                    payment('2026-12-19', '2026-12-19T12:00:00Z', '100'),
                    payment('2026-12-20', '2026-12-20T12:00:00Z', '200'),
                    payment('2026-12-20', '2026-12-20T16:00:00Z', '900'),
                ]),
        },
    };
    const prisma = {
        ...tx,
        $transaction: vi.fn(async (work) => work(tx)),
    } as unknown as PrismaService;
    return { tx, service: new ReportsService(prisma) };
}

describe('Closed-day reporting', () => {
    it('excludes unclosed dates and records made after the actual close', async () => {
        const { service } = fixture();
        const report = await service.generate(admin, '2026-12-19', '2026-12-20');
        expect(report.cutoffDate).toBe('2026-12-20');
        expect(report.payments).toEqual([
            { method: 'CASH', status: 'SETTLED', amountLkr: '200.00', businessDate: '2026-12-20' },
        ]);
        expect(report.summary[0].settledPaymentsLkr).toBe('200.00');
    });

    it('requires a completed day for reports and rejects dates after the cutoff', async () => {
        const { service, tx } = fixture();
        await expect(service.generate(admin, '2026-12-20', '2026-12-21')).rejects.toBeInstanceOf(
            ConflictException,
        );
        tx.day_end_close.findFirst.mockResolvedValue(null);
        await expect(service.generate(admin, '2026-12-19', '2026-12-20')).rejects.toBeInstanceOf(
            ConflictException,
        );
        expect(tx.payment.findMany).not.toHaveBeenCalled();
    });

    it('rejects non-admin report access', async () => {
        const { service, tx } = fixture();
        tx.staff_user.findUnique.mockResolvedValue({ role: 'CASHIER', is_active: true });
        await expect(
            service.generate({ ...admin, role: 'CASHIER' }, '2026-12-19', '2026-12-20'),
        ).rejects.toBeInstanceOf(ForbiddenException);
    });
});
