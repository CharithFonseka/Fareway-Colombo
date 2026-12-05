import {
    BadRequestException,
    ConflictException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { describe, expect, it } from 'vitest';
import {
    assertInternalReady,
    planInternalHandoff,
} from './internal-completion.service.js';
import { collectInternalOrderSchema } from './internal-completion.schemas.js';

const itemId = '11111111-1111-4111-8111-111111111111';
const receivedAt = new Date('2026-12-05T10:00:00.000Z');
const dueAt = new Date('2026-12-06T10:00:00.000Z');

describe('internal completion checks', () => {
    it('allows free, verified items with resolved issues to become ready', () => {
        expect(() =>
            assertInternalReady({
                received_at: receivedAt,
                due_at: dueAt,
                order_item: [
                    {
                        verified_qty: 2,
                        is_free: true,
                        unit_price_lkr: new Prisma.Decimal(0),
                        item_issue: [{ resolved_at: receivedAt }],
                    },
                ],
            }),
        ).not.toThrow();
    });

    it('holds ready for an unresolved issue', () => {
        expect(() =>
            assertInternalReady({
                received_at: receivedAt,
                due_at: dueAt,
                order_item: [
                    {
                        verified_qty: 2,
                        is_free: true,
                        unit_price_lkr: new Prisma.Decimal(0),
                        item_issue: [{ resolved_at: null }],
                    },
                ],
            }),
        ).toThrow(ConflictException);
    });

    it('rejects a mismatched final count', () => {
        const input = collectInternalOrderSchema.parse({
            items: [{ orderItemId: itemId, handoffQuantity: 1 }],
        });

        expect(() =>
            planInternalHandoff(
                [{ id: itemId, verified_qty: 2, handoff_qty: null }],
                input,
            ),
        ).toThrow(ConflictException);
    });

    it('requires a final count for every item', () => {
        const input = collectInternalOrderSchema.parse({
            items: [{ orderItemId: itemId, handoffQuantity: 2 }],
        });

        expect(() =>
            planInternalHandoff(
                [
                    { id: itemId, verified_qty: 2, handoff_qty: null },
                    {
                        id: '22222222-2222-4222-8222-222222222222',
                        verified_qty: 1,
                        handoff_qty: null,
                    },
                ],
                input,
            ),
        ).toThrow(BadRequestException);
    });
});