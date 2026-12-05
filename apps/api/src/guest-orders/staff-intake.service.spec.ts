import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { buildIntakePlan } from './staff-intake.service.js';
import { verifyIntakeSchema } from './staff-intake.schemas.js';

const itemId = '11111111-1111-4111-8111-111111111111';
const receivedAt = new Date('2026-12-05T10:00:00.000Z');

describe('physical intake plan', () => {
    it('starts the due time at physical receipt', () => {
        const input = verifyIntakeSchema.parse({
            items: [{ orderItemId: itemId, verifiedQuantity: 2 }],
        });

        const plan = buildIntakePlan(
            [{ id: itemId, declared_qty: 2 }],
            input,
            receivedAt,
            24,
        );

        expect(plan.dueAt.toISOString()).toBe('2026-12-06T10:00:00.000Z');
    });

    it('requires a reason and missing-item note for a lower count', () => {
        const input = verifyIntakeSchema.parse({
            items: [
                {
                    orderItemId: itemId,
                    verifiedQuantity: 1,
                    correctionReason: 'One item was absent',
                },
            ],
        });

        expect(() =>
            buildIntakePlan(
                [{ id: itemId, declared_qty: 2 }],
                input,
                receivedAt,
                24,
            ),
        ).toThrow(BadRequestException);
    });

    it('accepts a documented count correction', () => {
        const input = verifyIntakeSchema.parse({
            items: [
                {
                    orderItemId: itemId,
                    verifiedQuantity: 1,
                    correctionReason: 'One item was absent',
                    issues: [{ type: 'MISSING', note: 'One shirt was absent' }],
                },
            ],
        });

        const plan = buildIntakePlan(
            [{ id: itemId, declared_qty: 2 }],
            input,
            receivedAt,
            24,
        );

        expect(plan.lines[0].verifiedQuantity).toBe(1);
        expect(plan.lines[0].issues[0].type).toBe('MISSING');
    });

    it('rejects incomplete verification', () => {
        const input = verifyIntakeSchema.parse({
            items: [{ orderItemId: itemId, verifiedQuantity: 2 }],
        });

        expect(() =>
            buildIntakePlan(
                [
                    { id: itemId, declared_qty: 2 },
                    {
                        id: '22222222-2222-4222-8222-222222222222',
                        declared_qty: 1,
                    },
                ],
                input,
                receivedAt,
                24,
            ),
        ).toThrow(BadRequestException);
    });

    it('requires a photo key for damage and stains', () => {
        expect(() =>
            verifyIntakeSchema.parse({
                items: [
                    {
                        orderItemId: itemId,
                        verifiedQuantity: 2,
                        issues: [{ type: 'DAMAGED', note: 'Torn sleeve' }],
                    },
                ],
            }),
        ).toThrow();
    });
});