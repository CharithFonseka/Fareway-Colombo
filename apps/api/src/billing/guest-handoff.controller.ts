import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { GuestHandoffService } from './guest-handoff.service.js';
import { paidHandoffSchema, type PaidHandoffInput } from './paid-handoff.schemas.js';

@Controller('staff/guest/orders')
export class GuestHandoffController {
    constructor(private readonly handoff: GuestHandoffService) {}

    @Post(':id/deliver')
    @Can(StaffPolicy, 'staff')
    deliver(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: paidHandoffSchema }) input: PaidHandoffInput,
    ) {
        return this.handoff.deliver(actor, id, input);
    }
}
