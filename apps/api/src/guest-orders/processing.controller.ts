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
import { ProcessingService } from './processing.service.js';
import { issueSchema } from './staff-intake.schemas.js';
import type { z } from 'zod';
import {
    assignProcessingSchema,
    resolveIssueSchema,
    freeReturnSchema,
    type FreeReturnInput,
    type AssignProcessingInput,
    type ResolveIssueInput,
} from './processing.schemas.js';

@Controller('staff/processing/orders')
export class ProcessingController {
    constructor(private readonly processing: ProcessingService) { }

    @Get()
    @Can(StaffPolicy, 'staff')
    queue(@CurrentUser() actor: StaffPrincipal, @Query('status') status?: string) {
        return this.processing.queue(actor, status);
    }

    @Post(':id/assign')
    @Can(StaffPolicy, 'admin')
    assign(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: assignProcessingSchema }) input: AssignProcessingInput,
    ) {
        return this.processing.assign(actor, id, input);
    }

    @Post(':id/start')
    @Can(StaffPolicy, 'staff')
    start(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.processing.start(actor, id);
    }

    @Post(':id/issues/:issueId/resolve')
    @Can(StaffPolicy, 'staff')
    resolveIssue(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Param('issueId', ParseUUIDPipe) issueId: string,
        @Body({ schema: resolveIssueSchema }) input: ResolveIssueInput,
    ) {
        return this.processing.resolveIssue(actor, id, issueId, input);
    }

    @Post(':id/items/:itemId/issues')
    @Can(StaffPolicy, 'staff')
    logIssue(@CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Param('itemId', ParseUUIDPipe) itemId: string,
        @Body({ schema: issueSchema }) input: z.infer<typeof issueSchema>) {
        return this.processing.logIssue(actor, id, itemId, input);
    }

    @Post(':id/items/:itemId/free-return')
    @Can(StaffPolicy, 'staff')
    freeReturn(@CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Param('itemId', ParseUUIDPipe) itemId: string,
        @Body({ schema: freeReturnSchema }) input: FreeReturnInput) {
        return this.processing.freeReturn(actor, id, itemId, input.reason);
    }
}
