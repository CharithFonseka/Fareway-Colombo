import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { z } from 'zod';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { StaffPolicy } from '../auth/staff.policy.js';
import { ConsolidatedBillService } from './consolidated-bill.service.js';

const consolidatedSchema = z.strictObject({
    invoiceIds: z
        .array(z.uuid())
        .min(2)
        .max(100)
        .refine((ids) => new Set(ids).size === ids.length, 'Duplicate invoice'),
});
type ConsolidatedInput = z.infer<typeof consolidatedSchema>;

@Controller('staff/billing')
export class ConsolidatedBillController {
    constructor(private readonly bills: ConsolidatedBillService) {}
    @Post('consolidated-bill')
    @Can(StaffPolicy, 'staff')
    generate(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: consolidatedSchema }) input: ConsolidatedInput,
    ) {
        return this.bills.generate(actor, input.invoiceIds);
    }
}
