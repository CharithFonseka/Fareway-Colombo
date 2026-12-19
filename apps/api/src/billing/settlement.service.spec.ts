import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { corporateSettlementSchema } from './settlement.schemas.js';
import { SettlementService } from './settlement.service.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const invoiceId = '22222222-2222-4222-8222-222222222222';
const postingId = '33333333-3333-4333-8333-333333333333';
const stayId = '44444444-4444-4444-8444-444444444444';
const paymentId = '55555555-5555-4555-8555-555555555555';
const dayEndId = '66666666-6666-4666-8666-666666666666';
const actor = { id: actorId } as StaffPrincipal;

function createCorporateDb(options?: {
    status?: string;
    totalLkr?: string;
    paidAmounts?: string[];
    adjustments?: string[];
    dayEndStatus?: 'OPEN' | 'CLOSED' | null;
}) {
    const status = options?.status ?? 'ISSUED';
    const totalLkr = options?.totalLkr ?? '10000.00';
    const paidAmounts = options?.paidAmounts ?? [];
    const adjustments = options?.adjustments ?? [];
    const dayEndStatus =
        options?.dayEndStatus === undefined ? 'OPEN' : options.dayEndStatus;

    const tx = {
        staff_user: {
            findUnique: vi
                .fn()
                .mockResolvedValue({ role: 'CASHIER', is_active: true }),
        },
        invoice: {
            findUnique: vi.fn().mockResolvedValue({
                id: invoiceId,
                invoice_no: 'FWI-CORP-001',
                invoice_type: 'CORPORATE',
                total_lkr: new Prisma.Decimal(totalLkr),
                status,
                payment: paidAmounts.map((amt) => ({
                    amount_lkr: new Prisma.Decimal(amt),
                })),
                invoice_adjustment: adjustments.map((amt) => ({
                    signed_amount_lkr: new Prisma.Decimal(amt),
                })),
            }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        day_end_close: {
            findUnique: vi.fn().mockResolvedValue(
                dayEndStatus ? { id: dayEndId, status: dayEndStatus } : null,
            ),
        },
        payment: {
            create: vi.fn().mockResolvedValue({ id: paymentId }),
        },
        audit_event: {
            create: vi.fn().mockResolvedValue({}),
        },
    };

    const prisma = {
        $transaction: vi.fn(
            async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
        ),
    } as unknown as PrismaService;

    return { tx, prisma };
}

function createFolioDb(postingStatus: 'PENDING' | 'FAILED' | 'POSTED') {
    const tx = {
        staff_user: {
            findUnique: vi
                .fn()
                .mockResolvedValue({ role: 'CASHIER', is_active: true }),
        },
        day_end_close: { findUnique: vi.fn().mockResolvedValue(null) },
        folio_posting: {
            findUnique: vi.fn().mockResolvedValue({
                id: postingId,
                invoice_id: invoiceId,
                guest_stay_id: stayId,
                method: 'MANUAL',
                status: postingStatus,
                amount_lkr: new Prisma.Decimal('825.00'),
            }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        invoice: {
            findUnique: vi.fn().mockResolvedValue({
                invoice_type: 'GUEST',
                status: 'ISSUED',
            }),
        },
        audit_event: {
            create: vi.fn().mockResolvedValue({}),
        },
    };

    const prisma = {
        $transaction: vi.fn(
            async (work: (client: typeof tx) => Promise<unknown>) => work(tx),
        ),
    } as unknown as PrismaService;

    return { tx, prisma };
}

describe('SettlementService', () => {
    it('records a partial corporate settlement and marks the invoice PART_PAID', async () => {
        const { tx, prisma } = createCorporateDb();
        const input = corporateSettlementSchema.parse({
            expectedOutstandingLkr: '10000.00',
            payment: {
                method: 'BANK_TRANSFER',
                amountLkr: '4000.00',
                bankReference: 'REF-001',
            },
        });

        const result = await new SettlementService(prisma).settleCorporateInvoice(
            actor,
            invoiceId,
            input,
        );

        expect(result).toEqual({
            invoiceId,
            invoiceNo: 'FWI-CORP-001',
            paymentId,
            paidLkr: '4000.00',
            outstandingLkr: '6000.00',
            status: 'PART_PAID',
        });
        expect(tx.payment.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    invoice_id: invoiceId,
                    method: 'BANK_TRANSFER',
                    bank_reference: 'REF-001',
                    amount_lkr: new Prisma.Decimal('4000.00'),
                    status: 'SETTLED',
                }),
            }),
        );
        expect(tx.invoice.updateMany).toHaveBeenCalledWith({
            where: { id: invoiceId, status: 'ISSUED' },
            data: { status: 'PART_PAID' },
        });
    });

    it('settles the remaining balance and marks the invoice PAID', async () => {
        const { tx, prisma } = createCorporateDb({
            status: 'PART_PAID',
            paidAmounts: ['4000.00'],
        });
        const input = corporateSettlementSchema.parse({
            expectedOutstandingLkr: '6000.00',
            payment: {
                method: 'BANK_TRANSFER',
                amountLkr: '6000.00',
                bankReference: 'REF-002',
            },
        });

        const result = await new SettlementService(prisma).settleCorporateInvoice(
            actor,
            invoiceId,
            input,
        );

        expect(result).toEqual({
            invoiceId,
            invoiceNo: 'FWI-CORP-001',
            paymentId,
            paidLkr: '10000.00',
            outstandingLkr: '0.00',
            status: 'PAID',
        });
        expect(tx.invoice.updateMany).toHaveBeenCalledWith({
            where: { id: invoiceId, status: 'PART_PAID' },
            data: { status: 'PAID' },
        });
    });

    it('rejects overpayment above the outstanding balance', async () => {
        const { tx, prisma } = createCorporateDb({
            status: 'PART_PAID',
            paidAmounts: ['4000.00'],
        });
        const input = corporateSettlementSchema.parse({
            expectedOutstandingLkr: '6000.00',
            payment: {
                method: 'CASH',
                amountLkr: '6000.01',
            },
        });

        await expect(
            new SettlementService(prisma).settleCorporateInvoice(
                actor,
                invoiceId,
                input,
            ),
        ).rejects.toThrow(ConflictException);
        expect(tx.payment.create).not.toHaveBeenCalled();
        expect(tx.invoice.updateMany).not.toHaveBeenCalled();
    });

    it('rejects duplicate corporate settlement submissions when outstanding or status changed', async () => {
        const staleDb = createCorporateDb({
            status: 'PART_PAID',
            paidAmounts: ['4000.00'],
        });
        const duplicateInput = corporateSettlementSchema.parse({
            expectedOutstandingLkr: '10000.00',
            payment: {
                method: 'BANK_TRANSFER',
                amountLkr: '4000.00',
                bankReference: 'REF-001',
            },
        });

        await expect(
            new SettlementService(staleDb.prisma).settleCorporateInvoice(
                actor,
                invoiceId,
                duplicateInput,
            ),
        ).rejects.toThrow(ConflictException);
        expect(staleDb.tx.payment.create).not.toHaveBeenCalled();

        const paidDb = createCorporateDb({
            status: 'PAID',
            paidAmounts: ['10000.00'],
        });
        await expect(
            new SettlementService(paidDb.prisma).settleCorporateInvoice(
                actor,
                invoiceId,
                duplicateInput,
            ),
        ).rejects.toThrow(ConflictException);
        expect(paidDb.tx.payment.create).not.toHaveBeenCalled();
    });

    it('rejects corporate settlement on a closed business date', async () => {
        const { tx, prisma } = createCorporateDb({ dayEndStatus: 'CLOSED' });
        const input = corporateSettlementSchema.parse({
            expectedOutstandingLkr: '10000.00',
            payment: {
                method: 'CASH',
                amountLkr: '4000.00',
            },
        });

        await expect(
            new SettlementService(prisma).settleCorporateInvoice(
                actor,
                invoiceId,
                input,
            ),
        ).rejects.toThrow(ConflictException);
        expect(tx.payment.create).not.toHaveBeenCalled();
        expect(tx.invoice.updateMany).not.toHaveBeenCalled();
    });

    it('confirms a pending manual folio and rejects duplicate confirmation', async () => {
        const pendingDb = createFolioDb('PENDING');
        const confirmed = await new SettlementService(pendingDb.prisma).confirmFolio(
            actor,
            postingId,
            { externalReference: 'PMS-101' },
        );

        expect(confirmed).toMatchObject({
            postingId,
            invoiceId,
            status: 'POSTED',
        });
        expect(pendingDb.tx.folio_posting.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    id: postingId,
                    status: { in: ['PENDING', 'FAILED'] },
                },
                data: expect.objectContaining({
                    status: 'POSTED',
                    external_reference: 'PMS-101',
                }),
            }),
        );

        const postedDb = createFolioDb('POSTED');
        await expect(
            new SettlementService(postedDb.prisma).confirmFolio(
                actor,
                postingId,
                { externalReference: 'PMS-101' },
            ),
        ).rejects.toThrow(ConflictException);
        expect(postedDb.tx.folio_posting.updateMany).not.toHaveBeenCalled();
    });
});
