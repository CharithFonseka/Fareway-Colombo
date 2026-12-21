import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { colomboBusinessDate } from './business-date.js';
import { assertOpenBusinessDate } from './closed-day.js';
import type {
    ConfirmFolioInput,
    CorporateSettlementInput,
    FolioDirectoryInput,
} from './settlement.schemas.js';

@Injectable()
export class SettlementService {
    constructor(private readonly prisma: PrismaService) {}

    private async requireBillingStaff(tx: Prisma.TransactionClient, actorId: string) {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: {
                role: true,
                is_active: true,
            },
        });

        if (!staff?.is_active || !['ADMIN', 'CASHIER'].includes(staff.role)) {
            throw new ForbiddenException('Active Admin or cashier required');
        }
    }

    private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        try {
            return await this.prisma.$transaction(work, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
                throw new ConflictException('Billing record changed; reload and retry');
            }
            throw error;
        }
    }

    async pendingFolios(actor: StaffPrincipal, stayId: string) {
        await this.requireBillingStaff(this.prisma, actor.id);

        return this.prisma.folio_posting.findMany({
            where: {
                guest_stay_id: stayId,
                status: { in: ['PENDING', 'FAILED'] },
                invoice_folio_posting_invoice_idToinvoice: {
                    status: { not: 'CANCELLED' },
                },
            },
            orderBy: { id: 'asc' },
        });
    }

    async folioDirectory(actor: StaffPrincipal, input: FolioDirectoryInput) {
        await this.requireBillingStaff(this.prisma, actor.id);
        const where: Prisma.folio_postingWhereInput = {
            ...(input.status ? { status: input.status } : {}),
            ...(input.search
                ? {
                      OR: [
                          {
                              guest_stay: {
                                  room: { room_no: { contains: input.search, mode: 'insensitive' } },
                              },
                          },
                          {
                              invoice_folio_posting_invoice_idToinvoice: {
                                  invoice_no: { contains: input.search, mode: 'insensitive' },
                              },
                          },
                          {
                              invoice_folio_posting_invoice_idToinvoice: {
                                  invoice_line: {
                                      some: {
                                          laundry_order: {
                                              order_ref: { contains: input.search, mode: 'insensitive' },
                                          },
                                      },
                                  },
                              },
                          },
                      ],
                  }
                : {}),
            ...(input.from || input.to
                ? {
                      invoice_folio_posting_invoice_idToinvoice: {
                          issued_at: {
                              ...(input.from ? { gte: new Date(input.from + 'T00:00:00+05:30') } : {}),
                              ...(input.to
                                  ? { lt: new Date(Date.parse(input.to + 'T00:00:00+05:30') + 86400000) }
                                  : {}),
                          },
                      },
                  }
                : {}),
        };
        const [rows, total] = await Promise.all([
            this.prisma.folio_posting.findMany({
                where,
                skip: input.offset,
                take: input.limit,
                orderBy: [{ posted_at: 'desc' }, { id: 'asc' }],
                select: {
                    id: true,
                    status: true,
                    method: true,
                    amount_lkr: true,
                    external_reference: true,
                    posted_at: true,
                    guest_stay_id: true,
                    guest_stay: { select: { checked_out_at: true, room: { select: { room_no: true } } } },
                    invoice_folio_posting_invoice_idToinvoice: {
                        select: {
                            id: true,
                            invoice_no: true,
                            status: true,
                            issued_at: true,
                            invoice_line: { select: { laundry_order: { select: { order_ref: true } } } },
                        },
                    },
                },
            }),
            this.prisma.folio_posting.count({ where }),
        ]);
        const stayIds = [...new Set(rows.map((row) => row.guest_stay_id))];
        const pending = await this.prisma.folio_posting.groupBy({
            by: ['guest_stay_id'],
            where: {
                guest_stay_id: { in: stayIds },
                status: { in: ['PENDING', 'FAILED'] },
                invoice_folio_posting_invoice_idToinvoice: { status: { not: 'CANCELLED' } },
            },
            _sum: { amount_lkr: true },
            _count: { _all: true },
        });
        const activeOrders = await this.prisma.laundry_order.findMany({
            where: {
                guest_stay_id: { in: stayIds },
                status: { in: ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'] },
            },
            distinct: ['guest_stay_id'],
            select: { guest_stay_id: true },
        });
        const staysWithActiveOrders = new Set(activeOrders.map((order) => order.guest_stay_id));
        return {
            total,
            rows: rows.map((row) => {
                const summary = pending.find((item) => item.guest_stay_id === row.guest_stay_id);
                return {
                    ...row,
                    pendingLkr: (summary?._sum.amount_lkr ?? new Prisma.Decimal(0)).toFixed(2),
                    checkoutBlocked: !!summary?._count._all || staysWithActiveOrders.has(row.guest_stay_id),
                };
            }),
        };
    }

    async confirmFolio(actor: StaffPrincipal, postingId: string, input: ConfirmFolioInput) {
        return this.transaction(async (tx) => {
            await this.requireBillingStaff(tx, actor.id);

            const posting = await tx.folio_posting.findUnique({
                where: { id: postingId },
            });

            if (!posting || posting.method !== 'MANUAL') {
                throw new NotFoundException('Manual folio posting not found');
            }

            if (posting.status === 'POSTED') {
                throw new ConflictException('Folio has already been posted');
            }
            if (
                (input.expectedAmountLkr !== undefined && !posting.amount_lkr.eq(input.expectedAmountLkr)) ||
                (input.expectedStayId && posting.guest_stay_id !== input.expectedStayId)
            )
                throw new ConflictException('Folio posting changed; reload and reconfirm');

            const invoice = await tx.invoice.findUnique({
                where: { id: posting.invoice_id },
                select: {
                    invoice_type: true,
                    status: true,
                },
            });

            if (invoice?.invoice_type !== 'GUEST' || invoice.status === 'CANCELLED') {
                throw new ConflictException('Invalid guest invoice');
            }

            const postedAt = new Date();
            await assertOpenBusinessDate(tx, postedAt);

            const updated = await tx.folio_posting.updateMany({
                where: {
                    id: postingId,
                    status: { in: ['PENDING', 'FAILED'] },
                },
                data: {
                    status: 'POSTED',
                    posted_at: postedAt,
                    posted_by_staff_id: actor.id,
                    external_reference: input.externalReference ?? null,
                    attempt_count: { increment: 1 },
                    last_error: null,
                },
            });

            if (updated.count !== 1) {
                throw new ConflictException('Folio posting changed');
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'folio_posting',
                    entity_id: postingId,
                    action: 'CONFIRM_MANUAL_FOLIO_POSTING',
                    details: {
                        invoiceId: posting.invoice_id,
                        guestStayId: posting.guest_stay_id,
                        amountLkr: posting.amount_lkr.toFixed(2),
                    },
                },
            });

            return {
                postingId,
                invoiceId: posting.invoice_id,
                status: 'POSTED',
                postedAt,
            };
        });
    }

    async settleCorporateInvoice(actor: StaffPrincipal, invoiceId: string, input: CorporateSettlementInput) {
        return this.transaction(async (tx) => {
            await this.requireBillingStaff(tx, actor.id);

            const invoice = await tx.invoice.findUnique({
                where: { id: invoiceId },
                select: {
                    id: true,
                    invoice_no: true,
                    invoice_type: true,
                    total_lkr: true,
                    status: true,
                    payment: {
                        where: { status: 'SETTLED' },
                        select: { amount_lkr: true },
                    },
                    invoice_adjustment: {
                        select: { signed_amount_lkr: true },
                    },
                },
            });

            if (!invoice || invoice.invoice_type !== 'CORPORATE') {
                throw new NotFoundException('Corporate invoice not found');
            }

            if (!['ISSUED', 'PART_PAID'].includes(invoice.status)) {
                throw new ConflictException('Invoice is unavailable for settlement');
            }

            const adjustments = invoice.invoice_adjustment.reduce(
                (sum, entry) => sum.plus(entry.signed_amount_lkr),
                new Prisma.Decimal(0),
            );

            const paidAmount = invoice.payment.reduce(
                (sum, payment) => sum.plus(payment.amount_lkr),
                new Prisma.Decimal(0),
            );

            const payable = invoice.total_lkr.plus(adjustments);
            const outstanding = payable.minus(paidAmount);

            if (outstanding.lt(0)) {
                throw new ConflictException('Invoice requires balance reconciliation');
            }

            if (!outstanding.eq(input.expectedOutstandingLkr)) {
                throw new ConflictException('Outstanding balance has changed; reload invoice');
            }

            const amount = new Prisma.Decimal(input.payment?.amountLkr ?? 0);

            if (
                amount.gt(outstanding) ||
                (outstanding.gt(0) && amount.lte(0)) ||
                (outstanding.isZero() && input.payment)
            ) {
                throw new ConflictException('Invalid payment amount');
            }

            const recordedAt = new Date();
            const businessDate = colomboBusinessDate(recordedAt);

            const dayEnd = await tx.day_end_close.findUnique({
                where: { business_date: businessDate },
                select: { id: true, status: true },
            });

            if (dayEnd?.status === 'CLOSED') {
                throw new ConflictException('Business date is already closed');
            }

            let paymentId: string | null = null;

            if (input.payment) {
                const payment = await tx.payment.create({
                    data: {
                        invoice_id: invoiceId,
                        received_by_staff_id: actor.id,
                        day_end_close_id: dayEnd?.id,
                        method: input.payment.method,
                        status: 'SETTLED',
                        amount_lkr: amount,
                        business_date: businessDate,
                        recorded_at: recordedAt,
                        card_last4: input.payment.method === 'CARD' ? input.payment.cardLast4 : null,
                        bank_reference:
                            input.payment.method === 'BANK_TRANSFER' ? input.payment.bankReference : null,
                    },
                    select: { id: true },
                });

                paymentId = payment.id;
            }

            const remaining = outstanding.minus(amount);

            const status = remaining.isZero() ? 'PAID' : 'PART_PAID';

            const changed = await tx.invoice.updateMany({
                where: {
                    id: invoiceId,
                    status: invoice.status,
                },
                data: { status },
            });

            if (changed.count !== 1) {
                throw new ConflictException('Invoice changed; retry');
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'invoice',
                    entity_id: invoiceId,
                    action: 'SETTLE_CORPORATE_INVOICE',
                    details: {
                        paymentId,
                        amountLkr: amount.toFixed(2),
                        remainingLkr: remaining.toFixed(2),
                        status,
                    },
                },
            });

            return {
                invoiceId,
                invoiceNo: invoice.invoice_no,
                paymentId,
                paidLkr: paidAmount.plus(amount).toFixed(2),
                outstandingLkr: remaining.toFixed(2),
                status,
            };
        });
    }
}
