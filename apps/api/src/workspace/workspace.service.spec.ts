import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { WorkspaceService } from './workspace.service.js';
import { orderSearchSchema } from './workspace.schemas.js';

const staffId = '2a20a929-d91c-4a67-aebb-68bc85d52a0b';
const tierId = '89f6fbe0-20cb-4f0e-a28e-62d267cc05b5';
const admin: StaffPrincipal = {
    id: staffId, username: 'admin', displayName: 'Admin', role: 'ADMIN',
};

describe('Workspace order filters', () => {
    function setup() {
        const findMany = vi.fn().mockResolvedValue([]);
        const count = vi.fn().mockResolvedValue(0);
        const prisma = { laundry_order: { findMany, count } } as unknown as PrismaService;
        return { service: new WorkspaceService(prisma), findMany, count };
    }

    it('applies category, completed status, assignee and tier before pagination', async () => {
        const { service, findMany, count } = setup();
        const q = orderSearchSchema.parse({
            category: 'WALK_IN', status: 'COMPLETED', staffId, tierId, offset: '10', limit: '5',
        });
        await service.orders(admin, q);
        const expected = { AND: expect.arrayContaining([
            { status: { in: ['DELIVERED', 'COLLECTED'] } },
            { is_internal: false, customer: { customer_type: 'WALK_IN' } },
            { OR: [{ processing_staff_id: staffId }, { intake_staff_id: staffId }] },
            { service_tier_id: tierId },
        ]) };
        expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expected, skip: 10, take: 5 }));
        expect(count).toHaveBeenCalledWith({ where: expected });
    });

    it('retains the assigned-staff scope when additional filters are supplied', async () => {
        const { service, findMany } = setup();
        await service.orders(
            { ...admin, role: 'LAUNDRY_STAFF' },
            orderSearchSchema.parse({ category: 'INTERNAL', attention: 'unassigned' }),
        );
        expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { AND: expect.arrayContaining([
                { processing_staff_id: staffId },
                { is_internal: true },
                { status: 'RECEIVED', processing_staff_id: null },
            ]) },
        }));
    });

    it('does not expose approval exception lists to other staff roles', async () => {
        const { service, findMany } = setup();
        await expect(service.orders({ ...admin, role: 'CASHIER' },
            orderSearchSchema.parse({ attention: 'all' })))
            .rejects.toBeInstanceOf(ForbiddenException);
        expect(findMany).not.toHaveBeenCalled();
    });

    it('rejects unsupported filter values', () => {
        expect(orderSearchSchema.safeParse({ status: 'APPROVAL' }).success).toBe(false);
        expect(orderSearchSchema.safeParse({ staffId: 'some-name' }).success).toBe(false);
    });
    it('shows only unresolved high-value approval requests using the billing gate', async () => {
        const approvedId = '961f97ae-e598-4654-b37a-97b1bf9f314a';
        const pendingId = 'd0456bfd-b75e-44e9-97bd-cc7f4639fb52';
        const taxId = '9ba6dbf1-29e1-451e-84b1-38ab6a30e6f0';
        const candidate = (id: string) => ({
            id, tier_surcharge_percent: new Prisma.Decimal(0),
            service_tier: { name: 'Normal', turnaround_hours: 24 },
            order_item: [{
                id: tierId, item_type_id: tierId, service_type_id: tierId,
                item_type: { name: 'Shirt' }, service_type: { name: 'Wash' },
                verified_qty: 1, unit_price_lkr: new Prisma.Decimal(200),
            }],
        });
        const findMany = vi.fn()
            .mockResolvedValueOnce([candidate(approvedId), candidate(pendingId)])
            .mockResolvedValueOnce([]);
        const count = vi.fn().mockResolvedValue(1);
        const prisma = {
            laundry_order: { findMany, count },
            system_setting: { findUnique: vi.fn().mockResolvedValue({ setting_value: '100.00' }) },
            tax_rate: { findFirst: vi.fn().mockResolvedValue({ id: taxId, percent: new Prisma.Decimal(0) }) },
            audit_event: { findFirst: vi.fn().mockImplementation(({ where }: { where: { entity_id: string } }) =>
                where.entity_id === approvedId ? Promise.resolve({ actor_staff_id: staffId, occurred_at: new Date() }) : Promise.resolve(null)) },
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ADMIN', is_active: true }) },
            staff_permission_grant: { findFirst: vi.fn().mockResolvedValue({ id: staffId }) },
        } as unknown as PrismaService;
        await new WorkspaceService(prisma).orders(admin, orderSearchSchema.parse({ attention: 'approval' }));
        expect(count).toHaveBeenCalledWith({
            where: { AND: expect.arrayContaining([
                { AND: expect.arrayContaining([{ id: { in: [pendingId] } }]) },
            ]) },
        });
    });

    it('exposes only a photo availability flag in the Admin order read model', async () => {
        const id = '961f97ae-e598-4654-b37a-97b1bf9f314a';
        const prisma = {
            laundry_order: {
                findFirst: vi.fn().mockResolvedValue({ id }),
                findUnique: vi.fn().mockResolvedValue({
                    tier_surcharge_percent: new Prisma.Decimal(0),
                    order_item: [{
                        id: tierId, unit_price_lkr: new Prisma.Decimal(100), item_count_change: [],
                        item_issue: [{ id, photo_object_key: 'private/storage/key' }],
                    }],
                    invoice_line: [],
                }),
            },
        } as unknown as PrismaService;
        const order = await new WorkspaceService(prisma).order(admin, id);
        expect(order).toMatchObject({ adminDetails: { items: [{
            id: tierId, unitPriceLkr: '100.00', issues: [{ id, hasPhoto: true }],
        }] } });
        expect(JSON.stringify(order)).not.toContain('private/storage/key');
    });

});
