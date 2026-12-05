import { Body, Controller, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { InternalOrdersService } from './internal-orders.service.js';
import {
    createInternalOrderSchema,
    type CreateInternalOrderInput,
} from './internal-orders.schemas.js';

@Controller('staff/internal/orders')
export class InternalOrdersController {
    constructor(private readonly orders: InternalOrdersService) { }

    @Post()
    @Can(StaffPolicy, 'staff')
    create(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: createInternalOrderSchema })
        input: CreateInternalOrderInput,
    ) {
        return this.orders.create(actor, input);
    }
}