import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { assertPaidReady, PaidReadyService } from './paid-ready.service.js';

const id = '11111111-1111-4111-8111-111111111111';
const actor = { id } as StaffPrincipal;
const receivedAt = new Date('2026-12-05T10:00:00.000Z');

function readyOrder() {
    return {
        id,
        order_ref: 'FW-TEST',
        status: 'PROCESSING',
        source: 'QR',
        guest_stay_id: id,
        is_internal: false,
        qr_code: { qr_kind: 'ROOM' },
        customer: { customer_type: 'GUEST' },
        intake_staff_id: '33333333-3333-4333-8333-333333333333',
        processing_staff_id: id,
        received_at: receivedAt,
        due_at: new Date('2026-12-07T10:00:00.000Z'),
        tier_surcharge_percent: new Prisma.Decimal(50),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [{
            id,
            item_type_id: id,
            service_type_id: id,
            item_type: { name: 'Shirt' },
            service_type: { name: 'Wash, Dry & Iron' },
            verified_qty: 2,
            unit_price_lkr: new Prisma.Decimal(250),
            is_free: false,
            item_issue: [{ resolved_at: receivedAt as Date | null }],
        }],
    };
}

describe('paid READY transition', () => {
    it('accepts a documented return without charge at zero price', () => {
        const order = readyOrder();
        order.order_item[0].is_free = true;
        order.order_item[0].unit_price_lkr = new Prisma.Decimal(0);
        expect(() => assertPaidReady(order)).not.toThrow();
    });

    it('blocks unresolved issues', () => {
        const order = readyOrder();
        order.order_item[0].item_issue[0].resolved_at = null;
        expect(() => assertPaidReady(order)).toThrow(ConflictException);
    });

    it('updates the status and records the event, notification, and audit together', async () => {
        const tx = {
            tax_rate: { findFirst: vi.fn().mockResolvedValue({ id, percent: new Prisma.Decimal(10) }) },
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'LAUNDRY_STAFF', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(readyOrder()),
                updateMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
            order_status_event: { create: vi.fn().mockResolvedValue({}) },
            notification: { create: vi.fn().mockResolvedValue({}) },
            audit_event: { create: vi.fn().mockResolvedValue({}) },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;
        const result = await new PaidReadyService(prisma).markReady(actor, id);

        expect(result).toMatchObject({
            status: 'READY',
            pricePreview: { totalBeforeTaxAdjustmentLkr: '750.00', estimatedTaxLkr: '75.00', estimatedTotalLkr: '825.00' },
        });
        expect(tx.laundry_order.updateMany).toHaveBeenCalledWith({
            where: {
                id,
                status: 'PROCESSING',
                is_internal: false,
                processing_staff_id: id,
            },
            data: { status: 'READY' },
        });
        expect(tx.order_status_event.create).toHaveBeenCalledOnce();
        expect(tx.notification.create).toHaveBeenCalledOnce();
        expect(tx.audit_event.create).toHaveBeenCalledOnce();
    });

    it('rejects an order assigned to another processor before writing', async () => {
        const order = readyOrder();
        order.processing_staff_id = '22222222-2222-4222-8222-222222222222';
        const tx = {
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'LAUNDRY_STAFF', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(order),
                updateMany: vi.fn(),
            },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;

        await expect(new PaidReadyService(prisma).markReady(actor, id))
            .rejects.toThrow(NotFoundException);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });

    it('does not create events when the status update loses a race', async () => {
        const tx = {
            tax_rate: { findFirst: vi.fn().mockResolvedValue(null) },
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'LAUNDRY_STAFF', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(readyOrder()),
                updateMany: vi.fn().mockResolvedValue({ count: 0 }),
            },
            order_status_event: { create: vi.fn() },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;

        await expect(new PaidReadyService(prisma).markReady(actor, id))
            .rejects.toThrow(ConflictException);
        expect(tx.order_status_event.create).not.toHaveBeenCalled();
    });
});
