import { Body, Controller, Get, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CatalogService } from './catalog.service.js';
import {
    itemSchema,
    priceRuleSchema,
    serviceSchema,
    taxRateSchema,
    tierSchema,
    type ItemInput,
    type PriceRuleInput,
    type ServiceInput,
    type TaxRateInput,
    type TierInput,
} from './catalog.schemas.js';

@Controller('catalog')
export class CatalogController {
    constructor(private readonly catalog: CatalogService) { }

    @Get('items')
    @Public()
    items() {
        return this.catalog.listItems();
    }

    @Get('services')
    @Public()
    services() {
        return this.catalog.listServices();
    }

    @Get('tiers')
    @Public()
    tiers() {
        return this.catalog.listTiers();
    }

    @Post('items')
    @Can(StaffPolicy, 'admin')
    addItem(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: itemSchema }) input: ItemInput,
    ) {
        return this.catalog.addItem(actor, input);
    }

    @Post('services')
    @Can(StaffPolicy, 'admin')
    addService(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: serviceSchema }) input: ServiceInput,
    ) {
        return this.catalog.addService(actor, input);
    }

    @Post('tiers')
    @Can(StaffPolicy, 'admin')
    addTier(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: tierSchema }) input: TierInput,
    ) {
        return this.catalog.addTier(actor, input);
    }

    @Get('price-rules')
    @Can(StaffPolicy, 'admin')
    priceRules(@CurrentUser() actor: StaffPrincipal) {
        return this.catalog.listPriceRules(actor);
    }

    @Post('price-rules')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['EDIT_PRICES' as const])
    addPriceRule(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: priceRuleSchema }) input: PriceRuleInput,
    ) {
        return this.catalog.addPriceRule(actor, input);
    }

    @Get('tax-rates')
    @Can(StaffPolicy, 'admin')
    taxRates(@CurrentUser() actor: StaffPrincipal) {
        return this.catalog.listTaxRates(actor);
    }

    @Post('tax-rates')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['EDIT_PRICES' as const])
    addTaxRate(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: taxRateSchema }) input: TaxRateInput,
    ) {
        return this.catalog.addTaxRate(actor, input);
    }
}