import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { describe, expect, it, vi } from 'vitest';
import { isSupportedIntakeOrder } from '../guest-orders/staff-intake.service.js';
import { isSupportedProcessingOrder } from '../guest-orders/processing.service.js';
import {
  CorporateOrdersService,
  requireOneCorporatePriceRule,
} from './corporate-orders.service.js';
import { submitCorporateOrderSchema } from './corporate-orders.schemas.js';

const staffId = '11111111-1111-4111-8111-111111111111';
const accountId = '22222222-2222-4222-8222-222222222222';
const customerId = '33333333-3333-4333-8333-333333333333';
const itemId = '44444444-4444-4444-8444-444444444444';
const serviceId = '55555555-5555-4555-8555-555555555555';
const tierId = '66666666-6666-4666-8666-666666666666';

const actor: StaffPrincipal = {
  id: staffId,
  username: 'cashier',
  displayName: 'Cashier',
  role: 'CASHIER',
};

describe('corporate order submission', () => {
  it('requires one account price and a unique item/service line', () => {
    expect(() => requireOneCorporatePriceRule([])).toThrow();
    expect(() => requireOneCorporatePriceRule([{}, {}])).toThrow();

    const line = { itemTypeId: itemId, serviceTypeId: serviceId, quantity: 1 };
    expect(() =>
      submitCorporateOrderSchema.parse({
        registeredEmail: 'Accounts@Example.COM',
        serviceTierId: tierId,
        items: [line, line],
      }),
    ).toThrow();
  });

  it('makes staff-entered corporate orders available for intake and processing', () => {
    const order = {
      source: 'STAFF',
      guest_stay_id: null,
      is_internal: false,
      customer: { customer_type: 'CORPORATE' },
    };
    expect(isSupportedIntakeOrder(order)).toBe(true);
    expect(isSupportedProcessingOrder(order)).toBe(true);
  });

  it('uses the provisioned account and freezes its price on submission', async () => {
    const price = new Prisma.Decimal('0.00');
    const tx = {
      staff_user: {
        findUnique: vi.fn().mockResolvedValue({ role: 'CASHIER', is_active: true }),
      },
      corporate_account: {
        findFirst: vi.fn().mockResolvedValue({
          id: accountId,
          is_active: true,
          customer: {
            id: customerId,
            customer_type: 'CORPORATE',
            is_active: true,
          },
        }),
      },
      service_tier: {
        findUnique: vi.fn().mockResolvedValue({
          id: tierId,
          is_active: true,
          turnaround_hours: 24,
          surcharge_percent: new Prisma.Decimal(0),
        }),
      },
      item_type: { findMany: vi.fn().mockResolvedValue([{ id: itemId }]) },
      service_type: { findMany: vi.fn().mockResolvedValue([{ id: serviceId }]) },
      price_rule: {
        findMany: vi.fn().mockResolvedValue([{ id: 'rule-id', unit_price_lkr: price }]),
      },
      laundry_order: {
        create: vi.fn().mockResolvedValue({
          id: 'order-id',
          order_ref: 'FW-TEST',
          submitted_at: new Date(),
        }),
      },
      order_item: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
      order_status_event: { create: vi.fn().mockResolvedValue({}) },
      notification: { create: vi.fn().mockResolvedValue({}) },
      audit_event: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((work: (db: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const service = new CorporateOrdersService(prisma);
    const input = submitCorporateOrderSchema.parse({
      registeredEmail: 'Accounts@Example.COM',
      serviceTierId: tierId,
      items: [{ itemTypeId: itemId, serviceTypeId: serviceId, quantity: 2 }],
    });

    await service.submit(actor, input);

    expect(input.registeredEmail).toBe('accounts@example.com');
    expect(tx.corporate_account.findFirst).toHaveBeenCalledWith({
      where: {
        registered_email: {
          equals: 'accounts@example.com',
          mode: 'insensitive',
        },
      },
      select: expect.any(Object),
    });
    expect(tx.price_rule.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          customer_type: 'CORPORATE',
          corporate_account_id: accountId,
        }),
      }),
    );
    expect(tx.laundry_order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customer_id: customerId,
          source: 'STAFF',
          is_internal: false,
          submitted_by_staff_id: staffId,
        }),
      }),
    );
    expect(tx.order_item.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({
        price_rule_id: 'rule-id',
        unit_price_lkr: price,
        declared_qty: 2,
      })],
    });
  });
});
