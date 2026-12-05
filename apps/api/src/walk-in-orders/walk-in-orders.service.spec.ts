import {
    BadRequestException,
    UnprocessableEntityException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
    normalizeWalkInMobile,
    requireOnePriceRule,
} from './walk-in-orders.service.js';
import { submitWalkInOrderSchema } from './walk-in-orders.schemas.js';

const itemId = '11111111-1111-4111-8111-111111111111';
const serviceId = '22222222-2222-4222-8222-222222222222';
const tierId = '33333333-3333-4333-8333-333333333333';

describe('walk-in submission checks', () => {
    it('normalizes an international mobile number', () => {
        expect(normalizeWalkInMobile('+94 (77) 123-4567')).toBe(
            '+94771234567',
        );
    });

    it('rejects a number without an international prefix', () => {
        expect(() => normalizeWalkInMobile('0771234567')).toThrow(
            BadRequestException,
        );
    });

    it('requires exactly one current price rule', () => {
        expect(requireOnePriceRule([{ id: 'rule-1' }])).toEqual({
            id: 'rule-1',
        });
        expect(() => requireOnePriceRule([])).toThrow(
            UnprocessableEntityException,
        );
        expect(() =>
            requireOnePriceRule([{ id: 'rule-1' }, { id: 'rule-2' }]),
        ).toThrow(UnprocessableEntityException);
    });

    it('rejects duplicate item and service lines', () => {
        const line = {
            itemTypeId: itemId,
            serviceTypeId: serviceId,
            quantity: 1,
        };

        expect(() =>
            submitWalkInOrderSchema.parse({
                qrToken: 'counter-token',
                name: 'Customer',
                mobile: '+94771234567',
                serviceTierId: tierId,
                items: [line, line],
            }),
        ).toThrow();
    });
});