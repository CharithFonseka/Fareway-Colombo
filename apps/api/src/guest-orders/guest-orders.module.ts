import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestOrdersController } from './guest-orders.controller.js';
import { GuestOrdersService } from './guest-orders.service.js';
import { StaffIntakeController } from './staff-intake.controller.js';
import { StaffIntakeService } from './staff-intake.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [GuestOrdersController, StaffIntakeController],
    providers: [GuestOrdersService, StaffIntakeService],
})
export class GuestOrdersModule { }  