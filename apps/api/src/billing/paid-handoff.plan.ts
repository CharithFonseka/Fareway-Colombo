import { BadRequestException, ConflictException } from '@nestjs/common';
import type { PaidHandoffInput } from './paid-handoff.schemas.js';

type ExistingHandoffItem = {
    id: string;
    verified_qty: number | null;
    handoff_qty: number | null;
};

export function planPaidHandoff(
    existingItems: ExistingHandoffItem[],
    input: PaidHandoffInput,
) {
    const supplied = new Map(input.items.map((item) => [item.orderItemId, item]));
    if (
        existingItems.length === 0 ||
        supplied.size !== existingItems.length ||
        input.items.length !== existingItems.length
    ) {
        throw new BadRequestException('Every order item needs one final count');
    }

    const planned = existingItems.map((existing) => {
        const provided = supplied.get(existing.id);
        if (!provided) {
            throw new BadRequestException('Unknown or missing order item');
        }
        if (existing.verified_qty === null || existing.handoff_qty !== null) {
            throw new ConflictException('Item is not ready for handoff');
        }
        if (provided.handoffQuantity !== existing.verified_qty) {
            throw new ConflictException('Final count differs from verified count');
        }
        return {
            orderItemId: existing.id,
            handoffQuantity: provided.handoffQuantity,
        };
    });

    if (!planned.some((item) => item.handoffQuantity > 0)) {
        throw new ConflictException('An empty order cannot be handed off');
    }
    return planned;
}
