import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { GuestHandoffController } from './guest-handoff.controller.js';
import { GuestHandoffService } from './guest-handoff.service.js';
import { WalkInCollectionController } from './walk-in-collection.controller.js';
import { WalkInCollectionService } from './walk-in-collection.service.js';
import {
    CorporateHandoffController,
    CorporateInvoiceController,
} from './corporate-billing.controller.js';
import { CorporateBillingService } from './corporate-billing.service.js';
import { SettlementController } from './settlement.controller.js';
import { SettlementService } from './settlement.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [
        GuestHandoffController,
        WalkInCollectionController,
        CorporateHandoffController,
        CorporateInvoiceController,
        SettlementController,
    ],
    providers: [
        GuestHandoffService,
        WalkInCollectionService,
        CorporateBillingService,
        SettlementService,
    ],
})
export class BillingModule { }