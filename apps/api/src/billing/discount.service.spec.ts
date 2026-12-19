import { ConflictException, ForbiddenException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { applyDiscountSchema } from './discount.schemas.js';
import { DiscountService } from './discount.service.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const invoiceId = '22222222-2222-4222-8222-222222222222';
const couponId = '33333333-3333-4333-8333-333333333333';
const adjustmentId = '44444444-4444-4444-8444-444444444444';
const folioId = '55555555-5555-4555-8555-555555555555';
const actor = { id: actorId } as StaffPrincipal;

function createDb(options?: {
    hasGrant?: boolean;
    invoiceType?: 'GUEST' | 'CORPORATE';
    totalLkr?: string;
    paidAmounts?: string[];
    coupon?: {
        isActive?: boolean;
        validFromOffsetMs?: number;
        validUntilOffsetMs?: number;
        alreadyUsed?: boolean;
    } | null;
    folioStatus?: 'PENDING' | 'POSTED' | 'FAILED';
}) {
    const now = Date.now();
    const hasGrant = options?.hasGrant ?? true;
    const invoiceType = options?.invoiceType ?? 'CORPORATE';
    const totalLkr = options?.totalLkr ?? '1000.00';
    const paidAmounts = options?.paidAmounts ?? [];
    const folioStatus = options?.folioStatus ?? 'PENDING';

    const couponRecord =
        options?.coupon === null
            ? null
            : {
                  id: couponId,
                  code: 'SAVE10',
                  discount_type: 'PERCENT',
                  discount_value: new Prisma.Decimal('10.00'),
                  valid_from: new Date(
                      now + (options?.coupon?.validFromOffsetMs ?? -60_000),
                  ),
                  valid_until: new Date(
                      now + (options?.coupon?.validUntilOffsetMs ?? 60_000),
                  ),
                  is_active: options?.coupon?.isActive ?? true,
                  invoice_adjustment: options?.coupon?.alreadyUsed
                      ? { id: adjustmentId }
                      : null,
              };

    const tx = {
        staff_user: {
            findUnique: vi
                .fn()
                .mockResolvedValue({ role: 'CASHIER', is_active: true }),
        },
        staff_permission_grant: {
            findFirst: vi
                .fn()
                .mockResolvedValue(hasGrant ? { id: actorId } : null),
        },
        invoice: {
            findUnique: vi.fn().mockResolvedValue({
                id: invoiceId,
                invoice_type: invoiceType,
                total_lkr: new Prisma.Decimal(totalLkr),
                status: paidAmounts.length > 0 ? 'PART_PAID' : 'ISSUED',
                invoice_adjustment: [],
                payment: paidAmounts.map((amt) => ({
                    amount_lkr: new Prisma.Decimal(amt),
                })),
            }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        day_end_close: {
            findUnique: vi.fn().mockResolvedValue({ status: 'OPEN' }),
        },
        coupon: {
            findUnique: vi.fn().mockResolvedValue(couponRecord),
        },
        folio_posting: {
            findUnique: vi.fn().mockResolvedValue({
                id: folioId,
                status: folioStatus,
                method: 'MANUAL',
            }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        invoice_adjustment: {
            create: vi.fn().mockResolvedValue({ id: adjustmentId }),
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

describe('DiscountService', () => {
    it('applies a 10% coupon to an LKR 1,000 invoice resulting in LKR 900 payable', async () => {
        const { tx, prisma } = createDb();
        const input = applyDiscountSchema.parse({
            type: 'COUPON',
            couponCode: 'save10',
            expectedPayableLkr: '1000.00',
            reason: 'Loyalty coupon',
        });

        const result = await new DiscountService(prisma).applyDiscount(
            actor,
            invoiceId,
            input,
        );

        expect(result).toEqual({
            invoiceId,
            adjustmentId,
            discountLkr: '100.00',
            payableLkr: '900.00',
            outstandingLkr: '900.00',
            status: 'ISSUED',
        });
        expect(tx.invoice_adjustment.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                invoice_id: invoiceId,
                coupon_id: couponId,
                adjustment_type: 'COUPON',
                signed_amount_lkr: new Prisma.Decimal('-100'),
                reason: 'Loyalty coupon',
                authorized_by_staff_id: actorId,
            }),
        });
    });

    it('rejects reusing an already redeemed coupon', async () => {
        const { tx, prisma } = createDb({
            coupon: { alreadyUsed: true },
        });
        const input = applyDiscountSchema.parse({
            type: 'COUPON',
            couponCode: 'SAVE10',
            expectedPayableLkr: '1000.00',
            reason: 'Retry coupon',
        });

        await expect(
            new DiscountService(prisma).applyDiscount(actor, invoiceId, input),
        ).rejects.toThrow(ConflictException);
        expect(tx.invoice_adjustment.create).not.toHaveBeenCalled();
    });

    it('rejects applying an expired coupon', async () => {
        const { tx, prisma } = createDb({
            coupon: {
                validFromOffsetMs: -120_000,
                validUntilOffsetMs: -60_000,
            },
        });
        const input = applyDiscountSchema.parse({
            type: 'COUPON',
            couponCode: 'SAVE10',
            expectedPayableLkr: '1000.00',
            reason: 'Expired coupon',
        });

        await expect(
            new DiscountService(prisma).applyDiscount(actor, invoiceId, input),
        ).rejects.toThrow(ConflictException);
        expect(tx.invoice_adjustment.create).not.toHaveBeenCalled();
    });

    it('rejects applying a discount without APPLY_DISCOUNTS permission', async () => {
        const { tx, prisma } = createDb({ hasGrant: false });
        const input = applyDiscountSchema.parse({
            type: 'MANUAL_DISCOUNT',
            amountLkr: '100.00',
            expectedPayableLkr: '1000.00',
            reason: 'Goodwill discount',
        });

        await expect(
            new DiscountService(prisma).applyDiscount(actor, invoiceId, input),
        ).rejects.toThrow(ForbiddenException);
        expect(tx.invoice.findUnique).not.toHaveBeenCalled();
    });

    it('rejects a discount that exceeds the outstanding balance', async () => {
        const { tx, prisma } = createDb({
            totalLkr: '1000.00',
            paidAmounts: ['700.00'],
        });
        const input = applyDiscountSchema.parse({
            type: 'MANUAL_DISCOUNT',
            amountLkr: '400.00',
            expectedPayableLkr: '1000.00',
            reason: 'Excessive discount',
        });

        await expect(
            new DiscountService(prisma).applyDiscount(actor, invoiceId, input),
        ).rejects.toThrow(ConflictException);
        expect(tx.invoice_adjustment.create).not.toHaveBeenCalled();
    });

    it('rejects applying a discount when the guest folio is already posted', async () => {
        const { tx, prisma } = createDb({
            invoiceType: 'GUEST',
            folioStatus: 'POSTED',
        });
        const input = applyDiscountSchema.parse({
            type: 'MANUAL_DISCOUNT',
            amountLkr: '100.00',
            expectedPayableLkr: '1000.00',
            reason: 'Late guest discount',
        });

        await expect(
            new DiscountService(prisma).applyDiscount(actor, invoiceId, input),
        ).rejects.toThrow(ConflictException);
        expect(tx.folio_posting.updateMany).not.toHaveBeenCalled();
        expect(tx.invoice_adjustment.create).not.toHaveBeenCalled();
    });
});
