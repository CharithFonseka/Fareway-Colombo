import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Throttle } from '@nestjs/throttler';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { CorporateOrdersService } from './corporate-orders.service.js';
import {
  submitCorporateOrderSchema,
  type SubmitCorporateOrderInput,
  submitCorporateQrOrderSchema,
  type SubmitCorporateQrOrderInput,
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

@Public()
@Controller('corporate/orders')
export class CorporateQrOrdersController {
  constructor(private readonly orders: CorporateOrdersService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  submit(@Body({ schema: submitCorporateQrOrderSchema }) input: SubmitCorporateQrOrderInput) {
    return this.orders.submitQr(input);
  }
}
