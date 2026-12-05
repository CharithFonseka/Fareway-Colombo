import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CorporateOrdersService } from './corporate-orders.service.js';
import {
  submitCorporateOrderSchema,
  type SubmitCorporateOrderInput,
} from './corporate-orders.schemas.js';

@Controller('staff/corporate/orders')
export class CorporateOrdersController {
  constructor(private readonly orders: CorporateOrdersService) {}

  @Post()
  @Can(StaffPolicy, 'staff')
  submit(
    @CurrentUser() actor: StaffPrincipal,
    @Body({ schema: submitCorporateOrderSchema })
    input: SubmitCorporateOrderInput,
  ) {
    return this.orders.submit(actor, input);
  }
}
