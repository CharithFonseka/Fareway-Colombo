import {
    Body,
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
import { DayEndService } from './day-end.service.js';
import {
    openDaySchema,
    closeDaySchema,
    type OpenDayInput,
    type CloseDayInput,
} from './day-end.schemas.js';

@Controller('staff/billing/day-end')
export class DayEndController {
    constructor(private readonly dayEnd: DayEndService) { }

    @Post()
    @Can(StaffPolicy, 'admin')
    open(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: openDaySchema }) input: OpenDayInput,
    ) {
        return this.dayEnd.open(actor, input);
    }

    @Get(':id')
    @Can(StaffPolicy, 'admin')
    getDay(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.dayEnd.getDay(actor, id);
    }

    @Post(':id/tasks/:taskId/complete')
    @Can(StaffPolicy, 'admin')
    completeTask(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Param('taskId', ParseUUIDPipe) taskId: string,
    ) {
        return this.dayEnd.completeTask(actor, id, taskId);
    }

    @Post(':id/close')
    @Can(StaffPolicy, 'admin')
    close(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: closeDaySchema }) input: CloseDayInput,
    ) {
        return this.dayEnd.close(actor, id, input);
    }
}