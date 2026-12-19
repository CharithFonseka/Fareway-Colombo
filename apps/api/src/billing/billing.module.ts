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
import { DiscountController } from './discount.controller.js';
import { DiscountService } from './discount.service.js';
import { ApprovalController } from './approval.controller.js';
import { ApprovalService } from './approval.service.js';
import { DayEndController } from './day-end.controller.js';
import { DayEndService } from './day-end.service.js';
import { ConsolidatedBillController } from './consolidated-bill.controller.js';
import { ConsolidatedBillService } from './consolidated-bill.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [
        GuestHandoffController,
        WalkInCollectionController,
        CorporateHandoffController,
        CorporateInvoiceController,
        SettlementController,
        DiscountController,
        ApprovalController,
        DayEndController,
        ConsolidatedBillController,
    ],
    providers: [
        GuestHandoffService,
        WalkInCollectionService,
        CorporateBillingService,
        SettlementService,
        DiscountService,
        ApprovalService,
        DayEndService,
        ConsolidatedBillService,
    ],
})
export class BillingModule { }
