import { describe, expect, it } from 'vitest';
import {
  corporatePriceRuleSchema,
  createCorporateAccountSchema,
} from './corporate.schemas.js';

const itemId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';

describe('corporate configuration input', () => {
  it('normalizes the registered email', () => {
    const input = createCorporateAccountSchema.parse({
      name: 'Example Company',
      registeredEmail: '  Accounts@Example.COM  ',
      billingCycle: 'MONTHLY',
      creditDays: 0,
    });

    expect(input.registeredEmail).toBe('accounts@example.com');
  });

  it('requires an explicit billing cycle and credit period', () => {
    expect(() =>
      createCorporateAccountSchema.parse({
        name: 'Example Company',
        registeredEmail: 'accounts@example.com',
      }),
    ).toThrow();
  });

  it('rejects excess price precision and invalid dates', () => {
    const base = {
      itemTypeId: itemId,
      serviceTypeId: serviceId,
      effectiveFrom: '2026-12-05T10:00:00+05:30',
    };

    expect(() =>
      corporatePriceRuleSchema.parse({
        ...base,
        unitPriceLkr: '1.234',
      }),
    ).toThrow();

    expect(() =>
      corporatePriceRuleSchema.parse({
        ...base,
        unitPriceLkr: '0.00',
        effectiveUntil: base.effectiveFrom,
      }),
    ).toThrow();
  });
});
