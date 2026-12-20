import {
    Body,
    Controller,
    Header,
    Post,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { InvoiceAccessService } from './invoice-access.service.js';

const invoiceAccessSchema = z.strictObject({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
const invoiceViewSchema = invoiceAccessSchema.extend({ invoiceNo: z.string().trim().min(1).max(30).optional() });

type InvoiceAccessInput = z.infer<typeof invoiceAccessSchema>;

@Public()
@Controller('corporate/invoices')
export class InvoiceAccessController {
    constructor(private readonly access: InvoiceAccessService) { }

    @Post('view')
    @Header('Cache-Control', 'no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    view(
        @Body({ schema: invoiceViewSchema })
        input: z.infer<typeof invoiceViewSchema>,
    ) {
        return input.invoiceNo ? this.access.viewForAccount(input.token, input.invoiceNo) : this.access.view(input.token);
    }

    @Post('history')
    @Header('Cache-Control', 'no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    history(@Body({ schema: invoiceAccessSchema }) input: InvoiceAccessInput) {
        return this.access.history(input.token);
    }
}
