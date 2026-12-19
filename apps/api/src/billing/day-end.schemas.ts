import { z } from 'zod';

const lkr = z.string().regex(
    /^(0|[1-9]\d{0,9})(\.\d{1,2})?$/,
);

export const openDaySchema = z.strictObject({
    businessDate: z.iso.date(),
    openingFloatLkr: lkr,
    tasks: z.array(
        z.string().trim().min(1).max(120),
    ).min(1).max(50),
});

export const closeDaySchema = z.strictObject({
    countedCashLkr: lkr,
});

export type OpenDayInput = z.infer<typeof openDaySchema>;
export type CloseDayInput = z.infer<typeof closeDaySchema>;