import {
    BadRequestException,
    ConflictException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { corporateBillingPeriod } from './corporate-billing-period.js';

describe('corporate billing periods', () => {
    const now = new Date('2026-12-02T06:00:00.000Z');

    it('calculates a completed daily billing period', () => {
        const period = corporateBillingPeriod(
            'DAILY', '2026-12-01', now,
        );

        expect(period.startInstant.toISOString())
            .toBe('2026-11-30T18:30:00.000Z');

        expect(period.endExclusiveInstant.toISOString())
            .toBe('2026-12-01T18:30:00.000Z');
    });

    it('requires monthly billing to start on day one', () => {
        expect(() => corporateBillingPeriod(
            'MONTHLY', '2026-11-02', now,
        )).toThrow(BadRequestException);
    });

    it('rejects unfinished monthly billing periods', () => {
        expect(() => corporateBillingPeriod(
            'MONTHLY', '2026-12-01', now,
        )).toThrow(ConflictException);
    });
});