import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestHandoffController } from './guest-handoff.controller.js';
import { GuestHandoffService } from './guest-handoff.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [GuestHandoffController],
    providers: [GuestHandoffService],
})
export class BillingModule {}
