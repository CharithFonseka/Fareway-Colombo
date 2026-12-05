import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { CorporateController } from './corporate.controller.js';
import { CorporateService } from './corporate.service.js';

@Module({
  imports: [DatabaseModule],
  controllers: [CorporateController],
  providers: [CorporateService],
})
export class CorporateModule {}
