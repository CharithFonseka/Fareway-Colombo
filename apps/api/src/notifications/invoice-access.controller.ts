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

type InvoiceAccessInput = z.infer<typeof invoiceAccessSchema>;

@Public()
@Controller('corporate/invoices')
export class InvoiceAccessController {
    constructor(private readonly access: InvoiceAccessService) { }

    @Post('view')
    @Header('Cache-Control', 'no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    view(
        @Body({ schema: invoiceAccessSchema })
        input: InvoiceAccessInput,
    ) {
        return this.access.view(input.token);
    }

    @Post('history')
    @Header('Cache-Control', 'no-store')
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    history(@Body({ schema: invoiceAccessSchema }) input: InvoiceAccessInput) {
        return this.access.history(input.token);
    }
}
