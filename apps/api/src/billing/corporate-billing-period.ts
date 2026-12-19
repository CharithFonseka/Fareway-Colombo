import { BadRequestException, ConflictException } from '@nestjs/common';
import { colomboBusinessDate } from './business-date.js';

const DAY_MS = 86_400_000;

export function corporateBillingPeriod(
    cycle: string,
    periodStart: string,
    now: Date,
) {
    if (cycle !== 'DAILY' && cycle !== 'MONTHLY') {
        throw new ConflictException('Invalid corporate billing cycle');
    }

    const startDate = new Date(`${periodStart}T00:00:00.000Z`);
    if (
        Number.isNaN(startDate.getTime()) ||
        startDate.toISOString().slice(0, 10) !== periodStart
    ) {
        throw new BadRequestException('Invalid period start date');
    }

    const [year, month, day] = periodStart.split('-').map(Number);
    if (cycle === 'MONTHLY' && day !== 1) {
        throw new BadRequestException(
            'A monthly period must start on the first day of the month',
        );
    }

    const endExclusiveDate =
        cycle === 'DAILY'
            ? new Date(Date.UTC(year, month - 1, day + 1))
            : new Date(Date.UTC(year, month, 1));

    // A cycle can be invoiced only after its last Colombo calendar day.
    if (colomboBusinessDate(now).getTime() < endExclusiveDate.getTime()) {
        throw new ConflictException('Billing period is still open');
    }

    const endDate = new Date(endExclusiveDate.getTime() - DAY_MS);
    const endExclusiveText = endExclusiveDate.toISOString().slice(0, 10);

    return {
        startDate,
        endDate,
        startInstant: new Date(`${periodStart}T00:00:00+05:30`),
        endExclusiveInstant: new Date(
            `${endExclusiveText}T00:00:00+05:30`,
        ),
    };
}