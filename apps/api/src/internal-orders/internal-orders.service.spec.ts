import { UnprocessableEntityException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
    assertInternalCatalogActive,
} from './internal-orders.service.js';
import { createInternalOrderSchema } from './internal-orders.schemas.js';

const itemId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';
const tierId = '33333333-3333-4333-8333-333333333333';

const input = createInternalOrderSchema.parse({
    serviceTierId: tierId,
    items: [{ itemTypeId: itemId, serviceTypeId: serviceId, quantity: 2 }],
});

describe('internal order catalog', () => {
    it('accepts active item and service types', () => {
        expect(() =>
            assertInternalCatalogActive(
                input,
                new Set([itemId]),
                new Set([serviceId]),
            ),
        ).not.toThrow();
    });

    it('rejects an inactive service type', () => {
        expect(() =>
            assertInternalCatalogActive(
                input,
                new Set([itemId]),
                new Set(),
            ),
        ).toThrow(UnprocessableEntityException);
    });

    it('rejects duplicate item and service lines', () => {
        expect(() =>
            createInternalOrderSchema.parse({
                serviceTierId: tierId,
                items: [input.items[0], input.items[0]],
            }),
        ).toThrow();
    });
});