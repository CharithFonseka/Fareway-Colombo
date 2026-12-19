import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { StaffOrdersController } from './staff-orders.controller.js';
import { StaffOrdersService } from './staff-orders.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [StaffOrdersController],
    providers: [StaffOrdersService],
})
export class StaffOrdersModule { }