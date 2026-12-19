import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { StaffOrdersService } from './staff-orders.service.js';
import {
    staffGuestOrderSchema,
    staffWalkInOrderSchema,
    type StaffGuestOrderInput,
    type StaffWalkInOrderInput,
} from './staff-orders.schemas.js';

@Controller('staff/orders')
export class StaffOrdersController {
    constructor(private readonly orders: StaffOrdersService) { }

    @Post('guest')
    @Can(StaffPolicy, 'staff')
    guest(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: staffGuestOrderSchema })
        input: StaffGuestOrderInput,
    ) {
        return this.orders.submitGuest(actor, input);
    }

    @Post('walk-in')
    @Can(StaffPolicy, 'staff')
    walkIn(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: staffWalkInOrderSchema })
        input: StaffWalkInOrderInput,
    ) {
        return this.orders.submitWalkIn(actor, input);
    }
}