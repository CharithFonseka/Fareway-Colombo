import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { GuestHandoffService } from './guest-handoff.service.js';
import { paidHandoffSchema } from './paid-handoff.schemas.js';

const id = '11111111-1111-4111-8111-111111111111';
const itemId = '22222222-2222-4222-8222-222222222222';
const actor = { id } as StaffPrincipal;
const input = paidHandoffSchema.parse({
    items: [{ orderItemId: itemId, handoffQuantity: 2 }],
});

function readyGuest() {
    return {
        id,
        order_ref: 'FW-TEST',
        status: 'READY',
        source: 'QR',
        is_internal: false,
        customer_id: id,
        guest_stay_id: id,
        intake_staff_id: id,
        processing_staff_id: '33333333-3333-4333-8333-333333333333',
        received_at: new Date(),
        due_at: new Date(),
        tier_surcharge_percent: new Prisma.Decimal(50),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [{
            id: itemId,
            item_type_id: id,
            service_type_id: id,
            item_type: { name: 'Shirt' },
            service_type: { name: 'Wash, Dry & Iron' },
            verified_qty: 2,
            handoff_qty: null,
            unit_price_lkr: new Prisma.Decimal(250),
            is_free: false,
        }],
    };
}

describe('guest handoff', () => {
    it('finalizes delivery, invoice, lines, and pending folio together', async () => {
        const tx = {
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ROOM_BOY', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(readyGuest()),
                updateMany: vi.fn().mockResolvedValue({ count: 1 }),
            },
            day_end_close: { findUnique: vi.fn().mockResolvedValue(null) },
            tax_rate: { findFirst: vi.fn().mockResolvedValue({ id, percent: new Prisma.Decimal(10) }) },
            system_setting: { findUnique: vi.fn().mockResolvedValue({ setting_value: '10000.00' }) },
            invoice_line: {
                findFirst: vi.fn().mockResolvedValue(null),
                createMany: vi.fn().mockResolvedValue({ count: 2 }),
            },
            order_item: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
            invoice: { create: vi.fn().mockResolvedValue({ id, invoice_no: 'FWI-TEST' }) },
            folio_posting: { create: vi.fn().mockResolvedValue({}) },
            order_status_event: { create: vi.fn().mockResolvedValue({}) },
            notification: { create: vi.fn().mockResolvedValue({}) },
            audit_event: { create: vi.fn().mockResolvedValue({}) },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;

        const result = await new GuestHandoffService(prisma).deliver(actor, id, input);
        expect(result).toMatchObject({
            status: 'DELIVERED',
            subtotalLkr: '750.00',
            taxLkr: '75.00',
            totalLkr: '825.00',
            folioStatus: 'PENDING',
        });
        expect(tx.laundry_order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: 'DELIVERED' }),
        }));
        expect(tx.invoice.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                tax_rate_id: id,
                tax_percent: new Prisma.Decimal(10),
                subtotal_lkr: new Prisma.Decimal(750),
                tax_lkr: new Prisma.Decimal(75),
                total_lkr: new Prisma.Decimal(825),
            }),
        }));
        expect(tx.invoice_line.createMany).toHaveBeenCalledOnce();
        expect(tx.folio_posting.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: 'PENDING', method: 'MANUAL' }),
        }));
        expect(tx.order_status_event.create).toHaveBeenCalledOnce();
        expect(tx.audit_event.create).toHaveBeenCalledOnce();
    });

    it('leaves READY unchanged when Admin has not configured an effective tax rate', async () => {
        const tx = {
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ROOM_BOY', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(readyGuest()),
                updateMany: vi.fn(),
            },
            day_end_close: { findUnique: vi.fn().mockResolvedValue(null) },
            tax_rate: { findFirst: vi.fn().mockResolvedValue(null) },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;

        await expect(new GuestHandoffService(prisma).deliver(actor, id, input))
            .rejects.toThrow(ConflictException);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });

    it('rejects delivery by a different staff member before writing', async () => {
        const order = readyGuest();
        order.intake_staff_id = '44444444-4444-4444-8444-444444444444';
        const tx = {
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ROOM_BOY', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue(order),
                updateMany: vi.fn(),
            },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;

        await expect(new GuestHandoffService(prisma).deliver(actor, id, input))
            .rejects.toThrow(NotFoundException);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });
});
