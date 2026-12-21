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
import { DiscountService } from './discount.service.js';
import {
    createCouponSchema,
    applyDiscountSchema,
    adjustInvoiceSchema,
    type CreateCouponInput,
    type ApplyDiscountInput,
    type AdjustInvoiceInput,
} from './discount.schemas.js';

@Controller('staff/billing')
export class DiscountController {
    constructor(private readonly discounts: DiscountService) { }

    @Get('coupons')
    @Can(StaffPolicy, 'admin')
    listCoupons(@CurrentUser() actor: StaffPrincipal) {
        return this.discounts.listCoupons(actor);
    }

    @Post('coupons')
    @Can(StaffPolicy, 'admin')
    createCoupon(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: createCouponSchema })
        input: CreateCouponInput,
    ) {
        return this.discounts.createCoupon(actor, input);
    }

    @Post('invoices/:id/discount')
    @Can(StaffPolicy, 'staff')
    applyDiscount(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: applyDiscountSchema })
        input: ApplyDiscountInput,
    ) {
        return this.discounts.applyDiscount(actor, id, input);
    }

    @Post('invoices/:id/adjust')
    @Can(StaffPolicy, 'admin')
    adjustInvoice(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: adjustInvoiceSchema })
        input: AdjustInvoiceInput,
    ) {
        return this.discounts.adjustInvoice(actor, id, input);
    }
}
