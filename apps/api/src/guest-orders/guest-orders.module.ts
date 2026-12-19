import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestOrdersController } from './guest-orders.controller.js';
import { GuestOrdersService } from './guest-orders.service.js';
import { StaffIntakeController } from './staff-intake.controller.js';
import { StaffIntakeService } from './staff-intake.service.js';
import { ProcessingController } from './processing.controller.js';
import { ProcessingService } from './processing.service.js';
import { PaidReadyController } from './paid-ready.controller.js';
import { PaidReadyService } from './paid-ready.service.js';
import { PhotosModule } from '../photos/photos.module.js';

@Module({
    imports: [DatabaseModule, PhotosModule],
    controllers: [
        GuestOrdersController,
        StaffIntakeController,
        ProcessingController,
        PaidReadyController,
    ],
    providers: [
        GuestOrdersService,
        StaffIntakeService,
        ProcessingService,
        PaidReadyService,
    ],
})
export class GuestOrdersModule { }
