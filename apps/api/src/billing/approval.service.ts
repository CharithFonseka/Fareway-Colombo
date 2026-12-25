import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { APPROVAL_THRESHOLD_KEY, requireHighValueApproval } from './approval-gate.js';
import type { ApprovalThresholdInput, ApproveOrderInput } from './approval.schemas.js';
import { calculateFinalInvoice } from './final-invoice.js';
import { calculateReadyPreview } from './ready-preview.js';
import { collectionDiscount } from './collection-discount.js';
import type { ApplyDiscountInput } from './discount.schemas.js';

@Injectable()
export class ApprovalService {
    constructor(private readonly prisma: PrismaService) {}

    private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        try {
            return await this.prisma.$transaction(work, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch (error) {
            if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2034') {
                throw new ConflictException('Approval state changed; reload and retry');
            }
            throw error;
        }
    }

    private async requireStaff(tx: Prisma.TransactionClient, actorId: string, roles: readonly string[]) {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });

        if (!staff?.is_active || !roles.includes(staff.role)) {
            throw new ForbiddenException('Authorized staff required');
        }

        return staff.role;
    }

    private async loadBillableOrder(
        tx: Prisma.TransactionClient,
        orderId: string,
        now: Date,
        requester?: { id: string; role: string },
    ) {
        const order = await tx.laundry_order.findUnique({
            where: { id: orderId },
            select: {
                id: true,
                is_internal: true,
                guest_stay_id: true,
                intake_staff_id: true,
                customer: {
                    select: {
                        customer_type: true,
                        corporate_account: {
                            select: {
                                registered_email: true,
                                billing_cycle: true,
                                credit_days: true,
                                is_active: true,
                            },
                        },
                    },
                },
                status: true,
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
                        unit_price_lkr: true,
                        is_free: true,
                    },
                },
            },
        });

        if (
            !order ||
            order.is_internal ||
            (requester?.role === 'ROOM_BOY' &&
                (!order.guest_stay_id || order.intake_staff_id !== requester.id)) ||
            (requester?.role === 'CASHIER' && order.guest_stay_id && order.intake_staff_id !== requester.id)
        ) {
            throw new NotFoundException('Billable order not found');
        }

        if (!['READY', 'COLLECTED'].includes(order.status)) {
            throw new ConflictException('Order must be ready or collected for approval');
        }

        if (
            order.order_item.length === 0 ||
            order.order_item.some(
                (item) => item.verified_qty === null || (item.is_free && !item.unit_price_lkr.isZero()),
            )
        ) {
            throw new ConflictException('Order verification is incomplete');
        }

        const tax = await tx.tax_rate.findFirst({
            where: { effective_from: { lte: now } },
            orderBy: { effective_from: 'desc' },
            select: { id: true, percent: true },
        });

        if (!tax) {
            throw new ConflictException('An effective Admin tax rate is required');
        }

        const calculated = calculateFinalInvoice(order, tax.percent);
        return { order, tax, calculated };
    }

    private async requireConfiguredThreshold(tx: Prisma.TransactionClient) {
        const setting = await tx.system_setting.findUnique({
            where: { setting_key: APPROVAL_THRESHOLD_KEY },
            select: { setting_value: true },
        });

        if (!setting) {
            throw new ConflictException('Admin must configure the approval threshold');
        }

        return new Prisma.Decimal(setting.setting_value);
    }

    async getThreshold(actor: StaffPrincipal) {
        await this.requireStaff(this.prisma, actor.id, ['ADMIN']);
        const setting = await this.prisma.system_setting.findUnique({
            where: { setting_key: APPROVAL_THRESHOLD_KEY },
        });
        return { thresholdLkr: setting?.setting_value ?? null, updatedAt: setting?.updated_at ?? null };
    }

    async setThreshold(actor: StaffPrincipal, input: ApprovalThresholdInput) {
        return this.transaction(async (tx) => {
            await this.requireStaff(tx, actor.id, ['ADMIN']);

            const threshold = new Prisma.Decimal(input.thresholdLkr);
            const updatedAt = new Date();

            await tx.system_setting.upsert({
                where: { setting_key: APPROVAL_THRESHOLD_KEY },
                create: {
                    setting_key: APPROVAL_THRESHOLD_KEY,
                    setting_value: threshold.toFixed(2),
                    updated_by_staff_id: actor.id,
                    updated_at: updatedAt,
                },
                update: {
                    setting_value: threshold.toFixed(2),
                    updated_by_staff_id: actor.id,
                    updated_at: updatedAt,
                },
            });

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'system_setting',
                    entity_id: actor.id,
                    action: 'SET_HIGH_VALUE_APPROVAL_THRESHOLD',
                    details: {
                        settingKey: APPROVAL_THRESHOLD_KEY,
                        thresholdLkr: threshold.toFixed(2),
                    },
                },
            });

            return {
                settingKey: APPROVAL_THRESHOLD_KEY,
                thresholdLkr: threshold.toFixed(2),
                updatedAt,
            };
        });
    }

    async requestApproval(actor: StaffPrincipal, orderId: string, reason?: string) {
        return this.transaction(async (tx) => {
            const role = await this.requireStaff(tx, actor.id, ['ADMIN', 'CASHIER', 'ROOM_BOY']);

            const now = new Date();
            const { tax, calculated } = await this.loadBillableOrder(tx, orderId, now, {
                id: actor.id,
                role,
            });
            const threshold = await this.requireConfiguredThreshold(tx);

            if (calculated.totalLkr.lte(threshold)) {
                throw new ConflictException('Order total does not exceed the approval threshold');
            }

            const existingRequest = await tx.audit_event.findFirst({
                where: {
                    entity_name: 'laundry_order',
                    entity_id: orderId,
                    action: 'REQUEST_HIGH_VALUE_ORDER_APPROVAL',
                    AND: [
                        { details: { path: ['totalLkr'], equals: calculated.totalLkr.toFixed(2) } },
                        { details: { path: ['taxRateId'], equals: tax.id } },
                    ],
                },
                select: { occurred_at: true },
            });
            if (existingRequest)
                return {
                    orderId,
                    totalLkr: calculated.totalLkr.toFixed(2),
                    taxRateId: tax.id,
                    thresholdLkr: threshold.toFixed(2),
                    requestedAt: existingRequest.occurred_at,
                };

            const admins = await tx.staff_user.findMany({
                where: { role: 'ADMIN', is_active: true },
                select: { id: true },
            });

            if (admins.length > 0) {
                await tx.notification.createMany({
                    data: admins.map((admin) => ({
                        order_id: orderId,
                        event_name: 'HIGH_VALUE_ORDER_APPROVAL_REQUESTED',
                        channel: 'IN_APP',
                        recipient: admin.id,
                        status: 'PENDING',
                    })),
                });
            }

            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'laundry_order',
                    entity_id: orderId,
                    action: 'REQUEST_HIGH_VALUE_ORDER_APPROVAL',
                    details: {
                        totalLkr: calculated.totalLkr.toFixed(2),
                        taxRateId: tax.id,
                        thresholdLkr: threshold.toFixed(2),
                        ...(reason ? { reason } : {}),
                    },
                },
            });

            return {
                orderId,
                totalLkr: calculated.totalLkr.toFixed(2),
                taxRateId: tax.id,
                thresholdLkr: threshold.toFixed(2),
            };
        });
    }

    async previewApproval(actor: StaffPrincipal, orderId: string) {
        return this.transaction(async (tx) => {
            const role = await this.requireStaff(tx, actor.id, ['ADMIN', 'CASHIER', 'ROOM_BOY']);
            const { tax, calculated } = await this.loadBillableOrder(tx, orderId, new Date(), {
                id: actor.id,
                role,
            });
            const threshold = await this.requireConfiguredThreshold(tx);
            const required = calculated.totalLkr.gt(threshold);
            let approved = null;
            if (required) {
                try {
                    approved = await requireHighValueApproval(tx, orderId, calculated.totalLkr, tax.id);
                } catch (error) {
                    if (!(error instanceof ConflictException)) throw error;
                }
            }
            return {
                orderId,
                subtotalLkr: calculated.subtotalLkr.toFixed(2),
                taxLkr: calculated.taxLkr.toFixed(2),
                taxRateId: tax.id,
                totalLkr: calculated.totalLkr.toFixed(2),
                thresholdLkr: threshold.toFixed(2),
                required,
                approved,
                finalInvoice: false,
            };
        });
    }

    async billPreview(actor: StaffPrincipal, orderId: string, discountInput?: ApplyDiscountInput) {
        return this.transaction(async (tx) => {
            const role = await this.requireStaff(tx, actor.id, ['ADMIN', 'CASHIER', 'ROOM_BOY']);
            const now = new Date();
            const { order, tax, calculated } = await this.loadBillableOrder(tx, orderId, now, {
                id: actor.id,
                role,
            });
            const threshold = await this.requireConfiguredThreshold(tx);
            const required = calculated.totalLkr.gt(threshold);
            let approved = null;
            if (required) {
                try {
                    approved = await requireHighValueApproval(tx, orderId, calculated.totalLkr, tax.id);
                } catch (error) {
                    if (!(error instanceof ConflictException)) throw error;
                }
            }
            if (discountInput && (role !== 'CASHIER' || order.customer?.customer_type !== 'WALK_IN'))
                throw new ForbiddenException('Counter discounts apply to walk-in billing only');
            const { discount } = await collectionDiscount(
                tx,
                actor.id,
                calculated.totalLkr,
                now,
                discountInput,
            );
            const preview = calculateReadyPreview(order);
            const request =
                required && !approved
                    ? await tx.audit_event.findFirst({
                          where: {
                              entity_name: 'laundry_order',
                              entity_id: orderId,
                              action: 'REQUEST_HIGH_VALUE_ORDER_APPROVAL',
                              AND: [
                                  { details: { path: ['totalLkr'], equals: calculated.totalLkr.toFixed(2) } },
                                  { details: { path: ['taxRateId'], equals: tax.id } },
                              ],
                          },
                          orderBy: { occurred_at: 'desc' },
                          select: { occurred_at: true },
                      })
                    : null;
            return {
                orderId,
                lines: preview.lines,
                tier: preview.tier,
                subtotalLkr: preview.subtotalLkr,
                surchargeLkr: preview.tierSurchargeLkr,
                taxPercent: tax.percent.toFixed(2),
                taxLkr: calculated.taxLkr.toFixed(2),
                taxRateId: tax.id,
                totalLkr: calculated.totalLkr.toFixed(2),
                discountLkr: discount.toFixed(2),
                payableLkr: calculated.totalLkr.minus(discount).toFixed(2),
                thresholdLkr: threshold.toFixed(2),
                required,
                approved,
                requestedAt: request?.occurred_at ?? null,
                company: order.customer?.corporate_account ?? null,
            };
        });
    }

    async approveOrder(actor: StaffPrincipal, orderId: string, input: ApproveOrderInput) {
        return this.transaction(async (tx) => {
            await this.requireStaff(tx, actor.id, ['ADMIN']);

            const grant = await tx.staff_permission_grant.findFirst({
                where: {
                    staff_user_id: actor.id,
                    permission_code: 'APPROVE_HIGH_VALUE_ORDER',
                    revoked_at: null,
                },
                select: { id: true },
            });

            if (!grant) {
                throw new ForbiddenException('APPROVE_HIGH_VALUE_ORDER permission required');
            }

            const now = new Date();
            const { tax, calculated } = await this.loadBillableOrder(tx, orderId, now);
            const threshold = await this.requireConfiguredThreshold(tx);

            if (calculated.totalLkr.lte(threshold)) {
                throw new ConflictException('Order total does not exceed the approval threshold');
            }

            if (tax.id !== input.expectedTaxRateId || !calculated.totalLkr.eq(input.expectedTotalLkr)) {
                throw new ConflictException('Order total or tax rate changed; reload and retry');
            }

            // Re-use gate check only if already approved with identical values;
            // otherwise record a fresh approval audit event below.
            const existing = await requireHighValueApproval(tx, orderId, calculated.totalLkr, tax.id).catch(
                () => null,
            );

            if (existing) {
                return {
                    orderId,
                    totalLkr: calculated.totalLkr.toFixed(2),
                    taxRateId: tax.id,
                    approvedByStaffId: existing.approvedByStaffId,
                    approvedAt: existing.approvedAt,
                };
            }

            const event = await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'laundry_order',
                    entity_id: orderId,
                    action: 'APPROVE_HIGH_VALUE_ORDER',
                    details: {
                        totalLkr: calculated.totalLkr.toFixed(2),
                        taxRateId: tax.id,
                    },
                },
                select: { occurred_at: true },
            });

            return {
                orderId,
                totalLkr: calculated.totalLkr.toFixed(2),
                taxRateId: tax.id,
                approvedByStaffId: actor.id,
                approvedAt: event.occurred_at,
            };
        });
    }
}
