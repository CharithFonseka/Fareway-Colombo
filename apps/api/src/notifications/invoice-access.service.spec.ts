import { UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import { CorporateBillingService } from '../billing/corporate-billing.service.js';
import { issueCorporateInvoiceSchema } from '../billing/corporate-billing.schemas.js';
import { InvoiceAccessService } from './invoice-access.service.js';

const token = 'a'.repeat(43);

function makeInvoice(overrides?: {
    invoiceType?: string;
    customerActive?: boolean;
    corporateActive?: boolean;
    expiresAt?: Date | null;
    totalLkr?: string;
    adjustments?: string[];
    payments?: string[];
}) {
    return {
        invoice_no: 'FWI-CORP-100',
        invoice_type: overrides?.invoiceType ?? 'CORPORATE',
        access_expires_at:
            overrides?.expiresAt === undefined
                ? new Date(Date.now() + 86_400_000)
                : overrides.expiresAt,
        status: 'PART_PAID',
        issued_at: new Date('2026-12-01T00:00:00.000Z'),
        due_at: new Date('2026-12-31T00:00:00.000Z'),
        period_start: new Date('2026-11-01T00:00:00.000Z'),
        period_end: new Date('2026-11-30T00:00:00.000Z'),
        subtotal_lkr: new Prisma.Decimal('1000.00'),
        tax_lkr: new Prisma.Decimal('100.00'),
        tax_percent: new Prisma.Decimal('10.00'),
        total_lkr: new Prisma.Decimal(overrides?.totalLkr ?? '1100.00'),
        customer: {
            name: 'Acme Holdings',
            is_active: overrides?.customerActive ?? true,
            corporate_account: {
                is_active: overrides?.corporateActive ?? true,
            },
        },
        invoice_line: [
            {
                description: 'Shirt - Wash & Iron',
                quantity: 2,
                unit_price_lkr: new Prisma.Decimal('500.00'),
                amount_lkr: new Prisma.Decimal('1000.00'),
            },
        ],
        invoice_adjustment: (overrides?.adjustments ?? []).map((amt) => ({
            adjustment_type: 'COUPON',
            signed_amount_lkr: new Prisma.Decimal(amt),
        })),
        payment: (overrides?.payments ?? []).map((amt) => ({
            amount_lkr: new Prisma.Decimal(amt),
        })),
    };
}

function makePrisma(invoice: ReturnType<typeof makeInvoice> | null) {
    const findUnique = vi.fn().mockResolvedValue(invoice);
    return {
        findUnique,
        prisma: { invoice: { findUnique } } as unknown as PrismaService,
    };
}

describe('InvoiceAccessService', () => {
    it('scopes an invoice selected from history to the company authorized by the link', async () => {
        const customerId = 'company-a';
        const access = { ...makeInvoice(), customer_id: customerId };
        const invoice = { ...makeInvoice(), invoice_no: 'FWI-CORP-200' };
        const tx = { invoice: {
            findUnique: vi.fn().mockResolvedValue(access),
            findFirst: vi.fn().mockResolvedValueOnce(invoice).mockResolvedValueOnce(null),
        } };
        const prisma = { $transaction: vi.fn(async (work: (db: typeof tx) => Promise<unknown>) => work(tx)) } as unknown as PrismaService;
        const service = new InvoiceAccessService(prisma);
        await expect(service.viewForAccount(token, 'FWI-CORP-200')).resolves.toMatchObject({ invoiceNo: 'FWI-CORP-200' });
        expect(tx.invoice.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { invoice_no: 'FWI-CORP-200', customer_id: customerId, invoice_type: 'CORPORATE' } }));
        await expect(service.viewForAccount(token, 'OTHER-COMPANY')).rejects.toThrow(UnauthorizedException);
    });
    it('rejects invalid or unknown tokens', async () => {
        const { prisma, findUnique } = makePrisma(null);

        await expect(
            new InvoiceAccessService(prisma).view(token),
        ).rejects.toThrow(UnauthorizedException);

        expect(findUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { access_token_hash: hashQrToken(token) },
            }),
        );
    });

    it('rejects expired tokens', async () => {
        const { prisma } = makePrisma(
            makeInvoice({ expiresAt: new Date(Date.now() - 60_000) }),
        );

        await expect(
            new InvoiceAccessService(prisma).view(token),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects inactive corporate customers or accounts', async () => {
        const inactiveCustomer = makePrisma(
            makeInvoice({ customerActive: false }),
        );
        await expect(
            new InvoiceAccessService(inactiveCustomer.prisma).view(token),
        ).rejects.toThrow(UnauthorizedException);

        const inactiveAccount = makePrisma(
            makeInvoice({ corporateActive: false }),
        );
        await expect(
            new InvoiceAccessService(inactiveAccount.prisma).view(token),
        ).rejects.toThrow(UnauthorizedException);
    });

    it('calculates payable, paid, and outstanding balances with adjustments and settled payments', async () => {
        const { prisma } = makePrisma(
            makeInvoice({
                totalLkr: '1100.00',
                adjustments: ['-100.00'],
                payments: ['400.00'],
            }),
        );

        const result = await new InvoiceAccessService(prisma).view(token);

        expect(result).toMatchObject({
            invoiceNo: 'FWI-CORP-100',
            companyName: 'Acme Holdings',
            subtotalLkr: '1000.00',
            taxLkr: '100.00',
            originalTotalLkr: '1100.00',
            payableLkr: '1000.00',
            paidLkr: '400.00',
            outstandingLkr: '600.00',
        });
    });

    it('queues CORPORATE_INVOICE_EMAIL to the registered company email when issuing a corporate invoice', async () => {
        const adminId = '11111111-1111-4111-8111-111111111111';
        const accountId = '22222222-2222-4222-8222-222222222222';
        const customerId = '33333333-3333-4333-8333-333333333333';
        const orderId = '44444444-4444-4444-8444-444444444444';
        const itemId = '55555555-5555-4555-8555-555555555555';
        const taxRateId = '66666666-6666-4666-8666-666666666666';
        const invoiceId = '77777777-7777-4777-8777-777777777777';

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
                    registered_email: 'billing@acme.example',
                    billing_cycle: 'DAILY',
                    credit_days: 30,
                    is_active: true,
                    customer: { customer_type: 'CORPORATE', is_active: true },
                }),
            },
            day_end_close: {
                findUnique: vi.fn().mockResolvedValue({ status: 'OPEN' }),
            },
            invoice: {
                findFirst: vi.fn().mockResolvedValue(null),
                create: vi.fn().mockResolvedValue({
                    id: invoiceId,
                    invoice_no: 'FWI-CORP-2',
                }),
            },
            laundry_order: {
                findMany: vi.fn().mockResolvedValue([
                    {
                        id: orderId,
                        tier_surcharge_percent: new Prisma.Decimal(0),
                        service_tier: {
                            name: 'Standard',
                            turnaround_hours: 24,
                        },
                        order_item: [
                            {
                                id: itemId,
                                item_type_id: itemId,
                                service_type_id: itemId,
                                item_type: { name: 'Shirt' },
                                service_type: { name: 'Wash' },
                                verified_qty: 1,
                                handoff_qty: 1,
                                unit_price_lkr: new Prisma.Decimal('500.00'),
                                is_free: false,
                            },
                        ],
                    },
                ]),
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
                    .mockResolvedValue({ setting_value: '10000.00' }),
            },
            invoice_line: { createMany: vi.fn().mockResolvedValue({}) },
            payment: { create: vi.fn().mockResolvedValue({}) },
            notification: { create: vi.fn().mockResolvedValue({}) },
            audit_event: { create: vi.fn().mockResolvedValue({}) },
        };

        const prisma = {
            $transaction: vi.fn(
                async (work: (client: typeof tx) => Promise<unknown>) =>
                    work(tx),
            ),
        } as unknown as PrismaService;

        await new CorporateBillingService(prisma).issueInvoice(
            { id: adminId } as StaffPrincipal,
            accountId,
            issueCorporateInvoiceSchema.parse({ periodStart: '2026-12-01' }),
        );

        expect(tx.notification.create).toHaveBeenCalledWith({
            data: {
                invoice_id: invoiceId,
                event_name: 'CORPORATE_INVOICE_EMAIL',
                channel: 'EMAIL',
                recipient: 'billing@acme.example',
                status: 'PENDING',
            },
        });
    });
});
