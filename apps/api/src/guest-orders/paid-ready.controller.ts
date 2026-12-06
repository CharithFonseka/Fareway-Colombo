import { Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { PaidReadyService } from './paid-ready.service.js';

@Controller('staff/processing/orders')
export class PaidReadyController {
    constructor(private readonly ready: PaidReadyService) {}

    @Post(':id/ready')
    @Can(StaffPolicy, 'staff')
    markReady(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.ready.markReady(actor, id);
    }

    @Get(':id/preview')
    @Can(StaffPolicy, 'staff')
    preview(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.ready.preview(actor, id);
    }
}
