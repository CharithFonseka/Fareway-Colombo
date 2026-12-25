import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
    UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { hashQrToken } from '../hotel/access-tokens.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { APPROVAL_THRESHOLD_KEY, requireHighValueApproval } from '../billing/approval-gate.js';
import { calculateFinalInvoice } from '../billing/final-invoice.js';
import { z } from 'zod';
import { orderMessages } from '../notifications/order-message.service.js';
import { colomboBusinessDate } from '../billing/business-date.js';
import { normalizeWalkInMobile } from '../walk-in-orders/walk-in-orders.service.js';
import {
    quoteSchema,
    staffQuoteSchema,
    staffAvailabilitySchema,
    type SearchInput,
    type OrderSearchInput,
    type CustomerSearchInput,
    type InvoiceSearchInput,
    type AuditSearchInput,
    type DeliverySearchInput,
} from './workspace.schemas.js';

const openStatuses = ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'];
const pendingApprovalRequest: Prisma.laundry_orderWhereInput = {
    status: { in: ['READY', 'COLLECTED'] },
    invoice_line: { none: {} },
    notification: { some: { event_name: 'HIGH_VALUE_ORDER_APPROVAL_REQUESTED' } },
};
const unassignedOrder: Prisma.laundry_orderWhereInput = {
    status: 'RECEIVED', processing_staff_id: null,
};
function overdueOrder(now: Date): Prisma.laundry_orderWhereInput {
    return { status: { in: ['RECEIVED', 'PROCESSING', 'READY'] }, due_at: { lt: now } };
}
const exceptionSelect = {
    id: true, order_ref: true, status: true, is_internal: true, due_at: true,
    customer: { select: { customer_type: true } },
    staff_user_laundry_order_processing_staff_idTostaff_user: { select: { display_name: true } },
    staff_user_laundry_order_intake_staff_idTostaff_user: { select: { display_name: true } },
} satisfies Prisma.laundry_orderSelect;

const orderSelect = {
    id: true,
    handling_note: true,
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
    staff_user_laundry_order_processing_staff_idTostaff_user:{select:{display_name:true}},
    staff_user_laundry_order_intake_staff_idTostaff_user:{select:{display_name:true}},
    guest_stay_id: true,
    customer: { select: { id: true, name: true, customer_type: true } },
    guest_stay_laundry_order_guest_stay_idToguest_stay: {
        select: { room: { select: { room_no: true } } },
    },
    service_tier: { select: { id: true, name: true, turnaround_hours: true } },
    order_status_event: { where: {to_status:'READY'},orderBy: {occurred_at:'desc'},take:1,select:{occurred_at:true} },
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
    folio_posting_folio_posting_invoice_idToinvoice:{select:{id:true,status:true,method:true,amount_lkr:true,posted_at:true}},
    invoice_line: {
        select: {
            description: true,
            quantity: true,
            unit_price_lkr: true,
            amount_lkr: true,
            order_id: true,
            line_type:true,
            laundry_order:{select:{order_ref:true}},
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
            card_last4:true,
            bank_reference:true,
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
        payment:record.payment.map(({card_last4,bank_reference,...payment})=>({...payment,maskedReference:card_last4?'•••• '+card_last4:bank_reference?'•••• '+bank_reference.slice(-4):null})),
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

    // Only expose the selectable pairs. Prices are still checked at quote and submission.
    private async availableServices(customerType: string, accountId: string | null) {
        const now = new Date();
        const pairs = await this.prisma.price_rule.groupBy({
            by: ['item_type_id', 'service_type_id'],
            where: {
                customer_type: customerType,
                corporate_account_id: accountId,
                item_type: { is_active: true },
                service_type: { is_active: true },
                effective_from: { lte: now },
                OR: [{ effective_until: null }, { effective_until: { gt: now } }],
            },
            having: { id: { _count: { equals: 1 } } },
        });
        return pairs.map((pair) => ({
            itemTypeId: pair.item_type_id,
            serviceTypeId: pair.service_type_id,
        }));
    }

    async orderingContext(token: string) {
        const context = await this.resolveQr(token);
        const type = context.kind === 'ROOM' ? 'GUEST' : 'WALK_IN';
        return { ...context, availableServices: await this.availableServices(type, null) };
    }

    private requirePriceAccess(actor: StaffPrincipal, customerType: string) {
        this.require(actor, customerType === 'GUEST'
            ? ['ADMIN', 'ROOM_BOY', 'CASHIER']
            : ['ADMIN', 'CASHIER']);
    }

    async staffAvailability(actor: StaffPrincipal, input: z.infer<typeof staffAvailabilitySchema>) {
        this.requirePriceAccess(actor, input.customerType);
        if (input.corporateAccountId) {
            const account = await this.prisma.corporate_account.findFirst({
                where: {
                    id: input.corporateAccountId,
                    is_active: true,
                    customer: { is_active: true },
                },
                select: { id: true },
            });
            if (!account) throw new NotFoundException('Corporate account unavailable');
        }
        return this.availableServices(input.customerType, input.corporateAccountId ?? null);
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
        return { valid: true, availableServices: await this.availableServices('CORPORATE', account.id) };
    }

    async staffQuote(
        actor: StaffPrincipal,
        input: z.infer<typeof staffQuoteSchema>,
    ) {
        this.requirePriceAccess(actor, input.customerType);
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

    private async approvalReviewWhere(now: Date, orderIds?: string[]): Promise<Prisma.laundry_orderWhereInput> {
        const candidatesWhere: Prisma.laundry_orderWhereInput = orderIds
            ? { AND: [pendingApprovalRequest, { id: { in: orderIds } }] }
            : pendingApprovalRequest;
        const [setting, tax] = await Promise.all([
            this.prisma.system_setting.findUnique({
                where: { setting_key: APPROVAL_THRESHOLD_KEY },
                select: { setting_value: true },
            }),
            this.prisma.tax_rate.findFirst({
                where: { effective_from: { lte: now } },
                orderBy: { effective_from: 'desc' },
                select: { id: true, percent: true },
            }),
        ]);
        // Unbilled approval requests still require review when configuration is missing.
        if (!setting || !tax) return candidatesWhere;
        const threshold = new Prisma.Decimal(setting.setting_value);
        const candidates = await this.prisma.laundry_order.findMany({
            where: candidatesWhere,
            select: {
                id: true, tier_surcharge_percent: true,
                service_tier: { select: { name: true, turnaround_hours: true } },
                order_item: { select: {
                    id: true, item_type_id: true, service_type_id: true,
                    item_type: { select: { name: true } },
                    service_type: { select: { name: true } },
                    verified_qty: true, unit_price_lkr: true,
                } },
            },
        });
        const needsReview = await Promise.all(candidates.map(async order => {
            try {
                const calculated = calculateFinalInvoice(order, tax.percent);
                if (calculated.totalLkr.lte(threshold)) return null;
                const approval = await requireHighValueApproval(
                    this.prisma, order.id, calculated.totalLkr, tax.id,
                );
                return approval ? null : order.id;
            } catch (error) {
                if (error instanceof ConflictException) return order.id;
                throw error;
            }
        }));
        return { AND: [candidatesWhere, { id: { in: needsReview.filter(id => id !== null) } }] };
    }

    async orders(actor: StaffPrincipal, q: OrderSearchInput) {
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
                                        mobile: { contains: q.search.replace(/[\s().-]/g,'') || q.search },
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
        const filters: Prisma.laundry_orderWhereInput[] = [scope, search];
        let approvalWhere: Prisma.laundry_orderWhereInput | undefined;
        if (q.status) {
            filters.push(q.status === 'COMPLETED'
                ? { status: { in: ['DELIVERED', 'COLLECTED'] } }
                : q.status==='WORKING'?{status:{in:['RECEIVED','PROCESSING']}}:{ status: q.status });
        }
        if (q.category) {
            filters.push(q.category === 'INTERNAL'
                ? { is_internal: true }
                : { is_internal: false, customer: { customer_type: q.category } });
        }
        if (q.staffId) filters.push({ OR: [
            { processing_staff_id: q.staffId }, { intake_staff_id: q.staffId },
        ] });
        if (q.tierId) filters.push({ service_tier_id: q.tierId });
        if (q.customerId) {
            this.require(actor,['ADMIN','CASHIER']);
            filters.push({customer_id:q.customerId});
        }
        if (q.source) filters.push({source:q.source});
        if (q.active==='true') filters.push({status:{in:openStatuses}});
        if (q.from || q.to) filters.push({submitted_at:colomboRange(q.from,q.to)});
        if (q.readyFrom) filters.push({order_status_event:{some:{to_status:'READY',occurred_at:colomboRange(q.readyFrom,q.readyFrom)}}});
        if (q.attention) {
            if (['all', 'approval', 'duplicates', 'issues'].includes(q.attention)) this.require(actor, ['ADMIN']);
            const now = new Date();
            const overdue = overdueOrder(now);
            if (q.attention === 'overdue') filters.push(overdue);
            else if (q.attention === 'unassigned') filters.push(unassignedOrder);
            else if (q.attention === 'duplicates') filters.push({
                is_internal: false,
                status: { in: openStatuses },
                duplicate_override_by_staff_id: null,
                guest_stay_laundry_order_guest_stay_idToguest_stay: { is: { checked_out_at: null } },
            });
            else if (q.attention === 'issues') filters.push({
                status: { in: openStatuses },
                order_item: { some: { item_issue: { some: { resolved_at: null } } } },
            });
            else {
                approvalWhere = await this.approvalReviewWhere(now);
                filters.push(q.attention === 'approval' ? approvalWhere : { OR: [overdue, unassignedOrder, approvalWhere] });
            }
        }
        const where: Prisma.laundry_orderWhereInput = { AND: filters };
        const [rows, total] = await Promise.all([
            this.prisma.laundry_order.findMany({
                where,
                select: orderSelect,
                orderBy: q.sort==='due'?[{due_at:{sort:'asc',nulls:'last'}},{received_at:'asc'},{id:'asc'}]:[{ submitted_at: 'asc' }, { id: 'asc' }],
                skip: q.offset,
                take: q.limit,
            }),
            this.prisma.laundry_order.count({ where }),
        ]);
        if (actor.role === 'ADMIN' && rows.length) {
            const ids = rows.map(row => row.id);
            const flagged = await this.prisma.laundry_order.findMany({
                where: { AND: [
                    approvalWhere ?? await this.approvalReviewWhere(new Date(), ids),
                    { id: { in: ids } },
                ] },
                select: { id: true },
            });
            const awaitingReview = new Set(flagged.map(row => row.id));
            return {
                rows: rows.map(row => ({ ...row, requiresApprovalReview: awaitingReview.has(row.id) })),
                total,
            };
        }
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

    async counterSummary(actor: StaffPrincipal) {
        this.require(actor,['CASHIER','ROOM_BOY']);
        const scope=this.orderScope(actor);
        const active=await this.prisma.laundry_order.groupBy({by:['status'],where:{AND:[scope,{status:{in:openStatuses}}]},_count:{_all:true}});
        const [newQr,walkIn,corporate,guestInternal]=await Promise.all([
            this.prisma.laundry_order.count({where:{AND:[scope,{status:'REQUESTED',source:'QR'}]}}),
            this.prisma.laundry_order.count({where:{AND:[scope,{status:'READY',customer:{customer_type:'WALK_IN'}}]}}),
            this.prisma.laundry_order.count({where:{AND:[scope,{status:'READY',customer:{customer_type:'CORPORATE'}}]}}),
            this.prisma.laundry_order.count({where:{AND:[scope,{status:'READY',OR:[{is_internal:true},{customer:{customer_type:'GUEST'}}]}]}}),
        ]);
        return {statuses:Object.fromEntries(active.map(row=>[row.status,row._count._all])),newQr,walkIn,corporate,guestInternal};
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
        if (actor.role === 'ADMIN') {
            const details = await this.prisma.laundry_order.findUnique({
                where: { id },
                select: {
                    tier_surcharge_percent: true,
                    order_item: {
                        select: {
                            id: true, unit_price_lkr: true,
                            item_count_change: {
                                select: { id: true, old_qty: true, new_qty: true, reason: true,
                                    changed_at: true, staff_user: { select: { display_name: true } } },
                                orderBy: { changed_at: 'asc' },
                            },
                            item_issue: { select: { id: true, photo_object_key: true } },
                        },
                    },
                    invoice_line: {
                        select: { invoice: { select: { id: true, invoice_no: true, status: true,
                            total_lkr: true, invoice_type: true } } },
                        distinct: ['invoice_id'],
                    },
                },
            });
            return {
                ...order,
                adminDetails: details ? {
                    tierSurchargePercent: details.tier_surcharge_percent.toFixed(2),
                    items: details.order_item.map(item => ({
                        id: item.id,
                        unitPriceLkr: item.unit_price_lkr.toFixed(2),
                        countChanges: item.item_count_change,
                        issues: item.item_issue.map(issue => ({ id: issue.id, hasPhoto: !!issue.photo_object_key })),
                    })),
                    invoices: details.invoice_line.map(line => line.invoice),
                } : null,
            };
        }
        if (actor.role === 'CASHIER' || actor.role === 'ROOM_BOY') {
            const itemHistory=await this.prisma.order_item.findMany({where:{order_id:id},select:{id:true,item_count_change:{select:{old_qty:true,new_qty:true,reason:true,changed_at:true},orderBy:{changed_at:'asc'}},item_issue:{select:{id:true,photo_object_key:true}}}});
            const guestBill=actor.role==='ROOM_BOY'&&order.status==='DELIVERED'?await this.prisma.invoice.findFirst({where:{invoice_type:'GUEST',invoice_line:{some:{order_id:id}}},select:{invoice_no:true,total_lkr:true,folio_posting_folio_posting_invoice_idToinvoice:{select:{status:true,amount_lkr:true}}}}):null;
            return {...order,intakeDetails:itemHistory.map(item=>({id:item.id,countChanges:item.item_count_change,issues:item.item_issue.map(issue=>({id:issue.id,hasPhoto:!!issue.photo_object_key}))})),guestBill};
        }
        if(actor.role==='LAUNDRY_STAFF') {
            const itemHistory=await this.prisma.order_item.findMany({where:{order_id:id},select:{id:true,item_issue:{select:{id:true,photo_object_key:true,staff_user_item_issue_reported_by_staff_idTostaff_user:{select:{display_name:true}},staff_user_item_issue_resolved_by_staff_idTostaff_user:{select:{display_name:true}}}}}});
            return {
                  ...order,
                  customer: order.customer
                      ? { customer_type: order.customer.customer_type }
                      : null,
                  processingDetails:itemHistory.map(item=>({id:item.id,issues:item.item_issue.map(issue=>({id:issue.id,hasPhoto:!!issue.photo_object_key,reportedBy:issue.staff_user_item_issue_reported_by_staff_idTostaff_user.display_name,resolvedBy:issue.staff_user_item_issue_resolved_by_staff_idTostaff_user?.display_name??null}))})),
            };
        }
        return order;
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
                laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay:{where:{status:{in:openStatuses},intake_staff_id:actor.id},select:{id:true,order_ref:true,status:true},orderBy:{submitted_at:'asc'}},
            },
            orderBy: { checked_in_at: 'asc' },
        });
    }

    async customers(actor: StaffPrincipal, q: CustomerSearchInput) {
        this.require(actor, ['ADMIN', 'CASHIER']);
        const mobileSearch = q.search?.replace(/[\s().-]/g, '');
        return this.prisma.customer.findMany({
            where: {
                ...(q.mobile ? { mobile: normalizeWalkInMobile(q.mobile) } : {is_active:true}),
                customer_type: q.mobile ? 'WALK_IN' : q.category ?? { in: ['WALK_IN', 'CORPORATE'] },
                ...(q.search && !q.mobile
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
                              { email: { contains: q.search, mode: 'insensitive' } },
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
                email: true,
                notification_channel: true,
                is_active: true,
                laundry_order: { orderBy: { submitted_at: 'desc' }, take: 1, select: { id: true, order_ref: true } },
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
            orderBy: [{ name: 'asc' }, { id: 'asc' }],
            skip: q.offset,
            take: q.limit,
        });
    }

    async invoices(actor: StaffPrincipal, q: InvoiceSearchInput) {
        this.require(actor, ['ADMIN', 'CASHIER']);
        const invoices = await this.prisma.invoice.findMany({
            where: {
                ...(q.status ? { status: q.status } : {}),
                ...(q.invoiceType ? { invoice_type: q.invoiceType } : {}),
                ...(q.orderId?{invoice_line:{some:{order_id:q.orderId}}}:{}),
                ...(q.periodDate?{period_start:{lte:new Date(q.periodDate+'T00:00:00Z')},period_end:{gte:new Date(q.periodDate+'T00:00:00Z')}}:{}),
                ...(q.adjustmentsOnly ? { invoice_adjustment: { some: {} } } : {}),
                ...(q.from || q.to ? { issued_at: {
                    ...(q.from ? { gte: new Date(q.from+'T00:00:00+05:30') } : {}),
                    ...(q.to ? { lt: new Date(Date.parse(q.to+'T00:00:00+05:30')+86_400_000) } : {}),
                } } : {}),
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
                              {invoice_line:{some:{laundry_order:{order_ref:{contains:q.search,mode:'insensitive'}}}}},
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
        const now = new Date();
        const overdueWhere = overdueOrder(now);
        const approvalWhere = await this.approvalReviewWhere(now);
        const [
            statuses, overdue, unassigned, pendingFolios, undelivered, lastClose,
            processingOverdue, approvalRequests, overdueRows, unassignedRows, approvalRows,
            openDay, pendingFolioRows, failedNotificationRows,
        ] = await Promise.all([
            this.prisma.laundry_order.groupBy({ by: ['status'], _count: { _all: true } }),
            this.prisma.laundry_order.count({ where: overdueWhere }),
            this.prisma.laundry_order.count({ where: unassignedOrder }),
            this.prisma.folio_posting.count({ where: { status: { not: 'POSTED' } } }),
            this.prisma.notification.count({ where: { status: 'UNDELIVERED' } }),
            this.prisma.day_end_close.findFirst({
                where: { status: 'CLOSED' }, orderBy: { business_date: 'desc' },
                select: { business_date: true },
            }),
            this.prisma.laundry_order.count({ where: { status: 'PROCESSING', due_at: { lt: now } } }),
            this.prisma.laundry_order.count({ where: approvalWhere }),
            this.prisma.laundry_order.findMany({
                where: overdueWhere, select: exceptionSelect,
                orderBy: [{ due_at: 'asc' }, { id: 'asc' }], take: 1,
            }),
            this.prisma.laundry_order.findMany({
                where: unassignedOrder, select: exceptionSelect,
                orderBy: [{ received_at: 'asc' }, { id: 'asc' }], take: 1,
            }),
            this.prisma.laundry_order.findMany({
                where: approvalWhere, select: exceptionSelect,
                orderBy: [{ submitted_at: 'asc' }, { id: 'asc' }], take: 1,
            }),
            this.prisma.day_end_close.findFirst({
                where: { status: 'OPEN' }, orderBy: { business_date: 'desc' },
                select: { business_date: true },
            }),
            this.prisma.folio_posting.findMany({
                where: { status: { not: 'POSTED' } }, take: 10,
                orderBy: { id: 'asc' },
                select: { id: true, status: true, amount_lkr: true,
                    guest_stay: { select: { room: { select: { room_no: true } } } },
                    invoice_folio_posting_invoice_idToinvoice: {
                        select: { invoice_no: true, invoice_line: {
                            distinct: ['order_id'], select: { laundry_order: { select: { id: true, order_ref: true } } },
                        } },
                    },
                },
            }),
            this.prisma.notification.findMany({
                where: { status: 'UNDELIVERED' }, take: 10,
                orderBy: [{ created_at: 'desc' }, { id: 'asc' }],
                select: { id: true, event_name: true, channel: true, attempt_count: true, created_at: true,
                    laundry_order: { select: { id: true, order_ref: true } },
                    invoice: { select: { invoice_no: true } },
                },
            }),
        ]);
        return {
            statuses, overdue, unassigned, pendingFolios, undelivered, processingOverdue,
            approvalRequests, businessDate: openDay?.business_date ?? null,
            reportCutoff: lastClose?.business_date ?? null,
            updatedAt: now,
            exceptions: [
                ...overdueRows.map(order => ({ ...order, kind: 'overdue' as const })),
                ...approvalRows.map(order => ({ ...order, kind: 'approval' as const })),
                ...unassignedRows.map(order => ({ ...order, kind: 'unassigned' as const })),
            ],
            pendingFolioRows,
            failedNotificationRows,
        };
    }

    async approvals(actor: StaffPrincipal, q: SearchInput) {
        this.require(actor, ['ADMIN']);
        const where: Prisma.laundry_orderWhereInput = { AND: [
            q.status === 'PENDING' ? await this.approvalReviewWhere(new Date()) : {
                status: { in: [...openStatuses, 'COLLECTED'] },
                invoice_line: { none: {} },
                notification: { some: { event_name: 'HIGH_VALUE_ORDER_APPROVAL_REQUESTED' } },
            },
            ...(q.search ? [{ OR: [
                { order_ref: { contains: q.search, mode: 'insensitive' as const } },
                { customer: { name: { contains: q.search, mode: 'insensitive' as const } } },
            ] }] : []),
        ] };
        const [threshold, requests, total] = await Promise.all([
            this.prisma.system_setting.findUnique({
                where: { setting_key: APPROVAL_THRESHOLD_KEY },
                select: { setting_value: true },
            }),
            this.prisma.laundry_order.findMany({
                where,
                select: orderSelect,
                orderBy: [{ submitted_at: 'asc' }, { id: 'asc' }],
                skip: q.offset,
                take: q.limit,
            }),
            this.prisma.laundry_order.count({ where }),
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
            total,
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

    async auditFilters(actor: StaffPrincipal) {
        this.require(actor, ['ADMIN']);
        const [actions, entities] = await Promise.all([
            this.prisma.audit_event.findMany({ distinct: ['action'], select: { action: true }, orderBy: { action: 'asc' } }),
            this.prisma.audit_event.findMany({ distinct: ['entity_name'], select: { entity_name: true }, orderBy: { entity_name: 'asc' } }),
        ]);
        return { actions: actions.map(row => row.action), entities: entities.map(row => row.entity_name) };
    }

    async audit(actor: StaffPrincipal, q: AuditSearchInput) {
        this.require(actor, ['ADMIN']);
        const search = q.search?.trim();
        const referenceIds: string[] = [];
        if (search) {
            const [orders, invoices] = await Promise.all([
                this.prisma.laundry_order.findMany({ where: { order_ref: { contains: search, mode: 'insensitive' } }, select: { id: true, order_item: { select: { id: true, item_issue: { select: { id: true } } } } } }),
                this.prisma.invoice.findMany({ where: { invoice_no: { contains: search, mode: 'insensitive' } }, select: { id: true, invoice_adjustment: { select: { id: true } }, payment: { select: { id: true } } } }),
            ]);
            for (const order of orders) referenceIds.push(order.id, ...order.order_item.flatMap(item => [item.id, ...item.item_issue.map(issue => issue.id)]));
            for (const invoice of invoices) referenceIds.push(invoice.id, ...invoice.invoice_adjustment.map(item => item.id), ...invoice.payment.map(item => item.id));
            if (z.uuid().safeParse(search).success) referenceIds.push(search);
        }
        const rows = await this.prisma.audit_event.findMany({
            where: {
                ...(q.action ? { action: q.action } : {}),
                ...(q.entity ? { entity_name: q.entity } : {}),
                ...(q.role === 'SYSTEM' ? { actor_staff_id: null } : q.role ? { staff_user: { role: q.role } } : {}),
                ...(q.from || q.to ? { occurred_at: colomboRange(q.from, q.to) } : {}),
                ...(search ? { OR: [
                    { action: { contains: search, mode: 'insensitive' } },
                    { entity_name: { contains: search, mode: 'insensitive' } },
                    { staff_user: { display_name: { contains: search, mode: 'insensitive' } } },
                    { entity_id: { in: referenceIds } },
                ] } : {}),
            },
            select: { id: true, actor_staff_id: true, entity_name: true, entity_id: true, action: true, occurred_at: true, details: true, staff_user: { select: { display_name: true, role: true } } },
            orderBy: [{ occurred_at: 'desc' }, { id: 'asc' }],
            skip: q.offset, take: q.limit,
        });
        const ids = rows.map(row => row.entity_id);
        const [orders, invoices, items, issues, adjustments, payments] = await Promise.all([
            this.prisma.laundry_order.findMany({ where: { id: { in: ids } }, select: { id: true, order_ref: true } }),
            this.prisma.invoice.findMany({ where: { id: { in: ids } }, select: { id: true, invoice_no: true } }),
            this.prisma.order_item.findMany({ where: { id: { in: ids } }, select: { id: true, laundry_order: { select: { id: true, order_ref: true } } } }),
            this.prisma.item_issue.findMany({ where: { id: { in: ids } }, select: { id: true, order_item: { select: { laundry_order: { select: { id: true, order_ref: true } } } } } }),
            this.prisma.invoice_adjustment.findMany({ where: { id: { in: ids } }, select: { id: true, invoice: { select: { id: true, invoice_no: true } } } }),
            this.prisma.payment.findMany({ where: { id: { in: ids } }, select: { id: true, invoice: { select: { id: true, invoice_no: true } } } }),
        ]);
        const references = new Map<string, { reference: string; orderId?: string; invoiceId?: string }>();
        for (const order of orders) references.set(order.id, { reference: order.order_ref, orderId: order.id });
        for (const invoice of invoices) references.set(invoice.id, { reference: invoice.invoice_no, invoiceId: invoice.id });
        for (const item of items) references.set(item.id, { reference: item.laundry_order.order_ref, orderId: item.laundry_order.id });
        for (const issue of issues) references.set(issue.id, { reference: issue.order_item.laundry_order.order_ref, orderId: issue.order_item.laundry_order.id });
        for (const entry of [...adjustments, ...payments]) references.set(entry.id, { reference: entry.invoice.invoice_no, invoiceId: entry.invoice.id });
        return rows.map(row => ({ ...row, details: safeAuditDetails(row.details), ...references.get(row.entity_id) }));
    }

    async deliveryLog(actor: StaffPrincipal, q: DeliverySearchInput) {
        this.require(actor, ['ADMIN']);
        const customerType = q.recipientType && q.recipientType !== 'STAFF' ? q.recipientType : undefined;
        const filters: Prisma.notificationWhereInput[] = [
            ...(q.scope !== 'all' ? [{ channel: { not: 'IN_APP' } }] : []),
            ...(q.channel ? [{ channel: q.channel }] : []),
            ...(q.status ? [{ status: q.status }] : []),
            ...(q.event ? [{ event_name: q.event }] : []),
            ...(q.from || q.to ? [{ created_at: colomboRange(q.from, q.to) }] : []),
        ];
        if (q.recipientType === 'STAFF') filters.push({ channel: 'IN_APP' });
        else if (customerType) filters.push({ channel: { not: 'IN_APP' }, OR: [
            { laundry_order: { customer: { customer_type: customerType } } },
            { invoice: { customer: { customer_type: customerType } } },
        ] });
        if (q.search) filters.push({ OR: [
            { laundry_order: { order_ref: { contains: q.search, mode: 'insensitive' } } },
            { invoice: { invoice_no: { contains: q.search, mode: 'insensitive' } } },
            { event_name: { contains: q.search, mode: 'insensitive' } },
        ] });
        const rows = await this.prisma.notification.findMany({
            where: { AND: filters },
            select: { id: true, event_name: true, channel: true, status: true, attempt_count: true, created_at: true, sent_at: true, order_id: true, invoice_id: true, recipient: true, last_error: true,
                laundry_order: { select: { order_ref: true, customer: { select: { customer_type: true } } } },
                invoice: { select: { invoice_no: true, customer: { select: { customer_type: true } } } },
            },
            orderBy: [{ created_at: 'desc' }, { id: 'asc' }], skip: q.offset, take: q.limit,
        });
        return rows.map(({ recipient, last_error, laundry_order, invoice, ...row }) => ({
            ...row, reference: laundry_order?.order_ref ?? invoice?.invoice_no ?? '—',
            recipientType: row.channel === 'IN_APP' ? 'STAFF' : laundry_order?.customer?.customer_type ?? invoice?.customer.customer_type ?? 'UNKNOWN',
            destination: maskDestination(row.channel,recipient), errorSummary: safeDeliveryError(last_error),
        }));
    }

    async deliverySummary(actor: StaffPrincipal) {
        this.require(actor, ['ADMIN']);
        const start = colomboBusinessDate(new Date()).toISOString().slice(0,10);
        const [sent, queued, retrying, failed, events] = await Promise.all([
            this.prisma.notification.count({ where: { channel:{not:'IN_APP'},status: 'SENT', sent_at: colomboRange(start,start) } }),
            this.prisma.notification.count({ where: { channel:{not:'IN_APP'},status: 'PENDING' } }),
            this.prisma.notification.count({ where: { channel:{not:'IN_APP'},status: 'RETRY' } }),
            this.prisma.notification.count({ where: { channel:{not:'IN_APP'},status: 'UNDELIVERED' } }),
            this.prisma.notification.findMany({ distinct: ['event_name'], select: { event_name: true }, orderBy: { event_name: 'asc' } }),
        ]);
        const smtpConfigured = ['SMTP_HOST','SMTP_USER','SMTP_PASSWORD','SMTP_FROM'].every(key=>!!process.env[key]);
        const whatsappConfigured = ['WHATSAPP_API_URL','WHATSAPP_ACCESS_TOKEN','WHATSAPP_PHONE_NUMBER_ID'].every(key=>!!process.env[key]);
        const templatesConfigured = Object.keys(orderMessages).filter(event=>!!process.env[`WHATSAPP_TEMPLATE_${event}`]).length;
        return { sent, queued, retrying, failed, events: events.map(row=>row.event_name), providers: {
            orderMessagesEnabled: process.env.ORDER_MESSAGE_ENABLED === 'true', invoiceEmailEnabled: process.env.INVOICE_EMAIL_ENABLED === 'true',
            smtpConfigured, whatsappConfigured, templatesConfigured, templatesRequired: Object.keys(orderMessages).length,
            trackingConfigured: (process.env.WALK_IN_TRACKING_SECRET?.length ?? 0) >= 32 && httpsUrl(process.env.WALK_IN_TRACKING_VIEW_URL),
            invoiceLinksConfigured: (process.env.CORPORATE_INVOICE_LINK_SECRET?.length ?? 0) >= 32 && httpsUrl(process.env.CORPORATE_INVOICE_VIEW_URL) && Number(process.env.CORPORATE_INVOICE_LINK_TTL_HOURS)>0,
        } };
    }
}

function colomboRange(from?: string, to?: string) {
    return { ...(from ? { gte: new Date(from+'T00:00:00+05:30') } : {}), ...(to ? { lt: new Date(Date.parse(to+'T00:00:00+05:30')+86_400_000) } : {}) };
}

function safeAuditDetails(value: Prisma.JsonValue): Prisma.JsonValue {
    if (Array.isArray(value)) return value.map(safeAuditDetails);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([key])=>!/password|token|secret|hash|email|mobile|phone|recipient|bank.?reference|card.?last|photo|object.?key|access.?code/i.test(key)).map(([key,entry])=>[key,safeAuditDetails(entry ?? null)]));
    return value;
}

function maskDestination(channel: string, value: string) {
    if (channel === 'IN_APP') return 'Staff inbox';
    if (channel === 'EMAIL' && value.includes('@')) return value[0]+'•••@'+value.split('@').pop();
    if (['WHATSAPP','SMS'].includes(channel)) return '•••• '+value.slice(-4);
    return 'Masked destination';
}

function safeDeliveryError(error: string | null) {
    if (!error) return null;
    const safe = ['Customer recipient unavailable','Corporate recipient unavailable','Tracking link configuration unavailable','WhatsApp delivery failed','SMTP configuration incomplete','SMTP delivery failed'];
    return safe.includes(error) ? error : 'Delivery could not be completed';
}

function httpsUrl(value?: string) {
    try { return !!value && new URL(value).protocol==='https:'; } catch { return false; }
}
