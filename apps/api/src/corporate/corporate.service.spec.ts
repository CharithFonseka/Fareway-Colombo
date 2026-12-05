import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { PrismaService } from '../database/prisma.service.js';
import { CorporateService } from './corporate.service.js';
import {
  corporatePriceRuleSchema,
  createCorporateAccountSchema,
} from './corporate.schemas.js';

const actor: StaffPrincipal = {
  id: '11111111-1111-4111-8111-111111111111',
  username: 'admin',
  displayName: 'Admin',
  role: 'ADMIN',
};

describe('corporate writes', () => {
  it('creates customer, account and audit in one transaction', async () => {
    const tx = {
      staff_user: {
        findUnique: vi.fn().mockResolvedValue({ role: 'ADMIN', is_active: true }),
      },
      customer: {
        create: vi.fn().mockResolvedValue({ id: 'customer-id' }),
      },
      corporate_account: {
        create: vi.fn().mockResolvedValue({
          id: 'account-id',
          customer_id: 'customer-id',
          registered_email: 'accounts@example.com',
        }),
      },
      audit_event: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: vi.fn((work: (db: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const service = new CorporateService(prisma);
    const input = createCorporateAccountSchema.parse({
      name: 'Example Company',
      registeredEmail: 'accounts@example.com',
      billingCycle: 'MONTHLY',
      creditDays: 0,
    });

    await service.createAccount(actor, input);

    expect(tx.customer.create).toHaveBeenCalledWith({
      data: {
        customer_type: 'CORPORATE',
        name: 'Example Company',
        email: 'accounts@example.com',
      },
      select: { id: true },
    });
    expect(tx.corporate_account.create).toHaveBeenCalledOnce();
    expect(tx.audit_event.create).toHaveBeenCalledOnce();
  });

  it('rejects an overlapping account price without inserting it', async () => {
    const tx = {
      staff_user: {
        findUnique: vi.fn().mockResolvedValue({ role: 'ADMIN', is_active: true }),
      },
      staff_permission_grant: {
        findFirst: vi.fn().mockResolvedValue({ id: 'grant-id' }),
      },
      corporate_account: {
        findUnique: vi.fn().mockResolvedValue({
          is_active: true,
          customer: { customer_type: 'CORPORATE', is_active: true },
        }),
      },
      item_type: { findUnique: vi.fn().mockResolvedValue({ is_active: true }) },
      service_type: { findUnique: vi.fn().mockResolvedValue({ is_active: true }) },
      price_rule: {
        findFirst: vi.fn().mockResolvedValue({ id: 'existing-rule' }),
        create: vi.fn(),
      },
    };
    const prisma = {
      $transaction: vi.fn((work: (db: typeof tx) => Promise<unknown>) => work(tx)),
    } as unknown as PrismaService;
    const service = new CorporateService(prisma);
    const input = corporatePriceRuleSchema.parse({
      itemTypeId: '22222222-2222-4222-8222-222222222222',
      serviceTypeId: '33333333-3333-4333-8333-333333333333',
      unitPriceLkr: '0.00',
      effectiveFrom: '2026-12-05T10:00:00+05:30',
    });

    await expect(service.addPriceRule(actor, 'account-id', input)).rejects.toThrow(
      ConflictException,
    );
    expect(tx.price_rule.create).not.toHaveBeenCalled();
    expect(tx.price_rule.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          corporate_account_id: 'account-id',
          customer_type: 'CORPORATE',
        }),
      }),
    );
  });
});
