import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { calculateFinalInvoice } from './final-invoice.js';

const id = '11111111-1111-4111-8111-111111111111';

function order() {
    return {
        tier_surcharge_percent: new Prisma.Decimal(50),
        service_tier: { name: 'Express', turnaround_hours: 24 },
        order_item: [
            {
                id,
                item_type_id: id,
                service_type_id: id,
                item_type: { name: 'Shirt' },
                service_type: { name: 'Wash, Dry & Iron' },
                verified_qty: 2,
                unit_price_lkr: new Prisma.Decimal(250),
            },
        ],
    };
}

describe('final invoice calculation', () => {
    it('adds configured tax on top of frozen prices and tier surcharge', () => {
        const bill = calculateFinalInvoice(order(), new Prisma.Decimal(10));
        expect(bill.subtotalLkr.toFixed(2)).toBe('750.00');
        expect(bill.taxLkr.toFixed(2)).toBe('75.00');
        expect(bill.totalLkr.toFixed(2)).toBe('825.00');
        expect(bill.lines.map((line) => [line.lineType, line.sourceAmountLkr.toFixed(2)]))
            .toEqual([['ITEM', '500.00'], ['TIER_SURCHARGE', '250.00']]);
    });

    it('keeps a zero-price returned item while excluding it from the charge', () => {
        const input = order();
        input.order_item.push({
            ...input.order_item[0],
            id: '22222222-2222-4222-8222-222222222222',
            item_type: { name: 'Dress' },
            verified_qty: 1,
            unit_price_lkr: new Prisma.Decimal(0),
        });
        const bill = calculateFinalInvoice(input, new Prisma.Decimal(0));
        expect(bill.totalLkr.toFixed(2)).toBe('750.00');
        expect(bill.lines.find((line) => line.description.startsWith('Dress'))
            ?.amountLkr.toFixed(2)).toBe('0.00');
    });
});
