import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestOrdersController } from './guest-orders.controller.js';
import { GuestOrdersService } from './guest-orders.service.js';
import { StaffIntakeController } from './staff-intake.controller.js';
import { StaffIntakeService } from './staff-intake.service.js';
import { ProcessingController } from './processing.controller.js';
import { ProcessingService } from './processing.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [
        GuestOrdersController,
        StaffIntakeController,
        ProcessingController,
    ],
    providers: [
        GuestOrdersService,
        StaffIntakeService,
        ProcessingService,
    ],
})
export class GuestOrdersModule { }