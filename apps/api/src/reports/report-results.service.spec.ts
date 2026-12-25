import ExcelJS from 'exceljs';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { ReportResultsService, type ReportResult } from './report-results.service.js';

const result: ReportResult = {
    dataset: 'payments',
    from: '2026-12-01',
    to: '2026-12-20',
    cutoffDate: '2026-12-20',
    columns: ['method', 'amountLkr'],
    filters: [{ column: 'method', value: 'CASH' }],
    rows: [
        ['CASH', '200.00'],
        ['CASH', '350.50'],
    ],
};

describe('Report results and Excel snapshots', () => {
    let service: ReportResultsService;
    beforeEach(() => {
        service = new ReportResultsService();
    });
    afterEach(() => service.onModuleDestroy());

    it('exports the exact saved rows, column order and report metadata', async () => {
        const id = service.save('admin-a', result);
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(await service.export('admin-a', id));
        const sheet = workbook.getWorksheet('Report')!;
        expect(sheet.getRow(1).getCell(1).value).toBe('method');
        expect(sheet.getRow(1).getCell(2).value).toBe('amountLkr');
        expect(sheet.getRow(2).getCell(2).value).toBe('200.00');
        expect(sheet.getRow(3).getCell(2).value).toBe('350.50');
        expect(sheet.rowCount).toBe(3);
        expect(workbook.getWorksheet('Report information')?.getRow(4).getCell(2).value).toBe(
            result.cutoffDate,
        );
        await expect(service.export('admin-b', id)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('keeps a background export unavailable until the job completes', async () => {
        let finish!: (value: ReportResult) => void;
        const job = service.start(
            'admin-a',
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                }),
        );
        expect(job.status).toBe('RUNNING');
        await expect(service.export('admin-a', job.id)).rejects.toBeInstanceOf(ConflictException);
        finish(result);
        await vi.waitFor(() => expect(service.get('admin-a', job.id).status).toBe('COMPLETED'));
        expect(service.get('admin-a', job.id).result).toEqual(result);
        expect((await service.export('admin-a', job.id)).byteLength).toBeGreaterThan(0);
    });

    it('reports failed background generation and allows a new job', async () => {
        const failed = service.start('admin-a', async () => {
            throw new ConflictException('Complete day-end first');
        });
        await vi.waitFor(() => expect(service.get('admin-a', failed.id).status).toBe('FAILED'));
        expect(service.get('admin-a', failed.id).error).toBe('Complete day-end first');
        const retry = service.start('admin-a', async () => result);
        await vi.waitFor(() => expect(service.get('admin-a', retry.id).status).toBe('COMPLETED'));
    });
});
