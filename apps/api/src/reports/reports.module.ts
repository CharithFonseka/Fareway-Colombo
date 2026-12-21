import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';
import { ReportResultsService } from './report-results.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [ReportsController],
    providers: [ReportsService, ReportResultsService],
})
export class ReportsModule { }
