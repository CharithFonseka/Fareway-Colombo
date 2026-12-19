import { ConflictException, ForbiddenException, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { InternalOrdersService } from '../internal-orders/internal-orders.service.js';
import { CatalogService } from './catalog.service.js';
import { updateItemSchema, updateServiceSchema, updateTierSchema } from './catalog.schemas.js';

const actor: StaffPrincipal = {
  id: 'admin-id',
  username: 'admin',
  displayName: 'Admin',
  role: 'ADMIN',
};

function fixture() {
  const item = { id: 'item-id', name: 'Shirt', handling_note: 'Check pocket', is_active: true };
  const previous = {
    id: 'rule-id',
    customer_type: 'GUEST',
    corporate_account_id: null,
    item_type_id: item.id,
    service_type_id: 'service-id',
    unit_price_lkr: new Prisma.Decimal(250),
    effective_from: new Date('2020-01-01T00:00:00Z'),
    effective_until: null as Date | null,
    item_type: { is_active: true },
    service_type: { is_active: true },
  };
  const tx = {
    staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ADMIN', is_active: true }) },
    staff_permission_grant: { findFirst: vi.fn().mockResolvedValue({ id: 'grant-id' }) },
    item_type: {
      findUnique: vi.fn().mockResolvedValue(item),
      findMany: vi.fn(async (args: { where?: { is_active: boolean } }) =>
        args.where?.is_active && !item.is_active ? [] : [{ ...item }]),
      update: vi.fn(async ({ data }: { data: Partial<typeof item> }) => {
        for (const key of ['name', 'handling_note'] as const) {
          if (data[key] !== undefined) item[key] = data[key];
        }
        if (data.is_active !== undefined) item.is_active = data.is_active;
        return { ...item };
      }),
    },
    service_type: {
      findUnique: vi.fn().mockResolvedValue({ id: 'service-id' }),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ id: 'service-id', is_active: false }),
    },
    service_tier: {
      findUnique: vi.fn().mockResolvedValue({ id: 'tier-id', turnaround_hours: 24 }),
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ id: 'tier-id', is_active: false }),
    },
    laundry_order: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn() },
    price_rule: {
      findUnique: vi.fn().mockResolvedValue(previous),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn(async ({ data }: { data: { unit_price_lkr: Prisma.Decimal } }) =>
        ({ id: 'replacement-id', ...data })),
    },
    audit_event: { create: vi.fn().mockResolvedValue({}) },
  };
  const prisma = {
    ...tx,
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  } as unknown as PrismaService;

  return { tx, previous, prisma, service: new CatalogService(prisma) };
}

describe('catalog editing', () => {
  it('requires a change and supports reactivation and clearing notes', () => {
    for (const schema of [updateItemSchema, updateServiceSchema, updateTierSchema]) {
      expect(schema.safeParse({}).success).toBe(false);
      expect(schema.safeParse({ isActive: false }).success).toBe(true);
    }
    expect(updateItemSchema.parse({ handlingNote: null })).toEqual({ handlingNote: null });
  });

  it('hides deactivated items from the public view and allows reactivation', async () => {
    const { service, tx } = fixture();
    await service.updateItem(actor, 'item-id', { isActive: false });
    expect(await service.listItems()).toEqual([]);
    expect((await service.adminCatalog(actor)).items).toMatchObject([{ is_active: false }]);
    await service.updateItem(actor, 'item-id', { isActive: true });
    expect(await service.listItems()).toMatchObject([{ is_active: true }]);
    expect(tx.audit_event.create).toHaveBeenCalledTimes(2);
  });

  it('allows a service or tier to be deactivated', async () => {
    const { service, tx } = fixture();
    const updatedService = await service.updateService(actor, 'service-id', { isActive: false });
    const updatedTier = await service.updateTier(actor, 'tier-id', { isActive: false });
    expect(updatedService).toMatchObject({ is_active: false });
    expect(updatedTier).toMatchObject({ is_active: false });
    expect(tx.laundry_order.findFirst).not.toHaveBeenCalled();
  });

  it('rejects a new order containing an item deactivated by Admin', async () => {
    const { service, tx, prisma } = fixture();
    await service.updateItem(actor, 'item-id', { isActive: false });
    tx.staff_user.findUnique.mockResolvedValueOnce({ role: 'CASHIER', is_active: true });
    tx.service_tier.findUnique.mockResolvedValueOnce({ id: 'tier-id', is_active: true });
    tx.service_type.findMany.mockResolvedValueOnce([{ id: 'service-id' }]);

    await expect(new InternalOrdersService(prisma).create(
      { ...actor, role: 'CASHIER' },
      { serviceTierId: 'tier-id', items: [{ itemTypeId: 'item-id', serviceTypeId: 'service-id', quantity: 1 }] },
    )).rejects.toThrow(UnprocessableEntityException);
    expect(tx.laundry_order.create).not.toHaveBeenCalled();
  });

  it('rejects edits by non-Admins and missing catalog records', async () => {
    const { service, tx } = fixture();
    tx.staff_user.findUnique.mockResolvedValueOnce({ role: 'CASHIER', is_active: true });
    await expect(service.updateItem(actor, 'item-id', { name: 'New name' })).rejects.toThrow(ForbiddenException);
    tx.item_type.findUnique.mockResolvedValueOnce(null);
    await expect(service.updateItem(actor, 'missing-id', { isActive: false })).rejects.toThrow(NotFoundException);
    expect(tx.item_type.update).not.toHaveBeenCalled();
  });

  it('maps duplicate names to a conflict', async () => {
    const { service, tx } = fixture();
    tx.item_type.update.mockRejectedValueOnce({ code: 'P2002' });
    await expect(service.updateItem(actor, 'item-id', { name: 'Duplicate' })).rejects.toThrow(ConflictException);
  });

  it('protects turnaround times of tiers already used by orders', async () => {
    const { service, tx } = fixture();
    tx.laundry_order.findFirst.mockResolvedValueOnce({ id: 'order-id' });
    await expect(service.updateTier(actor, 'tier-id', { turnaroundHours: 48 })).rejects.toThrow(ConflictException);
    expect(tx.service_tier.update).not.toHaveBeenCalled();
  });

  it('requires price permission for surcharge edits and price replacement', async () => {
    const { service, tx } = fixture();
    tx.staff_permission_grant.findFirst.mockResolvedValue(null);
    await expect(service.updateTier(actor, 'tier-id', { surchargePercent: '50' })).rejects.toThrow(ForbiddenException);
    await expect(service.replacePriceRule(actor, 'rule-id', { unitPriceLkr: '300' })).rejects.toThrow(ForbiddenException);
    expect(tx.service_tier.update).not.toHaveBeenCalled();
    expect(tx.price_rule.update).not.toHaveBeenCalled();
  });
});

describe('catalog price replacement', () => {
  it('closes the old effective period and keeps its original unit price and references', async () => {
    const { service, tx, previous } = fixture();
    const start = new Date(Date.now() + 60_000);
    const end = new Date(start.getTime() + 86_400_000);
    previous.effective_until = end;
    const replacement = await service.replacePriceRule(actor, previous.id, {
      unitPriceLkr: '300.00',
      effectiveFrom: start.toISOString(),
    });

    expect(tx.price_rule.update).toHaveBeenCalledWith({
      where: { id: previous.id }, data: { effective_until: start },
    });
    expect(tx.price_rule.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        customer_type: previous.customer_type,
        item_type_id: previous.item_type_id,
        service_type_id: previous.service_type_id,
        unit_price_lkr: new Prisma.Decimal(300),
        effective_from: start,
        effective_until: end,
      }),
    });
    expect(previous.unit_price_lkr.toFixed(2)).toBe('250.00');
    expect(replacement.unit_price_lkr.toFixed(2)).toBe('300.00');
    expect(tx.audit_event.create).toHaveBeenCalledOnce();
  });

  it('rejects backdating and overlapping effective periods before changing data', async () => {
    const { service, tx } = fixture();
    await expect(service.replacePriceRule(actor, 'rule-id', {
      unitPriceLkr: '300', effectiveFrom: '2021-01-01T00:00:00Z',
    })).rejects.toThrow(ConflictException);
    tx.price_rule.findFirst.mockResolvedValueOnce({ id: 'overlap-id' });
    await expect(service.replacePriceRule(actor, 'rule-id', {
      unitPriceLkr: '300',
    })).rejects.toThrow(ConflictException);
    expect(tx.price_rule.update).not.toHaveBeenCalled();
    expect(tx.price_rule.create).not.toHaveBeenCalled();
  });
});
