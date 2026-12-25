import {
    Controller,
    Body,
    Get,
    Post,
    Query,
    StreamableFile,
    BadRequestException,
    Param,
    ParseUUIDPipe,
    Header,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import ExcelJS from 'exceljs';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { ReportsService } from './reports.service.js';
import { z } from 'zod';
import {
    ReportResultsService,
    reportWorkbook,
    type ReportCell,
    type ReportResult,
} from './report-results.service.js';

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
    sort: z
        .strictObject({ column: z.string().min(1).max(80), direction: z.enum(['asc', 'desc']) })
        .optional(),
});
type CustomReportInput = z.infer<typeof customReportSchema>;

const adjustmentColumns = ['invoiceNo', 'type', 'amountLkr', 'reason', 'createdAt'];
const reportColumns: Record<CustomReportInput['dataset'], readonly string[]> = {
    summary: [
        'submittedOrders',
        'completedOrders',
        'invoiceCount',
        'invoiceTotalLkr',
        'subtotalLkr',
        'taxLkr',
        'adjustmentsLkr',
        'netChargesLkr',
        'settledPaymentsLkr',
        'openCreditLkr',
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
    invoices: ['invoiceNo', 'customerType', 'issuedAt', 'subtotalLkr', 'taxLkr', 'totalLkr'],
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
    constructor(
        private readonly reports: ReportsService,
        private readonly results: ReportResultsService,
    ) {}

    @Get('configuration')
    @Can(StaffPolicy, 'admin')
    @Header('Cache-Control', 'no-store')
    async configuration(@CurrentUser() actor: StaffPrincipal) {
        return { ...(await this.reports.configuration(actor)), datasets: reportColumns };
    }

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
    @Header('Cache-Control', 'no-store')
    async custom(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: customReportSchema }) input: CustomReportInput,
    ) {
        const result = await this.buildCustom(actor, input);
        return { ...result, id: this.results.save(actor.id, result) };
    }

    private validateColumns(input: CustomReportInput) {
        const available = new Set(reportColumns[input.dataset]);
        if (
            new Set(input.columns).size !== input.columns.length ||
            input.columns.some((column) => !available.has(column)) ||
            input.filters.some((filter) => !available.has(filter.column)) ||
            (input.sort && !available.has(input.sort.column))
        ) {
            throw new BadRequestException('Invalid report columns');
        }
    }

    private async buildCustom(
        actor: StaffPrincipal,
        input: CustomReportInput,
    ): Promise<ReportResult> {
        this.validateColumns(input);
        const report = await this.reports.generate(actor, input.from, input.to);
        const rows = report[input.dataset].filter((row) =>
            input.filters.every(
                (filter) =>
                    String((row as Record<string, unknown>)[filter.column]) === filter.value,
            ),
        );
        const sort = input.sort;
        if (sort)
            rows.sort((left, right) => {
                const a = (left as Record<string, unknown>)[sort.column];
                const b = (right as Record<string, unknown>)[sort.column];
                const numeric =
                    sort.column.endsWith('Lkr') || typeof a === 'number' || typeof b === 'number';
                const comparison = numeric
                    ? Number(a ?? 0) - Number(b ?? 0)
                    : String(a ?? '').localeCompare(String(b ?? ''));
                return sort.direction === 'asc' ? comparison : -comparison;
            });
        return {
            dataset: input.dataset,
            from: input.from,
            to: input.to,
            filters: input.filters,
            cutoffDate: report.cutoffDate,
            columns: input.columns,
            rows: rows.map((row) =>
                input.columns.map(
                    (column) => (row as Record<string, ReportCell | undefined>)[column] ?? null,
                ),
            ),
        };
    }

    @Post('custom/jobs')
    @Can(StaffPolicy, 'admin')
    async startJob(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: customReportSchema }) input: CustomReportInput,
    ) {
        this.validateColumns(input);
        const config = await this.reports.configuration(actor);
        if (!config.cutoffDate || input.from > input.to || input.to > config.cutoffDate)
            throw new BadRequestException('Choose dates through the last closed business day');
        return this.results.start(actor.id, () => this.buildCustom(actor, input));
    }

    @Get('custom/jobs/:id')
    @Can(StaffPolicy, 'admin')
    @Header('Cache-Control', 'no-store')
    async job(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string) {
        await this.reports.configuration(actor);
        const entry = this.results.get(actor.id, id);
        return { id, status: entry.status, result: entry.result, error: entry.error };
    }

    @Get('custom/results/:id/excel')
    @Can(StaffPolicy, 'admin')
    @Header('Cache-Control', 'no-store')
    async resultExcel(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        await this.reports.configuration(actor);
        return new StreamableFile(await this.results.export(actor.id, id), {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            disposition: 'attachment; filename="laundry-report.xlsx"',
        });
    }

    @Post('custom/excel')
    @Can(StaffPolicy, 'admin')
    async customExcel(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: customReportSchema }) input: CustomReportInput,
    ) {
        return new StreamableFile(await reportWorkbook(await this.buildCustom(actor, input)), {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            disposition: 'attachment; filename="custom-report.xlsx"',
        });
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
