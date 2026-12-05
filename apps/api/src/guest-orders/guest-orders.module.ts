import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestOrdersController } from './guest-orders.controller.js';
import { GuestOrdersService } from './guest-orders.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [GuestOrdersController],
    providers: [GuestOrdersService],
})
export class GuestOrdersModule { }