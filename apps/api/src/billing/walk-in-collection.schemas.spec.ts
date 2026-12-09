import { describe, expect, it } from 'vitest';
import { colomboBusinessDate } from './business-date.js';
import { walkInCollectionSchema } from './walk-in-collection.schemas.js';

const items = [{
    orderItemId: '11111111-1111-4111-8111-111111111111',
    handoffQuantity: 2,
}];

describe('walk-in collection input', () => {
    it('requires the card last four digits or bank reference for those methods', () => {
        expect(walkInCollectionSchema.safeParse({ items, payment: { method: 'CARD' } }).success)
            .toBe(false);
        expect(walkInCollectionSchema.safeParse({
            items, payment: { method: 'CARD', cardLast4: '1234' },
        }).success).toBe(true);
        expect(walkInCollectionSchema.safeParse({
            items, payment: { method: 'BANK_TRANSFER', bankReference: '  ' },
        }).success).toBe(false);
        expect(walkInCollectionSchema.safeParse({
            items, payment: { method: 'BANK_TRANSFER', bankReference: 'BANK-123' },
        }).success).toBe(true);
    });

    it('rejects city ledger and unrelated payment details for a walk-in', () => {
        expect(walkInCollectionSchema.safeParse({
            items, payment: { method: 'CITY_LEDGER' },
        }).success).toBe(false);
        expect(walkInCollectionSchema.safeParse({
            items, payment: { method: 'CASH', cardLast4: '1234' },
        }).success).toBe(false);
    });

    it('assigns a payment near UTC midnight to the Colombo business date', () => {
        expect(colomboBusinessDate(new Date('2026-12-08T20:00:00.000Z'))
            .toISOString()).toBe('2026-12-09T00:00:00.000Z');
    });
});
