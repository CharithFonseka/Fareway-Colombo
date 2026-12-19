import {
    Controller,
    Body,
    Get,
    Post,
    Query,
    StreamableFile,
    BadRequestException,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import ExcelJS from 'exceljs';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { ReportsService } from './reports.service.js';
import { z } from 'zod';

const customReportSchema = z.strictObject({
    from: z.iso.date(),
    to: z.iso.date(),
    dataset: z.enum([
        'summary',
        'completedLaundry',
        'cancelledBills',
        'discounts',
        'damagedItems',
        'invoices',
        'payments',
        'orderStatistics',
    ]),
    columns: z.array(z.string().min(1).max(80)).min(1).max(30),
    filters: z
        .array(
            z.strictObject({
                column: z.string().min(1).max(80),
                value: z.string().max(500),
            }),
        )
        .max(10)
        .default([]),
});
type CustomReportInput = z.infer<typeof customReportSchema>;

const adjustmentColumns = [
    'invoiceNo',
    'type',
    'amountLkr',
    'reason',
    'createdAt',
];
const reportColumns: Record<CustomReportInput['dataset'], readonly string[]> = {
    summary: [
        'submittedOrders',
        'completedOrders',
        'invoiceCount',
        'invoiceTotalLkr',
        'adjustmentsLkr',
        'settledPaymentsLkr',
    ],
    completedLaundry: [
        'orderRef',
        'customerType',
        'source',
        'status',
        'completedAt',
        'completedLate',
        'turnaroundHours',
    ],
    cancelledBills: adjustmentColumns,
    discounts: adjustmentColumns,
    damagedItems: ['orderRef', 'itemName', 'note', 'reportedAt'],
    invoices: [
        'invoiceNo',
        'customerType',
        'issuedAt',
        'subtotalLkr',
        'taxLkr',
        'totalLkr',
    ],
    payments: ['method', 'status', 'amountLkr', 'businessDate'],
    orderStatistics: [
        'customerType',
        'source',
        'submittedCount',
        'completedCount',
        'lateCount',
        'averageTurnaroundHours',
    ],
};

@Controller('staff/reports')
export class ReportsController {
    constructor(private readonly reports: ReportsService) {}

    @Get()
    @Can(StaffPolicy, 'admin')
    generate(
        @CurrentUser() actor: StaffPrincipal,
        @Query('from') from: string,
        @Query('to') to: string,
    ) {
        return this.reports.generate(actor, from, to);
    }

    @Post('custom')
    @Can(StaffPolicy, 'admin')
    async custom(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: customReportSchema }) input: CustomReportInput,
    ) {
        const report = await this.reports.generate(actor, input.from, input.to);
        const rows = report[input.dataset];
        const available = new Set(reportColumns[input.dataset]);
        if (
            new Set(input.columns).size !== input.columns.length ||
            input.columns.some((column) => !available.has(column)) ||
            input.filters.some((filter) => !available.has(filter.column))
        )
            throw new BadRequestException('Invalid report columns');
        return {
            cutoffDate: report.cutoffDate,
            columns: input.columns,
            rows: rows
                .filter((row) =>
                    input.filters.every(
                        (filter) =>
                            String(
                                (row as Record<string, unknown>)[filter.column],
                            ) === filter.value,
                    ),
                )
                .map((row) =>
                    input.columns.map(
                        (column) =>
                            (row as Record<string, unknown>)[column] ?? null,
                    ),
                ),
        };
    }

    @Post('custom/excel')
    @Can(StaffPolicy, 'admin')
    async customExcel(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: customReportSchema }) input: CustomReportInput,
    ) {
        const result = await this.custom(actor, input);
        const workbook = new ExcelJS.Workbook();
        const sheet = workbook.addWorksheet('Custom Report');
        sheet.addRow(result.columns);
        for (const row of result.rows)
            sheet.addRow(
                row.map((value) => (value === null ? null : String(value))),
            );
        sheet.getRow(1).font = { bold: true };
        return new StreamableFile(
            Buffer.from(await workbook.xlsx.writeBuffer()),
            {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                disposition: 'attachment; filename="custom-report.xlsx"',
            },
        );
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
