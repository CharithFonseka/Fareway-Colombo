import {
    ConflictException,
    UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { isSupportedIntakeOrder } from '../guest-orders/staff-intake.service.js';
import { isSupportedProcessingOrder } from '../guest-orders/processing.service.js';
import { assertWalkInCancelable } from './walk-in-orders.service.js';

const counterOrder = {
    source: 'QR',
    guest_stay_id: null,
    is_internal: false,
    qr_code: { qr_kind: 'COUNTER' },
    customer: { customer_type: 'WALK_IN' },
};

describe('walk-in workflow guards', () => {
    it('accepts a counter walk-in for intake and processing', () => {
        expect(isSupportedIntakeOrder(counterOrder)).toBe(true);
        expect(isSupportedProcessingOrder(counterOrder)).toBe(true);
    });

    it('rejects a counter QR with the wrong customer type', () => {
        const wrongCustomer = {
            ...counterOrder,
            customer: { customer_type: 'GUEST' },
        };

        expect(isSupportedIntakeOrder(wrongCustomer)).toBe(false);
        expect(isSupportedProcessingOrder(wrongCustomer)).toBe(false);
    });

    it('accepts staff-assisted walk-ins and corporate counter QR orders', () => {
        for (const order of [
            { ...counterOrder, source: 'STAFF', qr_code: null },
            { ...counterOrder, customer: { customer_type: 'CORPORATE' } },
            { ...counterOrder, source: 'STAFF', qr_code: null, guest_stay_id: 'stay', customer: { customer_type: 'GUEST' } },
        ]) {
            expect(isSupportedIntakeOrder(order)).toBe(true);
            expect(isSupportedProcessingOrder(order)).toBe(true);
        }
    });

    it('allows cancellation only before receipt', () => {
        expect(() =>
            assertWalkInCancelable(
                { status: 'REQUESTED', tracking_expires_at: null },
                new Date(),
            ),
        ).not.toThrow();

        expect(() =>
            assertWalkInCancelable(
                { status: 'RECEIVED', tracking_expires_at: null },
                new Date(),
            ),
        ).toThrow(ConflictException);
    });

    it('rejects an expired tracking token', () => {
        expect(() =>
            assertWalkInCancelable(
                {
                    status: 'REQUESTED',
                    tracking_expires_at: new Date('2026-01-01T00:00:00Z'),
                },
                new Date('2026-01-02T00:00:00Z'),
            ),
        ).toThrow(UnauthorizedException);
    });
});
