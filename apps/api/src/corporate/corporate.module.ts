import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { CorporateController } from './corporate.controller.js';
import { CorporateService } from './corporate.service.js';
import { CorporateOrdersController, CorporateQrOrdersController } from './corporate-orders.controller.js';
import { CorporateOrdersService } from './corporate-orders.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [CorporateController, CorporateOrdersController, CorporateQrOrdersController],
  providers: [CorporateService, CorporateOrdersService],
})
export class CorporateModule {}
