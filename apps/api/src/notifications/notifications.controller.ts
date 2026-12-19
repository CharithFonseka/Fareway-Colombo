import {
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { NotificationsService } from './notifications.service.js';

@Controller('staff/notifications')
export class NotificationsController {
    constructor(
        private readonly notifications: NotificationsService,
    ) { }

    @Get()
    @Can(StaffPolicy, 'staff')
    list(@CurrentUser() actor: StaffPrincipal) {
        return this.notifications.list(actor);
    }

    @Post(':id/acknowledge')
    @Can(StaffPolicy, 'staff')
    acknowledge(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.notifications.acknowledge(actor, id);
    }
}