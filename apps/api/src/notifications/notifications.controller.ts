import { Controller, Get, Param, ParseUUIDPipe, Post, Query, Body, Header } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { NotificationsService } from './notifications.service.js';
import { z } from 'zod';

const inboxSchema = z.object({
    offset: z.coerce.number().int().min(0).max(1000000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(100),
    status: z.enum(['PENDING', 'SENT']).optional(),
    actionNeeded: z.literal('true').optional(),
});
const acknowledgeSchema = z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) });

@Controller('staff/notifications')
export class NotificationsController {
    constructor(private readonly notifications: NotificationsService) {}

    @Get()
    @Can(StaffPolicy, 'staff')
    @Header('Cache-Control', 'no-store')
    list(
        @CurrentUser() actor: StaffPrincipal,
        @Query({ schema: inboxSchema }) query: z.infer<typeof inboxSchema>,
    ) {
        return this.notifications.list(actor, query);
    }

    @Get('summary')
    @Can(StaffPolicy, 'staff')
    @Header('Cache-Control', 'no-store')
    summary(@CurrentUser() actor: StaffPrincipal) {
        return this.notifications.summary(actor);
    }

    @Post('acknowledge')
    @Can(StaffPolicy, 'staff')
    acknowledgeMany(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: acknowledgeSchema }) input: z.infer<typeof acknowledgeSchema>,
    ) {
        return this.notifications.acknowledgeMany(actor, input.ids);
    }

    @Post(':id/acknowledge')
    @Can(StaffPolicy, 'staff')
    acknowledge(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string) {
        return this.notifications.acknowledge(actor, id);
    }
}
