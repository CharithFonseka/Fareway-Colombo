import {
    Body,
    Controller,
    Get,
    Header,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
} from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { WorkspaceService } from './workspace.service.js';
import {
    corporateIdentitySchema,
    qrSchema,
    quoteSchema,
    orderSearchSchema,
    customerSearchSchema,
    type CustomerSearchInput,
    invoiceSearchSchema,
    type InvoiceSearchInput,
    auditSearchSchema,
    deliverySearchSchema,
    type AuditSearchInput,
    type DeliverySearchInput,
    searchSchema,
    staffQuoteSchema,
    staffAvailabilitySchema,
    type SearchInput,
    type OrderSearchInput,
} from './workspace.schemas.js';

@Controller('ordering')
@Public()
export class OrderingLookupController {
    constructor(private readonly workspace: WorkspaceService) {}

    // Scanning and opening an order can each resolve the same QR. Use the
    // standard read limit so 50 guests can open forms on shared hotel Wi-Fi.
    @Post('qr')
    @Header('Cache-Control', 'no-store')
    resolveQr(@Body({ schema: qrSchema }) input: z.infer<typeof qrSchema>) {
        return this.workspace.orderingContext(input.qrToken);
    }

    @Post('corporate-identity')
    @Header('Cache-Control', 'no-store')
    @Throttle({ default: { limit: 5, ttl: 60000 } })
    validateCorporate(
        @Body({ schema: corporateIdentitySchema })
        input: z.infer<typeof corporateIdentitySchema>,
    ) {
        return this.workspace.validateCorporate(
            input.qrToken,
            input.registeredEmail,
        );
    }

    @Post('quote')
    @Throttle({ default: { limit: 30, ttl: 60000 } })
    @Header('Cache-Control', 'no-store')
    quote(@Body({ schema: quoteSchema }) input: z.infer<typeof quoteSchema>) {
        return this.workspace.quote(input);
    }
}

@Controller('staff/workspace')
@Can(StaffPolicy, 'staff')
export class WorkspaceController {
    constructor(private readonly workspace: WorkspaceService) {}

    @Get('available-services')
    @Header('Cache-Control', 'no-store')
    availableServices(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: staffAvailabilitySchema }) input: z.infer<typeof staffAvailabilitySchema>,
    ) {
        return this.workspace.staffAvailability(actor, input);
    }

    @Get('orders')
    @Header('Cache-Control', 'no-store')
    orders(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: orderSearchSchema }) q: OrderSearchInput,
    ) {
        return this.workspace.orders(actor, q);
    }

    @Get('counter-summary')
    @Header('Cache-Control','no-store')
    counterSummary(@CurrentUser() actor: StaffPrincipal) {
        return this.workspace.counterSummary(actor);
    }

    @Post('quote')
    @Header('Cache-Control', 'no-store')
    quote(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: staffQuoteSchema })
        input: z.infer<typeof staffQuoteSchema>,
    ) {
        return this.workspace.staffQuote(actor, input);
    }

    @Get('orders/:id')
    @Header('Cache-Control', 'no-store')
    order(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.workspace.order(actor, id);
    }

    @Get('assigned-stays')
    @Header('Cache-Control', 'no-store')
    stays(@CurrentUser() actor: StaffPrincipal) {
        return this.workspace.assignedStays(actor);
    }

    @Get('customers')
    @Header('Cache-Control', 'no-store')
    customers(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: customerSearchSchema }) q: CustomerSearchInput,
    ) {
        return this.workspace.customers(actor, q);
    }

    @Get('invoices')
    @Header('Cache-Control', 'no-store')
    invoices(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: invoiceSearchSchema }) q: InvoiceSearchInput,
    ) {
        return this.workspace.invoices(actor, q);
    }

    @Get('invoices/:id')
    @Header('Cache-Control', 'no-store')
    invoice(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.workspace.invoice(actor, id);
    }

    @Get('dashboard')
    @Header('Cache-Control', 'no-store')
    dashboard(@CurrentUser() actor: StaffPrincipal) {
        return this.workspace.dashboard(actor);
    }

    @Get('approvals')
    @Header('Cache-Control', 'no-store')
    approvals(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: searchSchema }) q: SearchInput,
    ) {
        return this.workspace.approvals(actor, q);
    }

    @Get('qr-codes')
    @Header('Cache-Control', 'no-store')
    qrCodes(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: searchSchema }) q: SearchInput,
    ) {
        return this.workspace.qrDirectory(actor, q);
    }

    @Get('audit')
    @Header('Cache-Control', 'no-store')
    audit(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: auditSearchSchema }) q: AuditSearchInput,
    ) {
        return this.workspace.audit(actor, q);
    }

    @Get('notification-delivery')
    @Header('Cache-Control', 'no-store')
    notificationDelivery(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: deliverySearchSchema }) q: DeliverySearchInput,
    ) {
        return this.workspace.deliveryLog(actor, q);
    }

    @Get('notification-delivery/summary')
    @Header('Cache-Control', 'no-store')
    notificationSummary(@CurrentUser() actor: StaffPrincipal) {
        return this.workspace.deliverySummary(actor);
    }

    @Get('audit/filters')
    @Header('Cache-Control', 'no-store')
    auditFilters(@CurrentUser() actor: StaffPrincipal) {
        return this.workspace.auditFilters(actor);
    }
}
