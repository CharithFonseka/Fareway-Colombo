import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { calculateReadyPreview } from './ready-preview.js';

const id = '11111111-1111-4111-8111-111111111111';

function order(quantity: number | null, price: string, surcharge: string) {
    return {
        tier_surcharge_percent: new Prisma.Decimal(surcharge),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [{
            id,
            item_type_id: id,
            service_type_id: id,
            item_type: { name: 'Shirt' },
            service_type: { name: 'Wash, Dry & Iron' },
            verified_qty: quantity,
            unit_price_lkr: new Prisma.Decimal(price),
        }],
    };
}

describe('READY price preview', () => {
    it('uses verified quantity and frozen unit price with the saved tier percent', () => {
        const preview = calculateReadyPreview(order(2, '250.00', '50.00'));

        expect(preview).toMatchObject({
            finalInvoice: false,
            taxCalculated: false,
            subtotalLkr: '500.00',
            tierSurchargeLkr: '250.00',
            totalBeforeTaxAdjustmentLkr: '750.00',
            lines: [{
                verifiedQuantity: 2,
                unitPriceLkr: '250.00',
                amountLkr: '500.00',
            }],
        });
    });

    it('rounds the order surcharge once to two decimal places', () => {
        const preview = calculateReadyPreview(order(1, '0.01', '50.00'));
        expect(preview.tierSurchargeLkr).toBe('0.01');
        expect(preview.totalBeforeTaxAdjustmentLkr).toBe('0.02');
    });

    it('adds all verified lines before applying the tier surcharge', () => {
        const input = order(2, '250.00', '50.00');
        input.order_item.push({
            ...input.order_item[0],
            id: '22222222-2222-4222-8222-222222222222',
            item_type: { name: 'T-shirt' },
            verified_qty: 1,
            unit_price_lkr: new Prisma.Decimal(150),
        });

        const preview = calculateReadyPreview(input);
        expect(preview.subtotalLkr).toBe('650.00');
        expect(preview.tierSurchargeLkr).toBe('325.00');
        expect(preview.totalBeforeTaxAdjustmentLkr).toBe('975.00');
    });

    it('rejects an order without a positive verified count', () => {
        expect(() => calculateReadyPreview(order(0, '250.00', '0')))
            .toThrow(ConflictException);
        expect(() => calculateReadyPreview(order(null, '250.00', '0')))
            .toThrow(ConflictException);
    });
});
