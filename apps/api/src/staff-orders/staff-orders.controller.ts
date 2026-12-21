import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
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
    notificationPreferenceSchema,
    updateCustomerSchema,
    type UpdateCustomerInput,
    type NotificationPreferenceInput,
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

    @Get('customers')
    @Can(StaffPolicy, 'admin')
    customers(@CurrentUser() actor: StaffPrincipal) { return this.orders.listCustomers(actor); }

    @Patch('customers/:id')
    @Can(StaffPolicy, 'admin')
    updateCustomer(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: updateCustomerSchema }) input: UpdateCustomerInput) { return this.orders.updateCustomer(actor, id, input); }

    @Patch('customers/:id/notification-preference')
    @Can(StaffPolicy, 'admin')
    preference(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: notificationPreferenceSchema }) input: NotificationPreferenceInput) {
        return this.orders.setNotificationPreference(actor, id, input.channel);
    }
}
