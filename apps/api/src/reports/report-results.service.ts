import { Injectable, NotFoundException, ConflictException, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';

export type ReportCell = string | number | boolean | null;
export interface ReportResult {
    dataset: string;
    from: string;
    to: string;
    cutoffDate: string;
    columns: string[];
    filters: { column: string; value: string }[];
    rows: ReportCell[][];
}

interface StoredReport {
    ownerId: string;
    createdAt: number;
    status: 'RUNNING' | 'COMPLETED' | 'FAILED';
    result?: ReportResult;
    workbook?: Buffer;
    error?: string;
}

export async function reportWorkbook(result: ReportResult) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Report');
    sheet.addRow(result.columns);
    for (const row of result.rows) sheet.addRow(row);
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.columns.forEach((column) => {
        column.width = 24;
    });
    const metadata = workbook.addWorksheet('Report information');
    metadata.addRows([
        ['Report', result.dataset],
        ['From', result.from],
        ['To', result.to],
        ['Data through', result.cutoffDate],
        ['Timezone', 'Asia/Colombo'],
        ['Records', result.rows.length],
        ...result.filters.map((filter) => [`Filter: ${filter.column}`, filter.value]),
    ]);
    metadata.columns.forEach((column) => {
        column.width = 26;
    });
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

@Injectable()
export class ReportResultsService implements OnModuleDestroy {
    private readonly reports = new Map<string, StoredReport>();
    private readonly retentionMs = 60 * 60 * 1000;
    private readonly cleanupTimer = setInterval(() => this.prune(), 60_000).unref();

    onModuleDestroy() {
        clearInterval(this.cleanupTimer);
        this.reports.clear();
    }

    private prune() {
        const now = Date.now();
        for (const [id, report] of this.reports) {
            if (report.status !== 'RUNNING' && now - report.createdAt > this.retentionMs)
                this.reports.delete(id);
        }
    }

    private add(ownerId: string, report: Omit<StoredReport, 'ownerId' | 'createdAt'>) {
        this.prune();
        const completed = [...this.reports.entries()].filter(
            ([, entry]) => entry.ownerId === ownerId && entry.status !== 'RUNNING',
        );
        if (completed.length >= 10) this.reports.delete(completed[0][0]);
        const id = randomUUID();
        this.reports.set(id, { ...report, ownerId, createdAt: Date.now() });
        return id;
    }

    save(ownerId: string, result: ReportResult) {
        return this.add(ownerId, { status: 'COMPLETED', result });
    }

    start(ownerId: string, generate: () => Promise<ReportResult>) {
        const running = [...this.reports.values()].filter(
            (report) => report.ownerId === ownerId && report.status === 'RUNNING',
        );
        if (running.length >= 2)
            throw new ConflictException('Wait for an existing report export to finish');
        const id = this.add(ownerId, { status: 'RUNNING' });
        const entry = this.reports.get(id)!;
        void (async () => {
            try {
                const result = await generate();
                entry.workbook = await reportWorkbook(result);
                entry.result = result;
                entry.status = 'COMPLETED';
            } catch (error) {
                entry.error =
                    error instanceof ConflictException
                        ? error.message
                        : 'The report could not be generated. Retry the report.';
                entry.status = 'FAILED';
            }
        })();
        return { id, status: entry.status };
    }

    get(ownerId: string, id: string) {
        this.prune();
        const entry = this.reports.get(id);
        if (!entry || entry.ownerId !== ownerId)
            throw new NotFoundException('Report result unavailable; run the report again');
        return entry;
    }

    async export(ownerId: string, id: string) {
        const entry = this.get(ownerId, id);
        if (entry.status !== 'COMPLETED' || !entry.result)
            throw new ConflictException('Report is not ready for export');
        return entry.workbook ?? reportWorkbook(entry.result);
    }
}
