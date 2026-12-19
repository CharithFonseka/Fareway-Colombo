import {
    Controller,
    Get,
    Query,
    StreamableFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import ExcelJS from 'exceljs';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { ReportsService } from './reports.service.js';

@Controller('staff/reports')
export class ReportsController {
    constructor(private readonly reports: ReportsService) { }

    @Get()
    @Can(StaffPolicy, 'admin')
    generate(
        @CurrentUser() actor: StaffPrincipal,
        @Query('from') from: string,
        @Query('to') to: string,
    ) {
        return this.reports.generate(actor, from, to);
    }

    @Get('excel')
    @Can(StaffPolicy, 'admin')
    async exportExcel(
        @CurrentUser() actor: StaffPrincipal,
        @Query('from') from: string,
        @Query('to') to: string,
    ) {
        const report = await this.reports.generate(actor, from, to);

        const workbook = new ExcelJS.Workbook();

        const sheets = [
            ['Summary', report.summary],
            ['Completed Laundry', report.completedLaundry],
            ['Order Statistics', report.orderStatistics],
            ['Cancelled Bills', report.cancelledBills],
            ['Discounts', report.discounts],
            ['Damaged Items', report.damagedItems],
            ['Invoices', report.invoices],
            ['Payments', report.payments],
        ] as const;

        for (const [name, rows] of sheets) {
            const sheet = workbook.addWorksheet(name);

            if (!rows.length) {
                sheet.addRow(['No records']);
                continue;
            }

            const headers = Object.keys(rows[0]);
            sheet.addRow(headers);

            for (const row of rows) {
                sheet.addRow(Object.values(row));
            }

            sheet.getRow(1).font = { bold: true };
            sheet.views = [{ state: 'frozen', ySplit: 1 }];

            sheet.columns.forEach((column) => {
                column.width = 24;
            });
        }

        const buffer = await workbook.xlsx.writeBuffer();

        return new StreamableFile(Buffer.from(buffer), {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            disposition: 'attachment; filename="laundry-report.xlsx"',
        });
    }
}
