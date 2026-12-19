import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import {
    queueCustomerOrderNotification,
} from '../notifications/order-notification.js';
import { colomboBusinessDate } from './business-date.js';
import { corporateBillingPeriod } from './corporate-billing-period.js';
import { calculateFinalInvoice } from './final-invoice.js';
import { requireHighValueApproval } from './approval-gate.js';
import { newInvoiceNo } from './invoice-number.js';
import { planPaidHandoff } from './paid-handoff.plan.js';
import type { PaidHandoffInput } from './paid-handoff.schemas.js';
import type { IssueCorporateInvoiceInput } from './corporate-billing.schemas.js';

function rethrowWriteConflict(error: unknown): never {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'P2002' || error.code === 'P2034')
    ) {
        throw new ConflictException('Corporate billing changed; retry');
    }
    throw error;
}

@Injectable()
export class CorporateBillingService {
    constructor(private readonly prisma: PrismaService) { }

    private async requireRole(
        tx: Prisma.TransactionClient,
        actorId: string,
        role: 'ADMIN' | 'CASHIER',
    ): Promise<void> {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });
        if (!staff?.is_active || staff.role !== role) {
            throw new ForbiddenException(`Active ${role} required`);
        }
    }

    async collect(
        actor: StaffPrincipal,
        orderId: string,
        input: PaidHandoffInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireRole(tx, actor.id, 'CASHIER');

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            order_ref: true,
                            status: true,
                            is_internal: true,
                            customer_id: true,
                            guest_stay_id: true,
                            processing_staff_id: true,
                            customer: {
                                select: { customer_type: true },
                            },
                            order_item: {
                                select: {
                                    id: true,
                                    verified_qty: true,
                                    handoff_qty: true,
                                    is_free: true,
                                    unit_price_lkr: true,
                                },
                            },
                        },
                    });

                    if (
                        !order ||
                        order.is_internal ||
                        !order.customer_id ||
                        order.guest_stay_id ||
                        order.customer?.customer_type !== 'CORPORATE'
                    ) {
                        throw new NotFoundException(
                            'Corporate order not found',
                        );
                    }
                    if (order.status !== 'READY') {
                        throw new ConflictException(
                            'Corporate order is not ready',
                        );
                    }

                    const account = await tx.corporate_account.findUnique({
                        where: { customer_id: order.customer_id },
                        select: { id: true, is_active: true },
                    });
                    if (!account?.is_active) {
                        throw new ConflictException(
                            'Corporate account is inactive',
                        );
                    }

                    const handoff = planPaidHandoff(
                        order.order_item,
                        input,
                    );
                    if (
                        order.order_item.some(
                            (item) =>
                                item.is_free &&
                                !item.unit_price_lkr.isZero(),
                        )
                    ) {
                        throw new ConflictException(
                            'Free item pricing is inconsistent',
                        );
                    }

                    const alreadyBilled = await tx.invoice_line.findFirst({
                        where: { order_id: orderId },
                        select: { id: true },
                    });
                    if (alreadyBilled) {
                        throw new ConflictException(
                            'Order already has invoice lines',
                        );
                    }

                    const completedAt = new Date();
                    const changed = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'READY',
                            is_internal: false,
                            customer_id: order.customer_id,
                            guest_stay_id: null,
                        },
                        data: {
                            status: 'COLLECTED',
                            completed_at: completedAt,
                        },
                    });
                    if (changed.count !== 1) {
                        throw new ConflictException(
                            'Order changed; retry',
                        );
                    }

                    for (const item of handoff) {
                        const checked = await tx.order_item.updateMany({
                            where: {
                                id: item.orderItemId,
                                order_id: orderId,
                                verified_qty: item.handoffQuantity,
                                handoff_qty: null,
                            },
                            data: {
                                handoff_qty: item.handoffQuantity,
                                handoff_checked_by_staff_id: actor.id,
                                handoff_checked_at: completedAt,
                            },
                        });
                        if (checked.count !== 1) {
                            throw new ConflictException(
                                'Item changed; retry',
                            );
                        }
                    }

                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'READY',
                            to_status: 'COLLECTED',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await queueCustomerOrderNotification(tx, orderId, 'COLLECTED');

                    if (order.processing_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'CORPORATE_ORDER_COLLECTED',
                                channel: 'IN_APP',
                                recipient: order.processing_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }

                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'laundry_order',
                            entity_id: orderId,
                            action: 'COLLECT_CORPORATE_ORDER',
                            details: {
                                corporateAccountId: account.id,
                                checkedItems: handoff.length,
                            },
                        },
                    });

                    return {
                        orderId,
                        orderRef: order.order_ref,
                        status: 'COLLECTED' as const,
                        completedAt,
                        corporateAccountId: account.id,
                    };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }

    async issueInvoice(
        actor: StaffPrincipal,
        accountId: string,
        input: IssueCorporateInvoiceInput,
    ) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireRole(tx, actor.id, 'ADMIN');

                    const account =
                        await tx.corporate_account.findUnique({
                            where: { id: accountId },
                            select: {
                                id: true,
                                customer_id: true,
                                registered_email: true,
                                billing_cycle: true,
                                credit_days: true,
                                is_active: true,
                                customer: {
                                    select: {
                                        customer_type: true,
                                        is_active: true,
                                    },
                                },
                            },
                        });
                    if (
                        !account?.is_active ||
                        !account.customer.is_active ||
                        account.customer.customer_type !== 'CORPORATE'
                    ) {
                        throw new NotFoundException(
                            'Active corporate account not found',
                        );
                    }

                    const issuedAt = new Date();
                    const period = corporateBillingPeriod(
                        account.billing_cycle,
                        input.periodStart,
                        issuedAt,
                    );
                    const businessDate =
                        colomboBusinessDate(issuedAt);

                    const dayEnd = await tx.day_end_close.findUnique({
                        where: { business_date: businessDate },
                        select: { status: true },
                    });
                    if (dayEnd?.status === 'CLOSED') {
                        throw new ConflictException(
                            'Business date is already closed',
                        );
                    }

                    const existing = await tx.invoice.findFirst({
                        where: {
                            customer_id: account.customer_id,
                            invoice_type: 'CORPORATE',
                            period_start: period.startDate,
                            period_end: period.endDate,
                        },
                        select: { id: true },
                    });
                    if (existing) {
                        throw new ConflictException(
                            'This corporate period was already invoiced',
                        );
                    }

                    const orders = await tx.laundry_order.findMany({
                        where: {
                            customer_id: account.customer_id,
                            is_internal: false,
                            guest_stay_id: null,
                            status: 'COLLECTED',
                            completed_at: {
                                gte: period.startInstant,
                                lt: period.endExclusiveInstant,
                            },
                            invoice_line: { none: {} },
                        },
                        select: {
                            id: true,
                            tier_surcharge_percent: true,
                            service_tier: {
                                select: {
                                    name: true,
                                    turnaround_hours: true,
                                },
                            },
                            order_item: {
                                select: {
                                    id: true,
                                    item_type_id: true,
                                    service_type_id: true,
                                    item_type: {
                                        select: { name: true },
                                    },
                                    service_type: {
                                        select: { name: true },
                                    },
                                    verified_qty: true,
                                    handoff_qty: true,
                                    unit_price_lkr: true,
                                    is_free: true,
                                },
                            },
                        },
                        orderBy: { completed_at: 'asc' },
                    });
                    if (orders.length === 0) {
                        throw new ConflictException(
                            'No uninvoiced completed orders in this period',
                        );
                    }

                    const tax = await tx.tax_rate.findFirst({
                        where: {
                            effective_from: { lte: issuedAt },
                        },
                        orderBy: { effective_from: 'desc' },
                        select: { id: true, percent: true },
                    });
                    if (!tax) {
                        throw new ConflictException(
                            'An effective Admin tax rate is required',
                        );
                    }

                    let subtotal = new Prisma.Decimal(0);
                    const orderApprovals: {
                        orderId: string;
                        approvedByStaffId: string;
                        approvedAt: Date;
                    }[] = [];
                    const invoiceLines: {
                        order_id: string;
                        order_item_id: string | null;
                        line_type: string;
                        description: string;
                        quantity: number;
                        unit_price_lkr: Prisma.Decimal;
                        source_amount_lkr: Prisma.Decimal;
                        amount_lkr: Prisma.Decimal;
                    }[] = [];

                    for (const order of orders) {
                        if (
                            order.order_item.length === 0 ||
                            order.order_item.some(
                                (item) =>
                                    item.verified_qty === null ||
                                    item.handoff_qty !==
                                    item.verified_qty ||
                                    (item.is_free &&
                                        !item.unit_price_lkr.isZero()),
                            )
                        ) {
                            throw new ConflictException(
                                'A corporate handoff is incomplete',
                            );
                        }

                        // Zero tax here: tax is rounded once on the
                        // combined cycle invoice below.
                        const bill = calculateFinalInvoice(
                            order,
                            new Prisma.Decimal(0),
                        );
                        const withTax = calculateFinalInvoice(
                            order,
                            tax.percent,
                        );
                        const approval = await requireHighValueApproval(
                            tx,
                            order.id,
                            withTax.totalLkr,
                            tax.id,
                        );
                        if (approval) {
                            orderApprovals.push({
                                orderId: order.id,
                                approvedByStaffId:
                                    approval.approvedByStaffId,
                                approvedAt: approval.approvedAt,
                            });
                        }
                        subtotal = subtotal.plus(bill.subtotalLkr);

                        for (const line of bill.lines) {
                            invoiceLines.push({
                                order_id: order.id,
                                order_item_id: line.orderItemId,
                                line_type: line.lineType,
                                description: line.description,
                                quantity: line.quantity,
                                unit_price_lkr: line.unitPriceLkr,
                                source_amount_lkr:
                                    line.sourceAmountLkr,
                                amount_lkr: line.amountLkr,
                            });
                        }
                    }

                    const taxLkr = subtotal
                        .times(tax.percent)
                        .div(100)
                        .toDecimalPlaces(
                            2,
                            Prisma.Decimal.ROUND_HALF_UP,
                        );
                    const totalLkr = subtotal.plus(taxLkr);
                    const dueAt = new Date(
                        issuedAt.getTime() +
                        account.credit_days * 86_400_000,
                    );
                    if (Number.isNaN(dueAt.getTime())) {
                        throw new ConflictException(
                            'Invalid corporate credit period',
                        );
                    }

                    const invoice = await tx.invoice.create({
                        data: {
                            invoice_no: newInvoiceNo(),
                            customer_id: account.customer_id,
                            tax_rate_id: tax.id,
                            tax_percent: tax.percent,
                            invoice_type: 'CORPORATE',
                            period_start: period.startDate,
                            period_end: period.endDate,
                            subtotal_lkr: subtotal,
                            tax_lkr: taxLkr,
                            total_lkr: totalLkr,
                            status: 'ISSUED',
                            issued_at: issuedAt,
                            due_at: dueAt,
                        },
                        select: {
                            id: true,
                            invoice_no: true,
                        },
                    });

                    await tx.invoice_line.createMany({
                        data: invoiceLines.map((line) => ({
                            ...line,
                            invoice_id: invoice.id,
                        })),
                    });

                    // The city ledger entry is open credit, not a
                    // received or settled payment.
                    if (totalLkr.gt(0)) {
                        await tx.payment.create({
                            data: {
                                invoice_id: invoice.id,
                                received_by_staff_id: actor.id,
                                method: 'CITY_LEDGER',
                                status: 'OPEN',
                                amount_lkr: totalLkr,
                                business_date: businessDate,
                                recorded_at: issuedAt,
                            },
                        });
                    }

                    // Internal alert only. Customer email delivery and
                    // secure invoice links need the notification phase.
                    await tx.notification.create({
                        data: {
                            invoice_id: invoice.id,
                            event_name: 'CORPORATE_INVOICE_ISSUED',
                            channel: 'IN_APP',
                            recipient: actor.id,
                            status: 'PENDING',
                        },
                    });
                    await tx.notification.create({
                        data: {
                            invoice_id: invoice.id,
                            event_name: 'CORPORATE_INVOICE_EMAIL',
                            channel: 'EMAIL',
                            recipient: account.registered_email,
                            status: 'PENDING',
                        },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'invoice',
                            entity_id: invoice.id,
                            action: 'ISSUE_CORPORATE_CYCLE_INVOICE',
                            details: {
                                corporateAccountId: account.id,
                                periodStart:
                                    input.periodStart,
                                periodEnd:
                                    period.endDate
                                        .toISOString()
                                        .slice(0, 10),
                                orderIds: orders.map(
                                    (order) => order.id,
                                ),
                                approvedByStaffIds: Array.from(
                                    new Set(
                                        orderApprovals.map(
                                            (entry) =>
                                                entry.approvedByStaffId,
                                        ),
                                    ),
                                ),
                                orderApprovals: orderApprovals.map(
                                    (entry) => ({
                                        orderId: entry.orderId,
                                        approvedByStaffId:
                                            entry.approvedByStaffId,
                                        approvedAt:
                                            entry.approvedAt.toISOString(),
                                    }),
                                ),
                                taxRateId: tax.id,
                            },
                        },
                    });

                    return {
                        invoiceId: invoice.id,
                        invoiceNo: invoice.invoice_no,
                        corporateAccountId: account.id,
                        orderCount: orders.length,
                        periodStart: input.periodStart,
                        periodEnd: period.endDate
                            .toISOString()
                            .slice(0, 10),
                        dueAt,
                        subtotalLkr: subtotal.toFixed(2),
                        taxLkr: taxLkr.toFixed(2),
                        totalLkr: totalLkr.toFixed(2),
                        status: 'ISSUED' as const,
                    };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}