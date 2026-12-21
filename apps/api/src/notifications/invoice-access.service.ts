import {
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { hashQrToken } from '../hotel/access-tokens.js';

@Injectable()
export class InvoiceAccessService {
    constructor(private readonly prisma: PrismaService) {}

    async viewForAccount(token: string, invoiceNo: string) {
        return this.prisma.$transaction(async tx => {
            const access = await tx.invoice.findUnique({ where: { access_token_hash: hashQrToken(token) }, select: {
                customer_id: true, invoice_type: true, access_expires_at: true,
                customer: { select: { is_active: true, corporate_account: { select: { is_active: true } } } },
            } });
            if (!access || access.invoice_type !== 'CORPORATE' || !access.customer.is_active ||
                !access.customer.corporate_account?.is_active || !access.access_expires_at || access.access_expires_at <= new Date()) {
                throw new UnauthorizedException('Invalid or expired invoice link');
            }
            const invoice = await tx.invoice.findFirst({ where: { invoice_no: invoiceNo, customer_id: access.customer_id, invoice_type: 'CORPORATE' }, select: {
                invoice_no: true, status: true, issued_at: true, due_at: true, period_start: true, period_end: true,
                subtotal_lkr: true, tax_lkr: true, total_lkr: true, tax_percent: true, customer: { select: { name: true } },
                invoice_line: { select: { description: true, quantity: true, unit_price_lkr: true, amount_lkr: true } },
                invoice_adjustment: { select: { adjustment_type: true, signed_amount_lkr: true } },
                payment: { where: { status: 'SETTLED' }, select: { amount_lkr: true } },
            } });
            if (!invoice) throw new UnauthorizedException('Invoice unavailable');
            const payable = invoice.invoice_adjustment.reduce((sum, entry) => sum.plus(entry.signed_amount_lkr), invoice.total_lkr);
            const paid = invoice.payment.reduce((sum, entry) => sum.plus(entry.amount_lkr), new Prisma.Decimal(0));
            return { invoiceNo: invoice.invoice_no, companyName: invoice.customer.name, status: invoice.status,
                issuedAt: invoice.issued_at, dueAt: invoice.due_at, periodStart: invoice.period_start, periodEnd: invoice.period_end,
                subtotalLkr: invoice.subtotal_lkr.toFixed(2), taxLkr: invoice.tax_lkr.toFixed(2), originalTotalLkr: invoice.total_lkr.toFixed(2),
                taxPercent: invoice.tax_percent.toFixed(2),
                payableLkr: payable.toFixed(2), paidLkr: paid.toFixed(2), outstandingLkr: payable.minus(paid).toFixed(2),
                items: invoice.invoice_line, adjustments: invoice.invoice_adjustment };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    }

    async view(token: string) {
        const invoice = await this.prisma.invoice.findUnique({
            where: {
                access_token_hash: hashQrToken(token),
            },
            select: {
                invoice_no: true,
                invoice_type: true,
                access_expires_at: true,
                status: true,
                issued_at: true,
                due_at: true,
                period_start: true,
                period_end: true,
                subtotal_lkr: true,
                tax_lkr: true,
                tax_percent:true,
                total_lkr: true,
                customer: {
                    select: {
                        name: true,
                        is_active: true,
                        corporate_account: {
                            select: { is_active: true },
                        },
                    },
                },
                invoice_line: {
                    select: {
                        description: true,
                        quantity: true,
                        unit_price_lkr: true,
                        amount_lkr: true,
                    },
                },
                invoice_adjustment: {
                    select: {
                        adjustment_type: true,
                        signed_amount_lkr: true,
                    },
                },
                payment: {
                    where: { status: 'SETTLED' },
                    select: { amount_lkr: true },
                },
            },
        });

        if (
            !invoice ||
            invoice.invoice_type !== 'CORPORATE' ||
            !invoice.customer.is_active ||
            !invoice.customer.corporate_account?.is_active ||
            !invoice.access_expires_at ||
            invoice.access_expires_at <= new Date()
        ) {
            throw new UnauthorizedException('Invalid or expired invoice link');
        }

        const payable = invoice.invoice_adjustment.reduce(
            (sum, entry) => sum.plus(entry.signed_amount_lkr),
            invoice.total_lkr,
        );

        const settled = invoice.payment.reduce(
            (sum, entry) => sum.plus(entry.amount_lkr),
            new Prisma.Decimal(0),
        );

        return {
            invoiceNo: invoice.invoice_no,
            companyName: invoice.customer.name,
            status: invoice.status,
            issuedAt: invoice.issued_at,
            dueAt: invoice.due_at,
            periodStart: invoice.period_start,
            periodEnd: invoice.period_end,
            subtotalLkr: invoice.subtotal_lkr.toFixed(2),
            taxLkr: invoice.tax_lkr.toFixed(2),
            taxPercent: invoice.tax_percent.toFixed(2),
            originalTotalLkr: invoice.total_lkr.toFixed(2),
            payableLkr: payable.toFixed(2),
            paidLkr: settled.toFixed(2),
            outstandingLkr: payable.minus(settled).toFixed(2),
            items: invoice.invoice_line,
            adjustments: invoice.invoice_adjustment,
        };
    }

    async history(token: string) {
        return this.prisma.$transaction(
            async (tx) => {
                const access = await tx.invoice.findUnique({
                    where: { access_token_hash: hashQrToken(token) },
                    select: {
                        invoice_type: true,
                        access_expires_at: true,
                        customer_id: true,
                        customer: {
                            select: {
                                name: true,
                                is_active: true,
                                corporate_account: {
                                    select: { is_active: true, billing_cycle:true, credit_days:true },
                                },
                            },
                        },
                    },
                });
                if (
                    !access ||
                    access.invoice_type !== 'CORPORATE' ||
                    !access.access_expires_at ||
                    access.access_expires_at <= new Date() ||
                    !access.customer.is_active ||
                    !access.customer.corporate_account?.is_active
                )
                    throw new UnauthorizedException(
                        'Invalid or expired invoice link',
                    );
                const [orders, invoices] = await Promise.all([
                    tx.laundry_order.findMany({
                        where: {
                            customer_id: access.customer_id,
                            is_internal: false,
                        },
                        select: {
                            order_ref: true,
                            status: true,
                            submitted_at: true,
                            completed_at: true,
                        },
                        orderBy: { submitted_at: 'desc' },
                        take: 100,
                    }),
                    tx.invoice.findMany({
                        where: {
                            customer_id: access.customer_id,
                            invoice_type: 'CORPORATE',
                        },
                        select: {
                            invoice_no: true,
                            status: true,
                            period_start: true,
                            period_end: true,
                            total_lkr: true,
                            issued_at: true,
                            due_at:true,
                            invoice_adjustment:{select:{signed_amount_lkr:true}},
                            payment:{where:{status:'SETTLED'},select:{amount_lkr:true}},
                        },
                        orderBy: { issued_at: 'desc' },
                        take: 100,
                    }),
                ]);
                return { orders, companyName:access.customer.name,billingCycle:access.customer.corporate_account.billing_cycle,creditDays:access.customer.corporate_account.credit_days,invoices:invoices.map(({invoice_adjustment,payment,...invoice})=>{const payable=invoice_adjustment.reduce((sum,row)=>sum.plus(row.signed_amount_lkr),invoice.total_lkr);const paid=payment.reduce((sum,row)=>sum.plus(row.amount_lkr),new Prisma.Decimal(0));return {...invoice, payableLkr:payable.toFixed(2),paidLkr:paid.toFixed(2),outstandingLkr:payable.minus(paid).toFixed(2)}}) };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
        );
    }
}
