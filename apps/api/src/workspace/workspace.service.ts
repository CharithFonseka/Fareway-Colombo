import {
    BadRequestException,
    ForbiddenException,
    Injectable,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { APPROVAL_THRESHOLD_KEY } from '../billing/approval-gate.js';
import { z } from 'zod';
import {
    quoteSchema,
    staffQuoteSchema,
    type SearchInput,
} from './workspace.schemas.js';

const openStatuses = ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'];
const orderSelect = {
    id: true,
    order_ref: true,
    status: true,
    source: true,
    is_internal: true,
    submitted_at: true,
    received_at: true,
    due_at: true,
    completed_at: true,
    intake_staff_id: true,
    processing_staff_id: true,
    guest_stay_id: true,
    customer: { select: { id: true, name: true, customer_type: true } },
    guest_stay_laundry_order_guest_stay_idToguest_stay: {
        select: { room: { select: { room_no: true } } },
    },
    service_tier: { select: { name: true, turnaround_hours: true } },
    order_item: {
        select: {
            id: true,
            declared_qty: true,
            verified_qty: true,
            handoff_qty: true,
            is_free: true,
            item_type: { select: { name: true, handling_note: true } },
            service_type: { select: { name: true } },
            item_issue: {
                select: {
                    id: true,
                    issue_type: true,
                    note: true,
                    resolved_at: true,
                    resolution_note: true,
                    reported_at: true,
                },
            },
        },
    },
} satisfies Prisma.laundry_orderSelect;
const invoiceSelect = {
    id: true,
    invoice_no: true,
    invoice_type: true,
    status: true,
    issued_at: true,
    due_at: true,
    period_start: true,
    period_end: true,
    subtotal_lkr: true,
    tax_percent: true,
    tax_lkr: true,
    total_lkr: true,
    customer: { select: { id: true, name: true, customer_type: true } },
    guest_stay_id: true,
    invoice_line: {
        select: {
            description: true,
            quantity: true,
            unit_price_lkr: true,
            amount_lkr: true,
            order_id: true,
        },
    },
    invoice_adjustment: {
        select: {
            adjustment_type: true,
            signed_amount_lkr: true,
            reason: true,
            created_at: true,
        },
    },
    payment: {
        select: {
            id: true,
            method: true,
            status: true,
            amount_lkr: true,
            recorded_at: true,
        },
    },
} satisfies Prisma.invoiceSelect;

type InvoiceRecord = Prisma.invoiceGetPayload<{ select: typeof invoiceSelect }>;

function invoiceWithBalance(record: InvoiceRecord) {
    const payable = record.invoice_adjustment.reduce(
        (sum, adjustment) => sum.plus(adjustment.signed_amount_lkr),
        record.total_lkr,
    );
    const paid = record.payment
        .filter((payment) => payment.status === 'SETTLED')
        .reduce(
            (sum, payment) => sum.plus(payment.amount_lkr),
            new Prisma.Decimal(0),
        );
    return {
        ...record,
        payableLkr: payable.toFixed(2),
        paidLkr: paid.toFixed(2),
        outstandingLkr: payable.minus(paid).toFixed(2),
    };
}

@Injectable()
export class WorkspaceService {
    constructor(private readonly prisma: PrismaService) {}

    private require(actor: StaffPrincipal, roles: string[]) {
        if (!roles.includes(actor.role))
            throw new ForbiddenException('Role is not authorized');
    }

    private orderScope(actor: StaffPrincipal): Prisma.laundry_orderWhereInput {
        switch (actor.role) {
            case 'ADMIN':
                return {};
            case 'ROOM_BOY':
                return {
                    intake_staff_id: actor.id,
                    guest_stay_id: { not: null },
                };
            case 'LAUNDRY_STAFF':
                return { processing_staff_id: actor.id };
            case 'CASHIER':
                return {
                    OR: [
                        { guest_stay_id: null },
                        { intake_staff_id: actor.id },
                    ],
                };
            default:
                throw new ForbiddenException();
        }
    }

    async resolveQr(token: string) {
        const qr = await this.prisma.qr_code.findUnique({
            where: { token_hash: hashQrToken(token) },
            select: {
                qr_kind: true,
                revoked_at: true,
                room_id: true,
                room: { select: { room_no: true, is_active: true } },
            },
        });
        if (!qr || qr.revoked_at)
            throw new NotFoundException('QR code is unavailable');
        if (qr.qr_kind === 'COUNTER')
            return { kind: 'COUNTER', customerTypes: ['WALK_IN', 'CORPORATE'] };
        const stay =
            qr.room?.is_active &&
            (await this.prisma.guest_stay.findFirst({
                where: {
                    room_id: qr.room_id!,
                    checked_out_at: null,
                    checked_in_at: { lte: new Date() },
                    customer: { is_active: true, customer_type: 'GUEST' },
                },
                select: { id: true },
            }));
        if (!stay) throw new NotFoundException('QR code is unavailable');
        return {
            kind: 'ROOM',
            roomNo: qr.room!.room_no,
            customerTypes: ['GUEST'],
        };
    }

    async quote(input: z.infer<typeof quoteSchema>) {
        const context = await this.resolveQr(input.qrToken);
        if (!context.customerTypes.includes(input.customerType))
            throw new BadRequestException('QR does not match customer type');
        return this.calculateQuote(input, null);
    }

    async validateCorporate(token: string, registeredEmail: string) {
        const context = await this.resolveQr(token);
        if (context.kind !== 'COUNTER')
            throw new BadRequestException('Counter QR required');
        const account = await this.prisma.corporate_account.findFirst({
            where: {
                registered_email: registeredEmail,
                is_active: true,
                customer: { is_active: true },
            },
            select: { id: true },
        });
        if (!account)
            throw new NotFoundException(
                'Company account unavailable. Contact the cashier.',
            );
        return { valid: true };
    }

    async staffQuote(
        actor: StaffPrincipal,
        input: z.infer<typeof staffQuoteSchema>,
    ) {
        this.require(
            actor,
            input.customerType === 'GUEST'
                ? ['ADMIN', 'ROOM_BOY', 'CASHIER']
                : ['ADMIN', 'CASHIER'],
        );
        return this.calculateQuote(input, input.corporateAccountId ?? null);
    }

    private async calculateQuote(
        input: z.infer<typeof staffQuoteSchema>,
        accountId: string | null,
    ) {
        const now = new Date();
        return this.prisma.$transaction(
            async (tx) => {
                if (
                    accountId &&
                    !(await tx.corporate_account.findFirst({
                        where: {
                            id: accountId,
                            is_active: true,
                            customer: { is_active: true },
                        },
                        select: { id: true },
                    }))
                ) {
                    throw new NotFoundException(
                        'Corporate account unavailable',
                    );
                }
                const tier = await tx.service_tier.findFirst({
                    where: { id: input.serviceTierId, is_active: true },
                });
                if (!tier)
                    throw new UnprocessableEntityException(
                        'Service tier unavailable',
                    );
                const tax = await tx.tax_rate.findFirst({
                    where: { effective_from: { lte: now } },
                    orderBy: { effective_from: 'desc' },
                });
                let subtotal = new Prisma.Decimal(0);
                const lines = [];
                for (const item of input.items) {
                    const rates = await tx.price_rule.findMany({
                        where: {
                            customer_type: input.customerType,
                            corporate_account_id: accountId,
                            item_type_id: item.itemTypeId,
                            service_type_id: item.serviceTypeId,
                            item_type: { is_active: true },
                            service_type: { is_active: true },
                            effective_from: { lte: now },
                            OR: [
                                { effective_until: null },
                                { effective_until: { gt: now } },
                            ],
                        },
                        take: 2,
                        select: { unit_price_lkr: true },
                    });
                    if (rates.length !== 1)
                        throw new UnprocessableEntityException(
                            'Applicable item rate unavailable',
                        );
                    const amount = rates[0].unit_price_lkr.times(item.quantity);
                    subtotal = subtotal.plus(amount);
                    lines.push({
                        ...item,
                        unitPriceLkr: rates[0].unit_price_lkr.toFixed(2),
                        amountLkr: amount.toFixed(2),
                    });
                }
                const surcharge = subtotal
                    .times(tier.surcharge_percent)
                    .div(100)
                    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
                const net = subtotal.plus(surcharge);
                const taxAmount = tax
                    ? net
                          .times(tax.percent)
                          .div(100)
                          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
                    : null;
                return {
                    estimate: true,
                    lines,
                    turnaroundHours: tier.turnaround_hours,
                    subtotalLkr: subtotal.toFixed(2),
                    surchargeLkr: surcharge.toFixed(2),
                    taxLkr: taxAmount?.toFixed(2) ?? null,
                    totalBeforeTaxLkr: net.toFixed(2),
                    totalLkr: taxAmount ? net.plus(taxAmount).toFixed(2) : null,
                };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
        );
    }

    async orders(actor: StaffPrincipal, q: SearchInput) {
        const scope = this.orderScope(actor);
        const search: Prisma.laundry_orderWhereInput = q.search
            ? {
                  OR: [
                      {
                          order_ref: {
                              contains: q.search,
                              mode: 'insensitive',
                          },
                      },
                      ...(actor.role === 'LAUNDRY_STAFF'
                          ? []
                          : [
                                {
                                    customer: {
                                        name: {
                                            contains: q.search,
                                            mode: 'insensitive' as const,
                                        },
                                    },
                                },
                                {
                                    customer: {
                                        mobile: { contains: q.search },
                                    },
                                },
                                {
                                    guest_stay_laundry_order_guest_stay_idToguest_stay:
                                        {
                                            room: {
                                                room_no: {
                                                    contains: q.search,
                                                    mode: 'insensitive' as const,
                                                },
                                            },
                                        },
                                },
                            ]),
                  ],
              }
            : {};
        const where = {
            AND: [scope, search, q.status ? { status: q.status } : {}],
        };
        const [rows, total] = await Promise.all([
            this.prisma.laundry_order.findMany({
                where,
                select: orderSelect,
                orderBy: [{ submitted_at: 'asc' }, { id: 'asc' }],
                skip: q.offset,
                take: q.limit,
            }),
            this.prisma.laundry_order.count({ where }),
        ]);
        return {
            rows: rows.map((row) =>
                actor.role === 'LAUNDRY_STAFF'
                    ? {
                          ...row,
                          customer: row.customer
                              ? { customer_type: row.customer.customer_type }
                              : null,
                      }
                    : row,
            ),
            total,
        };
    }

    async order(actor: StaffPrincipal, id: string) {
        const order = await this.prisma.laundry_order.findFirst({
            where: { AND: [this.orderScope(actor), { id }] },
            select: {
                ...orderSelect,
                order_status_event: {
                    select: {
                        from_status: true,
                        to_status: true,
                        occurred_at: true,
                        actor_type: true,
                    },
                    orderBy: { occurred_at: 'asc' },
                },
            },
        });
        if (!order) throw new NotFoundException('Order unavailable');
        return actor.role === 'LAUNDRY_STAFF'
            ? {
                  ...order,
                  customer: order.customer
                      ? { customer_type: order.customer.customer_type }
                      : null,
              }
            : order;
    }

    async assignedStays(actor: StaffPrincipal) {
        this.require(actor, ['ROOM_BOY']);
        return this.prisma.guest_stay.findMany({
            where: {
                checked_out_at: null,
                checked_in_at: { lte: new Date() },
                customer: { is_active: true },
                room: { is_active: true, assigned_room_boy_id: actor.id },
            },
            select: {
                id: true,
                room: { select: { room_no: true } },
                checked_in_at: true,
            },
            orderBy: { checked_in_at: 'asc' },
        });
    }

    async customers(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN', 'CASHIER']);
        const mobileSearch = q.search?.replace(/[\s().-]/g, '');
        return this.prisma.customer.findMany({
            where: {
                is_active: true,
                customer_type: { in: ['WALK_IN', 'CORPORATE'] },
                ...(q.search
                    ? {
                          OR: [
                              {
                                  name: {
                                      contains: q.search,
                                      mode: 'insensitive',
                                  },
                              },
                              ...(mobileSearch
                                  ? [{ mobile: { contains: mobileSearch } }]
                                  : []),
                              {
                                  corporate_account: {
                                      registered_email: {
                                          contains: q.search,
                                          mode: 'insensitive',
                                      },
                                  },
                              },
                          ],
                      }
                    : {}),
            },
            select: {
                id: true,
                name: true,
                customer_type: true,
                mobile: true,
                corporate_account: {
                    select: {
                        id: true,
                        registered_email: true,
                        billing_cycle: true,
                        credit_days: true,
                        is_active: true,
                    },
                },
            },
            orderBy: { name: 'asc' },
            skip: q.offset,
            take: q.limit,
        });
    }

    async invoices(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN', 'CASHIER']);
        const invoices = await this.prisma.invoice.findMany({
            where: {
                ...(q.status ? { status: q.status } : {}),
                ...(q.search
                    ? {
                          OR: [
                              {
                                  invoice_no: {
                                      contains: q.search,
                                      mode: 'insensitive',
                                  },
                              },
                              {
                                  customer: {
                                      name: {
                                          contains: q.search,
                                          mode: 'insensitive',
                                      },
                                  },
                              },
                          ],
                      }
                    : {}),
            },
            select: invoiceSelect,
            orderBy: [{ issued_at: 'desc' }, { id: 'asc' }],
            skip: q.offset,
            take: q.limit,
        });
        return invoices.map(invoiceWithBalance);
    }

    async invoice(actor: StaffPrincipal, id: string) {
        this.require(actor, ['ADMIN', 'CASHIER']);
        const record = await this.prisma.invoice.findUnique({
            where: { id },
            select: invoiceSelect,
        });
        if (!record) throw new NotFoundException('Invoice unavailable');
        return invoiceWithBalance(record);
    }

    async dashboard(actor: StaffPrincipal) {
        this.require(actor, ['ADMIN']);
        const [
            statuses,
            overdue,
            unassigned,
            pendingFolios,
            undelivered,
            lastClose,
        ] = await Promise.all([
            this.prisma.laundry_order.groupBy({
                by: ['status'],
                _count: { _all: true },
            }),
            this.prisma.laundry_order.count({
                where: {
                    status: { in: ['RECEIVED', 'PROCESSING', 'READY'] },
                    due_at: { lt: new Date() },
                },
            }),
            this.prisma.laundry_order.count({
                where: { status: 'RECEIVED', processing_staff_id: null },
            }),
            this.prisma.folio_posting.count({
                where: { status: { not: 'POSTED' } },
            }),
            this.prisma.notification.count({
                where: { status: 'UNDELIVERED' },
            }),
            this.prisma.day_end_close.findFirst({
                where: { status: 'CLOSED' },
                orderBy: { business_date: 'desc' },
                select: { business_date: true },
            }),
        ]);
        return {
            statuses,
            overdue,
            unassigned,
            pendingFolios,
            undelivered,
            reportCutoff: lastClose?.business_date ?? null,
        };
    }

    async approvals(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN']);
        const [threshold, requests] = await Promise.all([
            this.prisma.system_setting.findUnique({
                where: { setting_key: APPROVAL_THRESHOLD_KEY },
                select: { setting_value: true },
            }),
            this.prisma.laundry_order.findMany({
                where: {
                    status: { in: [...openStatuses, 'COLLECTED'] },
                    invoice_line: { none: {} },
                    notification: {
                        some: {
                            event_name: 'HIGH_VALUE_ORDER_APPROVAL_REQUESTED',
                        },
                    },
                },
                select: orderSelect,
                orderBy: { submitted_at: 'asc' },
                skip: q.offset,
                take: q.limit,
            }),
        ]);
        const events = await this.prisma.audit_event.findMany({
            where: {
                entity_name: 'laundry_order',
                entity_id: { in: requests.map((order) => order.id) },
                action: {
                    in: [
                        'REQUEST_HIGH_VALUE_ORDER_APPROVAL',
                        'APPROVE_HIGH_VALUE_ORDER',
                    ],
                },
            },
            select: {
                entity_id: true,
                action: true,
                occurred_at: true,
                actor_staff_id: true,
                details: true,
            },
            orderBy: { occurred_at: 'desc' },
        });
        return {
            thresholdLkr: threshold?.setting_value ?? null,
            requests: requests.map((order) => ({
                ...order,
                approvalEvents: events.filter(
                    (event) => event.entity_id === order.id,
                ),
            })),
        };
    }

    async qrDirectory(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN']);
        return this.prisma.qr_code.findMany({
            select: {
                id: true,
                qr_kind: true,
                room_id: true,
                created_at: true,
                revoked_at: true,
                created_by_staff_id: true,
                room: { select: { room_no: true } },
            },
            orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
            skip: q.offset,
            take: q.limit,
        });
    }

    async audit(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN']);
        return this.prisma.audit_event.findMany({
            where: q.search
                ? {
                      OR: [
                          {
                              action: {
                                  contains: q.search,
                                  mode: 'insensitive',
                              },
                          },
                          {
                              entity_name: {
                                  contains: q.search,
                                  mode: 'insensitive',
                              },
                          },
                          {
                              staff_user: {
                                  display_name: {
                                      contains: q.search,
                                      mode: 'insensitive',
                                  },
                              },
                          },
                      ],
                  }
                : {},
            select: {
                id: true,
                actor_staff_id: true,
                entity_name: true,
                entity_id: true,
                action: true,
                occurred_at: true,
                details: true,
                staff_user: { select: { display_name: true } },
            },
            orderBy: [{ occurred_at: 'desc' }, { id: 'asc' }],
            skip: q.offset,
            take: q.limit,
        });
    }

    async deliveryLog(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN']);
        return this.prisma.notification.findMany({
            where: {
                ...(q.status ? { status: q.status } : {}),
                channel: { not: 'IN_APP' },
            },
            select: {
                id: true,
                event_name: true,
                channel: true,
                status: true,
                attempt_count: true,
                created_at: true,
                sent_at: true,
                order_id: true,
                invoice_id: true,
            },
            orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
            skip: q.offset,
            take: q.limit,
        });
    }
}
