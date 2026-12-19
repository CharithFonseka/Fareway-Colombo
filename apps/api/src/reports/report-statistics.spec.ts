import { describe, expect, it } from 'vitest';
import { calculateOrderStatistics } from './report-statistics.js';

describe('order statistics', () => {
    it('groups submitted and completed orders by customer type and source', () => {
        const guestQr = { customerType: 'GUEST', source: 'QR' };
        const guestStaff = { customerType: 'GUEST', source: 'STAFF' };
        const internal = { customerType: 'INTERNAL', source: 'STAFF' };
        const corporate = { customerType: 'CORPORATE', source: 'STAFF' };

        const statistics = calculateOrderStatistics(
            [guestQr, guestQr, guestStaff, corporate],
            [
                { ...guestQr, turnaroundHours: 12, completedLate: false },
                { ...guestQr, turnaroundHours: 26, completedLate: true },
                { ...guestQr, turnaroundHours: null, completedLate: false },
                { ...guestStaff, turnaroundHours: 8, completedLate: false },
                { ...internal, turnaroundHours: null, completedLate: true },
            ],
        );

        expect(statistics).toEqual([
            {
                ...guestQr,
                submittedCount: 2,
                completedCount: 3,
                lateCount: 1,
                averageTurnaroundHours: 19,
            },
            {
                ...guestStaff,
                submittedCount: 1,
                completedCount: 1,
                lateCount: 0,
                averageTurnaroundHours: 8,
            },
            {
                ...corporate,
                submittedCount: 1,
                completedCount: 0,
                lateCount: 0,
                averageTurnaroundHours: null,
            },
            {
                ...internal,
                submittedCount: 0,
                completedCount: 1,
                lateCount: 1,
                averageTurnaroundHours: null,
            },
        ]);
    });

    it('returns no groups for an empty reporting period', () => {
        expect(calculateOrderStatistics([], [])).toEqual([]);
    });
});
