import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';

@Injectable()
export class ConsolidatedBillService {
    constructor(private readonly prisma: PrismaService) {}

    async generate(actor: StaffPrincipal, invoiceIds: string[]) {
        return this.prisma.$transaction(
            async (tx) => {
                const staff = await tx.staff_user.findUnique({
                    where: { id: actor.id },
                    select: { role: true, is_active: true },
                });
                if (
                    !staff?.is_active ||
                    !['ADMIN', 'CASHIER'].includes(staff.role)
                )
                    throw new ForbiddenException('Billing staff required');
                const invoices = await tx.invoice.findMany({
                    where: { id: { in: invoiceIds } },
                    select: {
                        id: true,
                        invoice_no: true,
                        customer_id: true,
                        guest_stay_id: true,
                        status: true,
                        issued_at: true,
                        total_lkr: true,
                        customer: { select: { name: true } },
                        invoice_line: {
                            select: {
                                description: true,
                                quantity: true,
                                amount_lkr: true,
                            },
                        },
                        invoice_adjustment: {
                            select: { signed_amount_lkr: true },
                        },
                        payment: {
                            where: { status: 'SETTLED' },
                            select: { amount_lkr: true },
                        },
                    },
                    orderBy: { issued_at: 'asc' },
                });
                if (invoices.length !== invoiceIds.length)
                    throw new NotFoundException(
                        'One or more invoices not found',
                    );
                const first = invoices[0];
                if (
                    !first ||
                    invoices.some(
                        (invoice) =>
                            invoice.customer_id !== first.customer_id ||
                            invoice.guest_stay_id !== first.guest_stay_id,
                    )
                )
                    throw new ConflictException(
                        'Invoices must belong to the same customer and stay',
                    );
                if (invoices.some((invoice) => invoice.status === 'CANCELLED'))
                    throw new ConflictException(
                        'Cancelled invoices cannot be consolidated',
                    );
                const rows = invoices.map((invoice) => {
                    const payable = invoice.invoice_adjustment.reduce(
                        (sum, item) => sum.plus(item.signed_amount_lkr),
                        invoice.total_lkr,
                    );
                    const paid = invoice.payment.reduce(
                        (sum, payment) => sum.plus(payment.amount_lkr),
                        new Prisma.Decimal(0),
                    );
                    return {
                        invoiceNo: invoice.invoice_no,
                        issuedAt: invoice.issued_at,
                        payableLkr: payable.toFixed(2),
                        paidLkr: paid.toFixed(2),
                        outstandingLkr: payable.minus(paid).toFixed(2),
                        lines: invoice.invoice_line,
                    };
                });
                const total = (
                    field: 'payableLkr' | 'paidLkr' | 'outstandingLkr',
                ) =>
                    rows
                        .reduce(
                            (sum, row) => sum.plus(row[field]),
                            new Prisma.Decimal(0),
                        )
                        .toFixed(2);
                return {
                    customerName: first.customer.name,
                    invoices: rows,
                    totalLkr: total('payableLkr'),
                    paidLkr: total('paidLkr'),
                    outstandingLkr: total('outstandingLkr'),
                };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
        );
    }
}
