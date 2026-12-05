import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { InternalOrdersController } from './internal-orders.controller.js';
import { InternalOrdersService } from './internal-orders.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [InternalOrdersController],
    providers: [InternalOrdersService],
})
export class InternalOrdersModule { }