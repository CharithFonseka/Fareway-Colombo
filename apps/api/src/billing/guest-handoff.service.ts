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
import { calculateFinalInvoice } from './final-invoice.js';
import { assertOpenBusinessDate } from './closed-day.js';
import { requireHighValueApproval } from './approval-gate.js';
import { newInvoiceNo } from './invoice-number.js';
import { planPaidHandoff } from './paid-handoff.plan.js';
import type { PaidHandoffInput } from './paid-handoff.schemas.js';

function rethrowWriteConflict(error: unknown): never {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'P2002' || error.code === 'P2034')
    ) {
        throw new ConflictException('Handoff changed; retry');
    }
    throw error;
}

@Injectable()
export class GuestHandoffService {
    constructor(private readonly prisma: PrismaService) {}

    async deliver(actor: StaffPrincipal, orderId: string, input: PaidHandoffInput) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    const staff = await tx.staff_user.findUnique({
                        where: { id: actor.id },
                        select: { role: true, is_active: true },
                    });
                    if (
                        !staff?.is_active ||
                        (staff.role !== 'ROOM_BOY' && staff.role !== 'CASHIER')
                    ) {
                        throw new ForbiddenException('Active delivery staff required');
                    }

                    const order = await tx.laundry_order.findUnique({
                        where: { id: orderId },
                        select: {
                            id: true,
                            order_ref: true,
                            status: true,
                            source: true,
                            is_internal: true,
                            customer_id: true,
                            guest_stay_id: true,
                            intake_staff_id: true,
                            processing_staff_id: true,
                            received_at: true,
                            due_at: true,
                            tier_surcharge_percent: true,
                            service_tier: {
                                select: { name: true, turnaround_hours: true },
                            },
                            order_item: {
                                select: {
                                    id: true,
                                    item_type_id: true,
                                    service_type_id: true,
                                    item_type: { select: { name: true } },
                                    service_type: { select: { name: true } },
                                    verified_qty: true,
                                    handoff_qty: true,
                                    unit_price_lkr: true,
                                    is_free: true,
                                },
                                orderBy: { id: 'asc' },
                            },
                        },
                    });
                    if (
                        !order ||
                        !['QR', 'STAFF'].includes(order.source) ||
                        order.is_internal ||
                        !order.customer_id ||
                        !order.guest_stay_id ||
                        order.intake_staff_id !== actor.id
                    ) {
                        throw new NotFoundException('Assigned guest order not found');
                    }
                    if (order.status !== 'READY') {
                        throw new ConflictException('Guest order is not ready');
                    }

                    const handoff = planPaidHandoff(order.order_item, input);
                    if (order.order_item.some(
                        (item) => item.is_free && !item.unit_price_lkr.isZero(),
                    )) {
                        throw new ConflictException('Free item pricing is inconsistent');
                    }

                    const completedAt = new Date();
                    await assertOpenBusinessDate(tx, completedAt);
                    const tax = await tx.tax_rate.findFirst({
                        where: { effective_from: { lte: completedAt } },
                        orderBy: { effective_from: 'desc' },
                        select: { id: true, percent: true },
                    });
                    if (!tax) {
                        throw new ConflictException('An effective Admin tax rate is required');
                    }
                    const existingInvoiceLine = await tx.invoice_line.findFirst({
                        where: { order_id: orderId },
                        select: { id: true },
                    });
                    if (existingInvoiceLine) {
                        throw new ConflictException('Order already has invoice lines');
                    }
                    const calculated = calculateFinalInvoice(order, tax.percent);
                    if ((input.expectedTotalLkr!==undefined && !calculated.totalLkr.eq(input.expectedTotalLkr)) || (input.expectedTaxRateId!==undefined && tax.id!==input.expectedTaxRateId)) throw new ConflictException('Billing preview changed; reload and reconfirm');
                    const approval = await requireHighValueApproval(
                        tx,
                        orderId,
                        calculated.totalLkr,
                        tax.id,
                    );

                    const changed = await tx.laundry_order.updateMany({
                        where: {
                            id: orderId,
                            status: 'READY',
                            source: order.source,
                            is_internal: false,
                            guest_stay_id: order.guest_stay_id,
                            intake_staff_id: actor.id,
                        },
                        data: { status: 'DELIVERED', completed_at: completedAt },
                    });
                    if (changed.count !== 1) {
                        throw new ConflictException('Order changed; retry');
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
                            throw new ConflictException('Item changed; retry');
                        }
                    }

                    const invoice = await tx.invoice.create({
                        data: {
                            invoice_no: newInvoiceNo(),
                            customer_id: order.customer_id,
                            guest_stay_id: order.guest_stay_id,
                            tax_rate_id: tax.id,
                            tax_percent: tax.percent,
                            invoice_type: 'GUEST',
                            subtotal_lkr: calculated.subtotalLkr,
                            tax_lkr: calculated.taxLkr,
                            total_lkr: calculated.totalLkr,
                            status: 'ISSUED',
                            approved_by_staff_id: approval?.approvedByStaffId,
                            approved_at: approval?.approvedAt,
                            issued_at: completedAt,
                        },
                        select: { id: true, invoice_no: true },
                    });
                    await tx.invoice_line.createMany({
                        data: calculated.lines.map((line) => ({
                            invoice_id: invoice.id,
                            order_id: orderId,
                            order_item_id: line.orderItemId,
                            line_type: line.lineType,
                            description: line.description,
                            quantity: line.quantity,
                            unit_price_lkr: line.unitPriceLkr,
                            source_amount_lkr: line.sourceAmountLkr,
                            amount_lkr: line.amountLkr,
                        })),
                    });
                    await tx.folio_posting.create({
                        data: {
                            invoice_id: invoice.id,
                            guest_stay_id: order.guest_stay_id,
                            method: 'MANUAL',
                            status: 'PENDING',
                            amount_lkr: calculated.totalLkr,
                        },
                    });
                    await tx.order_status_event.create({
                        data: {
                            order_id: orderId,
                            from_status: 'READY',
                            to_status: 'DELIVERED',
                            actor_type: 'STAFF',
                            changed_by_staff_id: actor.id,
                        },
                    });
                    await queueCustomerOrderNotification(tx, orderId, 'DELIVERED');
                    await queueCustomerOrderNotification(tx, orderId, 'INVOICE_GENERATED');
                    if (order.processing_staff_id) {
                        await tx.notification.create({
                            data: {
                                order_id: orderId,
                                event_name: 'GUEST_ORDER_DELIVERED',
                                channel: 'IN_APP',
                                recipient: order.processing_staff_id,
                                status: 'PENDING',
                            },
                        });
                    }
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'invoice',
                            entity_id: invoice.id,
                            action: 'DELIVER_GUEST_ORDER_AND_ISSUE_INVOICE',
                            details: {
                                orderId,
                                guestStayId: order.guest_stay_id,
                                taxRateId: tax.id,
                                checkedItems: handoff.length,
                            },
                        },
                    });

                    return {
                        orderId,
                        orderRef: order.order_ref,
                        status: 'DELIVERED' as const,
                        completedAt,
                        invoiceId: invoice.id,
                        invoiceNo: invoice.invoice_no,
                        subtotalLkr: calculated.subtotalLkr.toFixed(2),
                        taxLkr: calculated.taxLkr.toFixed(2),
                        totalLkr: calculated.totalLkr.toFixed(2),
                        folioStatus: 'PENDING' as const,
                    };
                },
                { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );
        } catch (error) {
            rethrowWriteConflict(error);
        }
    }
}
