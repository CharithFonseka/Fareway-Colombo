import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { OverdueOrdersService } from './overdue-orders.service.js';

@Controller('staff/overdue-orders')
export class OverdueOrdersController {
    constructor(
        private readonly overdue: OverdueOrdersService,
    ) { }

    @Get()
    @Can(StaffPolicy, 'admin')
    list(@CurrentUser() actor: StaffPrincipal) {
        return this.overdue.listOverdue(actor);
    }
}