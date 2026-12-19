import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Patch,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CorporateService } from './corporate.service.js';
import {
  corporatePriceRuleSchema,
  createCorporateAccountSchema,
  updateCorporateAccountSchema,
  type UpdateCorporateAccountInput,
  type CorporatePriceRuleInput,
  type CreateCorporateAccountInput,
} from './corporate.schemas.js';

@Controller('corporate/accounts')
export class CorporateController {
  constructor(private readonly corporate: CorporateService) {}

  @Get()
  @Can(StaffPolicy, 'admin')
  accounts(@CurrentUser() actor: StaffPrincipal) {
    return this.corporate.accounts(actor);
  }

  @Post()
  @Can(StaffPolicy, 'admin')
  createAccount(
    @CurrentUser() actor: StaffPrincipal,
    @Body({ schema: createCorporateAccountSchema })
    input: CreateCorporateAccountInput,
  ) {
    return this.corporate.createAccount(actor, input);
  }

  @Get(':id/price-rules')
  @Can(StaffPolicy, 'admin')
  priceRules(
    @CurrentUser() actor: StaffPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.corporate.priceRules(actor, id);
  }

  @Patch(':id')
  @Can(StaffPolicy, 'admin')
  updateAccount(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: updateCorporateAccountSchema }) input: UpdateCorporateAccountInput) {
    return this.corporate.updateAccount(actor, id, input);
  }

  @Post(':id/price-rules')
  @Can(StaffPolicy, 'admin')
  @Can(StaffPolicy, 'permission', () => ['EDIT_PRICES' as const])
  addPriceRule(
    @CurrentUser() actor: StaffPrincipal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: corporatePriceRuleSchema })
    input: CorporatePriceRuleInput,
  ) {
    return this.corporate.addPriceRule(actor, id, input);
  }
}
