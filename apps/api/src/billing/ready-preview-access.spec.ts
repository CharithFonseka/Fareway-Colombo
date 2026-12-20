import { PasswordHasher } from '@nestjs/authentication';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import { GuestOrdersService } from '../guest-orders/guest-orders.service.js';
import { WalkInOrdersService } from '../walk-in-orders/walk-in-orders.service.js';

const id = '11111111-1111-4111-8111-111111111111';

function pricedItem() {
    return {
        id,
        item_type_id: id,
        service_type_id: id,
        item_type: { name: 'Shirt' },
        service_type: { name: 'Wash, Dry & Iron' },
        declared_qty: 3,
        verified_qty: 2,
        unit_price_lkr: new Prisma.Decimal(250),
    };
}

function priceFields() {
    return {
        tier_surcharge_percent: new Prisma.Decimal(50),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [pricedItem()],
    };
}

describe('customer READY previews', () => {
    it('shows the guest preview only for a READY order in the active stay', async () => {
        const base = {
            id,
            order_ref: 'FW-TEST',
            submitted_at: new Date(),
            received_at: new Date(),
            due_at: new Date(),
            completed_at: null,
            ...priceFields(),
        };
        const prisma = {
            tax_rate: { findFirst: vi.fn().mockResolvedValue({ id, percent: new Prisma.Decimal(10) }) },
            qr_code: { findUnique: vi.fn().mockResolvedValue({
                id, qr_kind: 'ROOM', room_id: id, revoked_at: null,
            }) },
            guest_stay: {
                findFirst: vi.fn()
                    .mockResolvedValueOnce({ id, room_id: id, access_code_hash: 'hash' })
                    .mockResolvedValueOnce({ id }),
            },
            laundry_order: { findMany: vi.fn().mockResolvedValue([
                { ...base, status: 'READY' },
                { ...base, status: 'PROCESSING' },
            ]) },
        } as unknown as PrismaService;
        const passwords = {
            verify: vi.fn().mockResolvedValue(true),
        } as unknown as PasswordHasher;

        const history = await new GuestOrdersService(prisma, passwords)
            .history({ qrToken: 'room-qr', accessCode: 'stay-code' });

        expect(history[0].pricePreview?.totalBeforeTaxAdjustmentLkr).toBe('750.00');
        expect('pricePreview' in history[1]).toBe(false);
        expect(prisma.laundry_order.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { guest_stay_id: id } }),
        );
    });

    it('shows the walk-in preview only at READY with a valid tracking token', async () => {
        const order = {
            id,
            order_ref: 'FW-TEST',
            source: 'QR',
            is_internal: false,
            guest_stay_id: null,
            status: 'READY',
            submitted_at: new Date(),
            received_at: new Date(),
            due_at: new Date(),
            completed_at: null,
            tracking_expires_at: null,
            customer: { customer_type: 'WALK_IN' },
            ...priceFields(),
        };
        const prisma = {
            tax_rate: { findFirst: vi.fn().mockResolvedValue({ id, percent: new Prisma.Decimal(10) }) },
            laundry_order: { findUnique: vi.fn().mockResolvedValue(order) },
        } as unknown as PrismaService;
        const orders = new WalkInOrdersService(prisma);

        const ready = await orders.track({ trackingToken: 'walk-in-token' });
        expect(ready.pricePreview?.totalBeforeTaxAdjustmentLkr).toBe('750.00');

        order.status = 'PROCESSING';
        const processing = await orders.track({ trackingToken: 'walk-in-token' });
        expect('pricePreview' in processing).toBe(false);
    });
});
