import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { colomboBusinessDate } from './business-date.js';

export async function assertOpenBusinessDate(
    tx: Prisma.TransactionClient,
    at: Date,
) {
    const closed = await tx.day_end_close.findUnique({
        where: { business_date: colomboBusinessDate(at) },
        select: { status: true },
    });
    if (closed?.status === 'CLOSED')
        throw new ConflictException('Business date is already closed');
}
