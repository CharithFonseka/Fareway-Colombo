import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { WalkInCollectionService } from './walk-in-collection.service.js';
import { walkInCollectionSchema } from './walk-in-collection.schemas.js';

const actorId = '11111111-1111-4111-8111-111111111111';
const orderId = '22222222-2222-4222-8222-222222222222';
const itemId = '33333333-3333-4333-8333-333333333333';
const actor = { id: actorId } as StaffPrincipal;

function readyOrder() {
    return {
        id: orderId,
        order_ref: 'FW-TEST',
        status: 'READY',
        source: 'QR',
        is_internal: false,
        customer_id: actorId,
        guest_stay_id: null,
        qr_code: { qr_kind: 'COUNTER' },
        customer: { customer_type: 'WALK_IN' },
        processing_staff_id: actorId,
        tier_surcharge_percent: new Prisma.Decimal(50),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [{
            id: itemId,
            item_type_id: itemId,
            service_type_id: itemId,
            item_type: { name: 'Shirt' },
            service_type: { name: 'Wash, Dry & Iron' },
            verified_qty: 2,
            handoff_qty: null,
            unit_price_lkr: new Prisma.Decimal(250),
            is_free: false,
        }],
    };
}

function createDb(closeStatus: 'OPEN' | 'CLOSED' | null = 'OPEN') {
    const tx = {
        staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'CASHIER', is_active: true }) },
        laundry_order: {
            findUnique: vi.fn().mockResolvedValue(readyOrder()),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        day_end_close: { findUnique: vi.fn().mockResolvedValue(
            closeStatus ? { id: actorId, status: closeStatus } : null,
        ) },
        tax_rate: { findFirst: vi.fn().mockResolvedValue({ id: actorId, percent: new Prisma.Decimal(10) }) },
        system_setting: { findUnique: vi.fn().mockResolvedValue({ setting_value: '10000.00' }) },
        invoice_line: {
            findFirst: vi.fn().mockResolvedValue(null),
            createMany: vi.fn().mockResolvedValue({ count: 2 }),
        },
        order_item: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
        invoice: { create: vi.fn().mockResolvedValue({ id: actorId, invoice_no: 'FWI-TEST' }) },
        payment: { create: vi.fn().mockResolvedValue({ id: actorId }) },
        order_status_event: { create: vi.fn().mockResolvedValue({}) },
        notification: { create: vi.fn().mockResolvedValue({}) },
        audit_event: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
        $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    return { tx, prisma };
}

const items = [{ orderItemId: itemId, handoffQuantity: 2 }];

describe('walk-in collection', () => {
    it('issues a paid invoice and settled payment for the server-calculated total', async () => {
        const { tx, prisma } = createDb();
        const input = walkInCollectionSchema.parse({
            items,
            payment: { method: 'CARD', cardLast4: '1234' },
        });
        const result = await new WalkInCollectionService(prisma).collect(actor, orderId, input);

        expect(result).toMatchObject({
            status: 'COLLECTED', totalLkr: '825.00', paymentStatus: 'PAID',
        });
        expect(tx.invoice.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ invoice_type: 'WALK_IN', status: 'PAID' }),
        }));
        expect(tx.payment.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                method: 'CARD', card_last4: '1234', bank_reference: null,
                amount_lkr: new Prisma.Decimal(825), status: 'SETTLED',
                day_end_close_id: actorId,
            }),
        }));
        expect(tx.laundry_order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: 'COLLECTED' }),
        }));
        expect(tx.order_status_event.create).toHaveBeenCalledOnce();
    });

    it('holds a positive-value order at READY without payment confirmation', async () => {
        const { tx, prisma } = createDb();
        const input = walkInCollectionSchema.parse({ items });
        await expect(new WalkInCollectionService(prisma).collect(actor, orderId, input))
            .rejects.toThrow(ConflictException);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });

    it('rejects posting a payment into a closed Colombo business date', async () => {
        const { tx, prisma } = createDb('CLOSED');
        const input = walkInCollectionSchema.parse({
            items, payment: { method: 'CASH' },
        });
        await expect(new WalkInCollectionService(prisma).collect(actor, orderId, input))
            .rejects.toThrow(ConflictException);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });

    it('collects a zero-value order without creating a payment row', async () => {
        const { tx, prisma } = createDb(null);
        const order = readyOrder();
        order.order_item[0].unit_price_lkr = new Prisma.Decimal(0);
        order.order_item[0].is_free = true;
        tx.laundry_order.findUnique.mockResolvedValue(order);

        const result = await new WalkInCollectionService(prisma).collect(
            actor, orderId, walkInCollectionSchema.parse({ items }),
        );
        expect(result).toMatchObject({ totalLkr: '0.00', paymentId: null });
        expect(tx.payment.create).not.toHaveBeenCalled();
    });
});
