import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CatalogService } from './catalog.service.js';
import {
    itemSchema,
    priceRuleSchema,
    replacePriceRuleSchema,
    serviceSchema,
    taxRateSchema,
    tierSchema,
    updateItemSchema,
    updateServiceSchema,
    updateTierSchema,
    type ItemInput,
    type PriceRuleInput,
    type ReplacePriceRuleInput,
    type ServiceInput,
    type TaxRateInput,
    type TierInput,
    type UpdateItemInput,
    type UpdateServiceInput,
    type UpdateTierInput,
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

    @Get('admin')
    @Can(StaffPolicy, 'admin')
    adminCatalog(@CurrentUser() actor: StaffPrincipal) {
        return this.catalog.adminCatalog(actor);
    }

    @Patch('items/:id')
    @Can(StaffPolicy, 'admin')
    updateItem(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: updateItemSchema }) input: UpdateItemInput,
    ) {
        return this.catalog.updateItem(actor, id, input);
    }

    @Patch('services/:id')
    @Can(StaffPolicy, 'admin')
    updateService(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: updateServiceSchema }) input: UpdateServiceInput,
    ) {
        return this.catalog.updateService(actor, id, input);
    }

    @Patch('tiers/:id')
    @Can(StaffPolicy, 'admin')
    updateTier(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: updateTierSchema }) input: UpdateTierInput,
    ) {
        return this.catalog.updateTier(actor, id, input);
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
    @Can(StaffPolicy, 'permission', () => ['EDIT_PRICES' as const])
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

    @Post('price-rules/:id/replace')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['EDIT_PRICES' as const])
    replacePriceRule(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: replacePriceRuleSchema }) input: ReplacePriceRuleInput,
    ) {
        return this.catalog.replacePriceRule(actor, id, input);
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
