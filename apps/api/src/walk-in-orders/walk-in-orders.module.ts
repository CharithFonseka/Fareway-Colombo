import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { WalkInOrdersController } from './walk-in-orders.controller.js';
import { WalkInOrdersService } from './walk-in-orders.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [WalkInOrdersController],
    providers: [WalkInOrdersService],
})
export class WalkInOrdersModule { }