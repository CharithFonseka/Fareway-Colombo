import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Post,
    Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { StaffIntakeService } from './staff-intake.service.js';
import {
    verifyIntakeSchema,
    type VerifyIntakeInput,
} from './staff-intake.schemas.js';

@Controller('staff/intake/orders')
export class StaffIntakeController {
    constructor(private readonly intake: StaffIntakeService) { }

    @Get()
    @Can(StaffPolicy, 'staff')
    queue(@CurrentUser() actor: StaffPrincipal, @Query('status') status?: string) {
        return this.intake.queue(actor, status);
    }

    @Get(':id')
    @Can(StaffPolicy, 'staff')
    detail(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.intake.detail(actor, id);
    }

    @Post(':id/receive')
    @Can(StaffPolicy, 'staff')
    receive(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: verifyIntakeSchema }) input: VerifyIntakeInput,
    ) {
        return this.intake.receive(actor, id, input);
    }
}
