import {
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { hashQrToken } from '../hotel/access-tokens.js';

@Injectable()
export class InvoiceAccessService {
    constructor(private readonly prisma: PrismaService) { }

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
            throw new UnauthorizedException(
                'Invalid or expired invoice link',
            );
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
            originalTotalLkr: invoice.total_lkr.toFixed(2),
            payableLkr: payable.toFixed(2),
            paidLkr: settled.toFixed(2),
            outstandingLkr: payable.minus(settled).toFixed(2),
            items: invoice.invoice_line,
            adjustments: invoice.invoice_adjustment,
        };
    }
}