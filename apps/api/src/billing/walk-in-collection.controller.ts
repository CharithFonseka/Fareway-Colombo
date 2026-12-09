import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { WalkInCollectionService } from './walk-in-collection.service.js';
import {
    walkInCollectionSchema,
    type WalkInCollectionInput,
} from './walk-in-collection.schemas.js';

@Controller('staff/walk-in/orders')
export class WalkInCollectionController {
    constructor(private readonly collection: WalkInCollectionService) {}

    @Post(':id/collect')
    @Can(StaffPolicy, 'staff')
    collect(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: walkInCollectionSchema }) input: WalkInCollectionInput,
    ) {
        return this.collection.collect(actor, id, input);
    }
}
