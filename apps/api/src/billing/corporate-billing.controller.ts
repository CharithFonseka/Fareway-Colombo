import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CorporateBillingService } from './corporate-billing.service.js';
import {
    issueCorporateInvoiceSchema,
    type IssueCorporateInvoiceInput,
} from './corporate-billing.schemas.js';
import {
    paidHandoffSchema,
    type PaidHandoffInput,
} from './paid-handoff.schemas.js';

@Controller('staff/corporate/orders')
export class CorporateHandoffController {
    constructor(private readonly billing: CorporateBillingService) {}

    @Post(':id/collect')
    @Can(StaffPolicy, 'staff')
    collect(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: paidHandoffSchema })
        input: PaidHandoffInput,
    ) {
        return this.billing.collect(actor, id, input);
    }
}

@Controller('corporate/accounts')
export class CorporateInvoiceController {
    constructor(private readonly billing: CorporateBillingService) {}

    @Post(':id/invoices/preview')
    @Can(StaffPolicy, 'admin')
    previewInvoice(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: issueCorporateInvoiceSchema })
        input: IssueCorporateInvoiceInput,
    ) {
        return this.billing.previewInvoice(actor, id, input);
    }

    @Post(':id/invoices')
    @Can(StaffPolicy, 'admin')
    issueInvoice(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: issueCorporateInvoiceSchema })
        input: IssueCorporateInvoiceInput,
    ) {
        return this.billing.issueInvoice(actor, id, input);
    }
}
