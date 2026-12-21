import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { z } from 'zod';
import { calculateOrderStatistics } from './report-statistics.js';
import { colomboBusinessDate } from '../billing/business-date.js';

const rangeSchema = z.strictObject({
    from: z.iso.date(),
    to: z.iso.date(),
});

@Injectable()
export class ReportsService {
    constructor(private readonly prisma: PrismaService) { }

    private async requireAdmin(actor: StaffPrincipal, db: Prisma.TransactionClient = this.prisma) {
        const staff = await db.staff_user.findUnique({ where: { id: actor.id }, select: { role: true, is_active: true } });
        if (!staff?.is_active || staff.role !== 'ADMIN') throw new ForbiddenException('Active Admin required');
    }

    async configuration(actor: StaffPrincipal) {
        await this.requireAdmin(actor);
        const lastClose = await this.prisma.day_end_close.findFirst({ where: { status: 'CLOSED' }, orderBy: { business_date: 'desc' }, select: { business_date: true, closed_at: true } });
        return { cutoffDate: lastClose?.business_date.toISOString().slice(0,10) ?? null, closedAt: lastClose?.closed_at ?? null, timezone: 'Asia/Colombo' };
    }

    async generate(
        actor: StaffPrincipal,
        from: string,
        to: string,
    ) {
        if (!rangeSchema.safeParse({ from, to }).success || from > to) {
            throw new BadRequestException('Invalid report date range');
        }

        return this.prisma.$transaction(async (tx) => {
            await this.requireAdmin(actor,tx);

            const lastClose = await tx.day_end_close.findFirst({
                where: { status: 'CLOSED' },
                orderBy: { business_date: 'desc' },
            });

            if (!lastClose || !lastClose.closed_at) {
                throw new ConflictException(
                    'Complete a day-end closing before generating reports',
                );
            }

            const cutoffDate = lastClose.business_date
                .toISOString()
                .slice(0, 10);

            if (to > cutoffDate) {
                throw new ConflictException(
                    `Report dates must end on or before ${cutoffDate}`,
                );
            }

            const start = new Date(`${from}T00:00:00+05:30`);
            const end = new Date(
                new Date(`${to}T00:00:00+05:30`).getTime()
                + 86_400_000,
            );

            const timeRange = {
                gte: start,
                lt: end,
                lte: lastClose.closed_at,
            };

            const closedDays = await tx.day_end_close.findMany({
                where: { status:'CLOSED',business_date:{ gte:new Date(from+'T00:00:00Z'),lte:new Date(to+'T00:00:00Z') } },
                select:{business_date:true,closed_at:true},
            });
            const closure = new Map(closedDays.map(day=>[day.business_date.toISOString().slice(0,10),day.closed_at]));
            function included(at: Date|null, date?: Date) {
                if (!at) return false;
                const key=(date??colomboBusinessDate(at)).toISOString().slice(0,10);
                const close=closure.get(key);
                return !!close && at<=close;
            }

            let [
                completed,
                adjustments,
                damaged,
                invoices,
                payments,
                submitted,
            ] = await Promise.all([
                tx.laundry_order.findMany({
                    where: {
                        status: {
                            in: ['DELIVERED', 'COLLECTED'],
                        },
                        completed_at: timeRange,
                    },
                    select: {
                        order_ref: true,
                        is_internal: true,
                        source: true,
                        status: true,
                        received_at: true,
                        due_at: true,
                        completed_at: true,
                        customer: {
                            select: { customer_type: true },
                        },
                    },
                }),

                tx.invoice_adjustment.findMany({
                    where: { created_at: timeRange },
                    select: {
                        adjustment_type: true,
                        signed_amount_lkr: true,
                        reason: true,
                        created_at: true,
                        invoice: {
                            select: { invoice_no: true },
                        },
                    },
                }),

                tx.item_issue.findMany({
                    where: {
                        issue_type: 'DAMAGED',
                        reported_at: timeRange,
                    },
                    select: {
                        note: true,
                        reported_at: true,
                        order_item: {
                            select: {
                                item_type: {
                                    select: { name: true },
                                },
                                laundry_order: {
                                    select: { order_ref: true },
                                },
                            },
                        },
                    },
                }),

                tx.invoice.findMany({
                    where: { issued_at: timeRange },
                    select: {
                        invoice_no: true,
                        invoice_type: true,
                        issued_at: true,
                        subtotal_lkr: true,
                        tax_lkr: true,
                        total_lkr: true,
                    },
                }),

                tx.payment.findMany({
                    where: {
                        business_date: {
                            gte: new Date(`${from}T00:00:00Z`),
                            lte: new Date(`${to}T00:00:00Z`),
                        },
                        recorded_at: {
                            lte: lastClose.closed_at,
                        },
                    },
                    select: {
                        method: true,
                        status: true,
                        amount_lkr: true,
                        business_date: true,
                        recorded_at: true,
                    },
                }),

                tx.laundry_order.findMany({
                    where: { submitted_at: timeRange },
                    select: {
                        is_internal: true,
                        source: true,
                        submitted_at:true,
                        customer: {
                            select: { customer_type: true },
                        },
                    },
                }),
            ]);

            completed=completed.filter(row=>included(row.completed_at));
            adjustments=adjustments.filter(row=>included(row.created_at));
            damaged=damaged.filter(row=>included(row.reported_at));
            invoices=invoices.filter(row=>included(row.issued_at));
            payments=payments.filter(row=>included(row.recorded_at,row.business_date));
            submitted=submitted.filter(row=>included(row.submitted_at));

            const completedLaundry = completed.map((order) => ({
                orderRef: order.order_ref,
                customerType: order.is_internal
                    ? 'INTERNAL'
                    : order.customer?.customer_type ?? 'UNKNOWN',
                source: order.source,
                status: order.status,
                completedAt: order.completed_at?.toISOString() ?? '',
                completedLate:
                    !!order.completed_at &&
                    !!order.due_at &&
                    order.completed_at > order.due_at,
                turnaroundHours:
                    order.completed_at && order.received_at
                        ? Number((
                            (order.completed_at.getTime() -
                                order.received_at.getTime()) /
                            3_600_000
                        ).toFixed(2))
                        : null,
            }));

            const adjustmentRows = adjustments.map((entry) => ({
                invoiceNo: entry.invoice.invoice_no,
                type: entry.adjustment_type,
                amountLkr: entry.signed_amount_lkr.toFixed(2),
                reason: entry.reason,
                createdAt: entry.created_at.toISOString(),
            }));

            const cancelledBills = adjustmentRows.filter(
                (entry) => entry.type === 'CANCELLATION',
            );

            const discounts = adjustmentRows.filter(
                (entry) =>
                    entry.type === 'MANUAL_DISCOUNT' ||
                    entry.type === 'COUPON',
            );

            const damagedItems = damaged.map((issue) => ({
                orderRef: issue.order_item.laundry_order.order_ref,
                itemName: issue.order_item.item_type.name,
                note: issue.note,
                reportedAt: issue.reported_at.toISOString(),
            }));

            const invoiceRows = invoices.map((invoice) => ({
                invoiceNo: invoice.invoice_no,
                customerType: invoice.invoice_type,
                issuedAt: invoice.issued_at.toISOString(),
                subtotalLkr: invoice.subtotal_lkr.toFixed(2),
                taxLkr: invoice.tax_lkr.toFixed(2),
                totalLkr: invoice.total_lkr.toFixed(2),
            }));

            const paymentRows = payments.map((payment) => ({
                method: payment.method,
                status: payment.status,
                amountLkr: payment.amount_lkr.toFixed(2),
                businessDate: payment.business_date
                    .toISOString()
                    .slice(0, 10),
            }));

            const gross = invoices.reduce(
                (sum, invoice) => sum.plus(invoice.total_lkr),
                new Prisma.Decimal(0),
            );

            const settled = payments
                .filter((payment) => payment.status === 'SETTLED')
                .reduce(
                    (sum, payment) => sum.plus(payment.amount_lkr),
                    new Prisma.Decimal(0),
                );

            const adjustmentTotal = adjustments.reduce(
                (sum, entry) => sum.plus(entry.signed_amount_lkr),
                new Prisma.Decimal(0),
            );
            const subtotal = invoices.reduce((sum,invoice)=>sum.plus(invoice.subtotal_lkr),new Prisma.Decimal(0));
            const tax = invoices.reduce((sum,invoice)=>sum.plus(invoice.tax_lkr),new Prisma.Decimal(0));
            const openCredit = payments.filter(payment=>payment.status==='OPEN'&&payment.method==='CITY_LEDGER').reduce((sum,payment)=>sum.plus(payment.amount_lkr),new Prisma.Decimal(0));

            const orderStatistics = calculateOrderStatistics(
                submitted.map((order) => ({
                    customerType: order.is_internal
                        ? 'INTERNAL'
                        : order.customer?.customer_type ?? 'UNKNOWN',
                    source: order.source,
                })),
                completedLaundry,
            );

            return {
                cutoffDate,
                summary: [{
                    submittedOrders: submitted.length,
                    completedOrders: completed.length,
                    invoiceCount: invoices.length,
                    invoiceTotalLkr: gross.toFixed(2),
                    subtotalLkr: subtotal.toFixed(2),
                    taxLkr: tax.toFixed(2),
                    adjustmentsLkr: adjustmentTotal.toFixed(2),
                    netChargesLkr: gross.plus(adjustmentTotal).toFixed(2),
                    settledPaymentsLkr: settled.toFixed(2),
                    openCreditLkr: openCredit.toFixed(2),
                }],
                completedLaundry,
                orderStatistics,
                cancelledBills,
                discounts,
                damagedItems,
                invoices: invoiceRows,
                payments: paymentRows,
            };
        }, {
            isolationLevel:
                Prisma.TransactionIsolationLevel.RepeatableRead,
        });
    }
}
