import { BadRequestException, ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { planPaidHandoff } from './paid-handoff.plan.js';
import { paidHandoffSchema } from './paid-handoff.schemas.js';

const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';
const existing = [
    { id: first, verified_qty: 2, handoff_qty: null },
    { id: second, verified_qty: 0, handoff_qty: null },
];

describe('paid handoff counts', () => {
    it('accepts one exact final count for every line, including zero-count lines', () => {
        const input = paidHandoffSchema.parse({ items: [
            { orderItemId: second, handoffQuantity: 0 },
            { orderItemId: first, handoffQuantity: 2 },
        ] });
        expect(planPaidHandoff(existing, input)).toEqual([
            { orderItemId: first, handoffQuantity: 2 },
            { orderItemId: second, handoffQuantity: 0 },
        ]);
    });

    it('rejects missing, unknown, and duplicate lines', () => {
        for (const items of [
            [{ orderItemId: first, handoffQuantity: 2 }],
            [
                { orderItemId: first, handoffQuantity: 2 },
                { orderItemId: first, handoffQuantity: 2 },
            ],
            [
                { orderItemId: first, handoffQuantity: 2 },
                { orderItemId: '33333333-3333-4333-8333-333333333333', handoffQuantity: 0 },
            ],
        ]) {
            expect(() => planPaidHandoff(existing, paidHandoffSchema.parse({ items })))
                .toThrow(BadRequestException);
        }
    });

    it('holds mismatches and already checked items', () => {
        expect(() => planPaidHandoff(existing, paidHandoffSchema.parse({ items: [
            { orderItemId: first, handoffQuantity: 1 },
            { orderItemId: second, handoffQuantity: 0 },
        ] }))).toThrow(ConflictException);
        expect(() => planPaidHandoff(
            [{ id: first, verified_qty: 2, handoff_qty: 2 }],
            paidHandoffSchema.parse({ items: [{ orderItemId: first, handoffQuantity: 2 }] }),
        )).toThrow(ConflictException);
    });
});
