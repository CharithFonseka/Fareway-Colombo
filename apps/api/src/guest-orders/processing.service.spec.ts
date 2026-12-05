import { ConflictException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { assertStartable } from './processing.service.js';

const receivedAt = new Date('2026-12-05T10:00:00.000Z');
const dueAt = new Date('2026-12-06T10:00:00.000Z');

describe('processing start checks', () => {
    it('accepts a physically verified order', () => {
        expect(() =>
            assertStartable({
                received_at: receivedAt,
                due_at: dueAt,
                order_item: [{ verified_qty: 2 }, { verified_qty: 0 }],
            }),
        ).not.toThrow();
    });

    it('rejects an unverified item', () => {
        expect(() =>
            assertStartable({
                received_at: receivedAt,
                due_at: dueAt,
                order_item: [{ verified_qty: null }],
            }),
        ).toThrow(ConflictException);
    });

    it('rejects an order with no received items', () => {
        expect(() =>
            assertStartable({
                received_at: receivedAt,
                due_at: dueAt,
                order_item: [{ verified_qty: 0 }],
            }),
        ).toThrow(ConflictException);
    });
});