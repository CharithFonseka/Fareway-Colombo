import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { SettlementService } from './settlement.service.js';
import {
    confirmFolioSchema,
    corporateSettlementSchema,
    type ConfirmFolioInput,
    type CorporateSettlementInput,
} from './settlement.schemas.js';

@Controller('staff/billing')
export class SettlementController {
    constructor(
        private readonly settlement: SettlementService,
    ) { }

    @Get('stays/:id/folios')
    @Can(StaffPolicy, 'staff')
    pendingFolios(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.settlement.pendingFolios(actor, id);
    }

    @Post('folios/:id/confirm')
    @Can(StaffPolicy, 'staff')
    confirmFolio(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: confirmFolioSchema })
        input: ConfirmFolioInput,
    ) {
        return this.settlement.confirmFolio(actor, id, input);
    }

    @Post('corporate/invoices/:id/settle')
    @Can(StaffPolicy, 'staff')
    settleCorporateInvoice(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: corporateSettlementSchema })
        input: CorporateSettlementInput,
    ) {
        return this.settlement.settleCorporateInvoice(
            actor,
            id,
            input,
        );
    }
}