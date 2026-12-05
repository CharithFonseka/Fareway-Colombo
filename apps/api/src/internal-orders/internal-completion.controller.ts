import {
    Body,
    Controller,
    Param,
    ParseUUIDPipe,
    Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { InternalCompletionService } from './internal-completion.service.js';
import {
    collectInternalOrderSchema,
    type CollectInternalOrderInput,
} from './internal-completion.schemas.js';

@Controller('staff/internal/orders')
export class InternalCompletionController {
    constructor(private readonly completion: InternalCompletionService) { }

    @Post(':id/ready')
    @Can(StaffPolicy, 'staff')
    ready(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.completion.ready(actor, id);
    }

    @Post(':id/collect')
    @Can(StaffPolicy, 'staff')
    collect(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: collectInternalOrderSchema })
        input: CollectInternalOrderInput,
    ) {
        return this.completion.collect(actor, id, input);
    }
}