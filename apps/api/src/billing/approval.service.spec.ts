import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { requireHighValueApproval } from './approval-gate.js';
import { ApprovalService } from './approval.service.js';
import { approveOrderSchema } from './approval.schemas.js';
import { CorporateBillingService } from './corporate-billing.service.js';
import { issueCorporateInvoiceSchema } from './corporate-billing.schemas.js';

const adminId = '11111111-1111-4111-8111-111111111111';
const cashierId = '22222222-2222-4222-8222-222222222222';
const orderId = '33333333-3333-4333-8333-333333333333';
const taxRateId = '44444444-4444-4444-8444-444444444444';
const accountId = '55555555-5555-4555-8555-555555555555';
const customerId = '66666666-6666-4666-8666-666666666666';
const itemId = '77777777-7777-4777-8777-777777777777';
const invoiceId = '88888888-8888-4888-8888-888888888888';

const adminActor = { id: adminId } as StaffPrincipal;
const cashierActor = { id: cashierId } as StaffPrincipal;

function makeOrder(unitPrice: string, status: 'READY' | 'COLLECTED' = 'READY') {
    return {
        id: orderId,
        is_internal: false,
        status,
        tier_surcharge_percent: new Prisma.Decimal(0),
        service_tier: { name: 'Standard', turnaround_hours: 24 },
        order_item: [
            {
                id: itemId,
                item_type_id: itemId,
                service_type_id: itemId,
                item_type: { name: 'Suit' },
                service_type: { name: 'Dry Clean' },
                verified_qty: 1,
                handoff_qty: status === 'COLLECTED' ? 1 : null,
                unit_price_lkr: new Prisma.Decimal(unitPrice),
                is_free: false,
            },
        ],
    };
}

describe('High-value order approval', () => {
    it('allows orders below or exactly at the configured threshold without approval', async () => {
        const tx = {
            system_setting: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ setting_value: '1000.00' }),
            },
            audit_event: { findFirst: vi.fn() },
        } as unknown as Prisma.TransactionClient;

        const below = await requireHighValueApproval(
            tx,
            orderId,
            new Prisma.Decimal('999.99'),
            taxRateId,
        );
        const exact = await requireHighValueApproval(
            tx,
            orderId,
            new Prisma.Decimal('1000.00'),
            taxRateId,
        );

        expect(below).toBeNull();
        expect(exact).toBeNull();
        expect(tx.audit_event.findFirst).not.toHaveBeenCalled();
    });

    it('requires Admin approval above threshold and returns approval details once approved', async () => {
        const approvedAt = new Date('2026-12-02T10:00:00.000Z');
        const unapprovedTx = {
            system_setting: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ setting_value: '1000.00' }),
            },
            audit_event: {
                findFirst: vi.fn().mockResolvedValue(null),
            },
        } as unknown as Prisma.TransactionClient;

        await expect(
            requireHighValueApproval(
                unapprovedTx,
                orderId,
                new Prisma.Decimal('1100.00'),
                taxRateId,
            ),
        ).rejects.toThrow(ConflictException);

        const approvedTx = {
            system_setting: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ setting_value: '1000.00' }),
            },
            audit_event: {
                findFirst: vi.fn().mockResolvedValue({
                    actor_staff_id: adminId,
                    occurred_at: approvedAt,
                }),
            },
            staff_user: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ is_active: true, role: 'ADMIN' }),
            },
            staff_permission_grant: {
                findFirst: vi.fn().mockResolvedValue({ id: adminId }),
            },
        } as unknown as Prisma.TransactionClient;

        const approval = await requireHighValueApproval(
            approvedTx,
            orderId,
            new Prisma.Decimal('1100.00'),
            taxRateId,
        );

        expect(approval).toEqual({
            approvedByStaffId: adminId,
            approvedAt,
        });
    });

    it('rejects approval by unauthorized staff or Admin without permission', async () => {
        const cashierTx = {
            staff_user: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ role: 'CASHIER', is_active: true }),
            },
        };
        const cashierPrisma = {
            $transaction: vi.fn(
                async (work: (client: typeof cashierTx) => Promise<unknown>) =>
                    work(cashierTx),
            ),
        } as unknown as PrismaService;

        const input = approveOrderSchema.parse({
            expectedTotalLkr: '1100.00',
            expectedTaxRateId: taxRateId,
        });

        await expect(
            new ApprovalService(cashierPrisma).approveOrder(
                cashierActor,
                orderId,
                input,
            ),
        ).rejects.toThrow(ForbiddenException);

        const adminNoGrantTx = {
            staff_user: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ role: 'ADMIN', is_active: true }),
            },
            staff_permission_grant: {
                findFirst: vi.fn().mockResolvedValue(null),
            },
        };
        const adminNoGrantPrisma = {
            $transaction: vi.fn(
                async (
                    work: (client: typeof adminNoGrantTx) => Promise<unknown>,
                ) => work(adminNoGrantTx),
            ),
        } as unknown as PrismaService;

        await expect(
            new ApprovalService(adminNoGrantPrisma).approveOrder(
                adminActor,
                orderId,
                input,
            ),
        ).rejects.toThrow(ForbiddenException);
    });

    it('rejects approval when the server-calculated total or tax rate changed', async () => {
        const tx = {
            staff_user: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ role: 'ADMIN', is_active: true }),
            },
            staff_permission_grant: {
                findFirst: vi.fn().mockResolvedValue({ id: adminId }),
            },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(makeOrder('1000.00')),
            },
            tax_rate: {
                findFirst: vi.fn().mockResolvedValue({
                    id: taxRateId,
                    percent: new Prisma.Decimal(10),
                }),
            },
            system_setting: {
                findUnique: vi
                    .fn()
                    .mockResolvedValue({ setting_value: '1000.00' }),
            },
            audit_event: {
                create: vi.fn(),
            },
        };
        const prisma = {
            $transaction: vi.fn(
                async (work: (client: typeof tx) => Promise<unknown>) =>
                    work(tx),
            ),
        } as unknown as PrismaService;

        await expect(
            new ApprovalService(prisma).approveOrder(adminActor, orderId, {
                expectedTotalLkr: '1050.00',
                expectedTaxRateId: taxRateId,
            }),
        ).rejects.toThrow(ConflictException);

        await expect(
            new ApprovalService(prisma).approveOrder(adminActor, orderId, {
                expectedTotalLkr: '1100.00',
                expectedTaxRateId: '99999999-9999-4999-8999-999999999999',
            }),
        ).rejects.toThrow(ConflictException);

        expect(tx.audit_event.create).not.toHaveBeenCalled();
    });

    it('blocks corporate cycle invoices with unapproved high-value orders and records approvers once approved', async () => {
        const approvedAt = new Date('2026-12-01T12:00:00.000Z');
        const makeCorpDb = (approved: boolean) => {
            const tx = {
                staff_user: {
                    findUnique: vi
                        .fn()
                        .mockResolvedValue({ role: 'ADMIN', is_active: true }),
                },
                corporate_account: {
                    findUnique: vi.fn().mockResolvedValue({
                        id: accountId,
                        customer_id: customerId,
                        registered_email: 'corp@example.com',
                        billing_cycle: 'DAILY',
                        credit_days: 30,
                        is_active: true,
                        customer: {
                            customer_type: 'CORPORATE',
                            is_active: true,
                        },
                    }),
                },
                day_end_close: {
                    findUnique: vi.fn().mockResolvedValue({ status: 'OPEN' }),
                },
                invoice: {
                    findFirst: vi.fn().mockResolvedValue(null),
                    create: vi.fn().mockResolvedValue({
                        id: invoiceId,
                        invoice_no: 'FWI-CORP-1',
                    }),
                },
                laundry_order: {
                    findMany: vi
                        .fn()
                        .mockResolvedValue([makeOrder('1000.00', 'COLLECTED')]),
                },
                tax_rate: {
                    findFirst: vi.fn().mockResolvedValue({
                        id: taxRateId,
                        percent: new Prisma.Decimal(10),
                    }),
                },
                system_setting: {
                    findUnique: vi
                        .fn()
                        .mockResolvedValue({ setting_value: '1000.00' }),
                },
                audit_event: {
                    findFirst: vi.fn().mockResolvedValue(
                        approved
                            ? {
                                  actor_staff_id: adminId,
                                  occurred_at: approvedAt,
                              }
                            : null,
                    ),
                    create: vi.fn().mockResolvedValue({}),
                },
                staff_permission_grant: {
                    findFirst: vi.fn().mockResolvedValue({ id: adminId }),
                },
                invoice_line: { createMany: vi.fn().mockResolvedValue({}) },
                payment: { create: vi.fn().mockResolvedValue({}) },
                notification: { create: vi.fn().mockResolvedValue({}) },
            };
            const prisma = {
                $transaction: vi.fn(
                    async (work: (client: typeof tx) => Promise<unknown>) =>
                        work(tx),
                ),
            } as unknown as PrismaService;
            return { tx, prisma };
        };

        const input = issueCorporateInvoiceSchema.parse({
            periodStart: '2026-12-01',
        });

        const unapproved = makeCorpDb(false);
        await expect(
            new CorporateBillingService(unapproved.prisma).issueInvoice(
                adminActor,
                accountId,
                input,
            ),
        ).rejects.toThrow(ConflictException);
        expect(unapproved.tx.invoice.create).not.toHaveBeenCalled();

        const approved = makeCorpDb(true);
        const issued = await new CorporateBillingService(
            approved.prisma,
        ).issueInvoice(adminActor, accountId, input);

        expect(issued.totalLkr).toBe('1100.00');
        expect(approved.tx.audit_event.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    action: 'ISSUE_CORPORATE_CYCLE_INVOICE',
                    details: expect.objectContaining({
                        approvedByStaffIds: [adminId],
                        orderApprovals: [
                            {
                                orderId,
                                approvedByStaffId: adminId,
                                approvedAt: approvedAt.toISOString(),
                            },
                        ],
                    }),
                }),
            }),
        );
    });
});
