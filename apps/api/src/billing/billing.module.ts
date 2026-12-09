import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestHandoffController } from './guest-handoff.controller.js';
import { GuestHandoffService } from './guest-handoff.service.js';
import { WalkInCollectionController } from './walk-in-collection.controller.js';
import { WalkInCollectionService } from './walk-in-collection.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [GuestHandoffController, WalkInCollectionController],
    providers: [GuestHandoffService, WalkInCollectionService],
})
export class BillingModule {}
