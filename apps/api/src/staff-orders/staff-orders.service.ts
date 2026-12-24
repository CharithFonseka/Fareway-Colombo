import { randomBytes } from 'node:crypto';
import {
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
import { normalizeWalkInMobile } from '../walk-in-orders/walk-in-orders.service.js';
import { createWalkInTracking } from '../notifications/tracking-link.js';
import { queueCustomerOrderNotification } from '../notifications/order-notification.js';
import type {
    StaffGuestOrderInput,
    UpdateCustomerInput,
    StaffWalkInOrderInput,
} from './staff-orders.schemas.js';

@Injectable()
export class StaffOrdersService {
    constructor(private readonly prisma: PrismaService) { }

    private async transaction<T>(
        work: (tx: Prisma.TransactionClient) => Promise<T>,
    ): Promise<T> {
        try {
            return await this.prisma.$transaction(work, {
                isolationLevel:
                    Prisma.TransactionIsolationLevel.Serializable,
            });
        } catch (error) {
            if (
                typeof error === 'object' &&
                error !== null &&
                'code' in error &&
                ['P2002', 'P2034'].includes(String(error.code))
            ) {
                throw new ConflictException(
                    'Order or customer changed; retry',
                );
            }

            throw error;
        }
    }

    private async requireRole(
        tx: Prisma.TransactionClient,
        actorId: string,
        role: 'ROOM_BOY' | 'CASHIER' | 'ADMIN',
    ) {
        const staff = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: {
                role: true,
                is_active: true,
            },
        });

        if (!staff?.is_active || staff.role !== role) {
            throw new ForbiddenException(`Active ${role} required`);
        }
    }

    private async createOrder(
        tx: Prisma.TransactionClient,
        actorId: string,
        customerId: string,
        customerType: 'GUEST' | 'WALK_IN',
        guestStayId: string | null,
        input: StaffGuestOrderInput | StaffWalkInOrderInput,
    ) {
        const submittedAt = new Date();

        const tier = await tx.service_tier.findUnique({
            where: { id: input.serviceTierId },
            select: {
                id: true,
                is_active: true,
                surcharge_percent: true,
                turnaround_hours: true,
            },
        });

        if (!tier?.is_active) {
            throw new UnprocessableEntityException(
                'Active service tier required',
            );
        }

        const pricedLines = [];

        for (const item of input.items) {
            const [itemType, serviceType] = await Promise.all([
                tx.item_type.findUnique({
                    where: { id: item.itemTypeId },
                    select: { is_active: true },
                }),
                tx.service_type.findUnique({
                    where: { id: item.serviceTypeId },
                    select: { is_active: true },
                }),
            ]);

            if (!itemType?.is_active || !serviceType?.is_active) {
                throw new UnprocessableEntityException(
                    'Active item and service required',
                );
            }

            const prices = await tx.price_rule.findMany({
                where: {
                    customer_type: customerType,
                    corporate_account_id: null,
                    item_type_id: item.itemTypeId,
                    service_type_id: item.serviceTypeId,
                    effective_from: { lte: submittedAt },
                    OR: [
                        { effective_until: null },
                        { effective_until: { gt: submittedAt } },
                    ],
                },
                select: {
                    id: true,
                    unit_price_lkr: true,
                },
                take: 2,
            });

            if (prices.length !== 1) {
                throw new UnprocessableEntityException(
                    'Exactly one active price per item is required',
                );
            }

            pricedLines.push({
                item_type_id: item.itemTypeId,
                service_type_id: item.serviceTypeId,
                declared_qty: item.quantity,
                price_rule_id: prices[0].id,
                unit_price_lkr: prices[0].unit_price_lkr,
            });
        }

        const orderRef = `FW-${randomBytes(12).toString('hex').toUpperCase()}`;
        const tracking = customerType === 'WALK_IN' ? createWalkInTracking(orderRef) : { token: randomBytes(32).toString('base64url'), deliveryEnabled: false };
        const trackingToken = tracking.token;

        const order = await tx.laundry_order.create({
            data: {
                order_ref: orderRef,
                customer_id: customerId,
                guest_stay_id: guestStayId,
                service_tier_id: tier.id,
                ...(input.handlingNote ? { handling_note: input.handlingNote } : {}),
                submitted_by_staff_id: actorId,
                intake_staff_id: actorId,
                source: 'STAFF',
                is_internal: false,
                status: 'REQUESTED',
                tracking_token_hash: hashQrToken(trackingToken),
                tier_surcharge_percent: tier.surcharge_percent,
                submitted_at: submittedAt,
            },
            select: {
                id: true,
                order_ref: true,
            },
        });

        await tx.order_item.createMany({
            data: pricedLines.map((line) => ({
                ...line,
                order_id: order.id,
            })),
        });

        await tx.order_status_event.create({
            data: {
                order_id: order.id,
                from_status: null,
                to_status: 'REQUESTED',
                actor_type: 'STAFF',
                changed_by_staff_id: actorId,
            },
        });
        if (tracking.deliveryEnabled) await queueCustomerOrderNotification(tx, order.id, 'TRACKING_LINK');

        await tx.notification.create({
            data: {
                order_id: order.id,
                event_name: 'STAFF_ASSISTED_ORDER_REQUESTED',
                channel: 'IN_APP',
                recipient: actorId,
                status: 'PENDING',
            },
        });

        await tx.audit_event.create({
            data: {
                actor_staff_id: actorId,
                entity_name: 'laundry_order',
                entity_id: order.id,
                action: 'SUBMIT_STAFF_ASSISTED_ORDER',
                details: { customerType, guestStayId },
            },
        });

        return {
            orderId: order.id,
            orderRef: order.order_ref,
            status: 'REQUESTED',
            submittedAt,
            turnaroundHours: tier.turnaround_hours,
            ...(customerType === 'WALK_IN'
                ? { trackingToken }
                : {}),
        };
    }

    async submitGuest(
        actor: StaffPrincipal,
        input: StaffGuestOrderInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requireRole(tx, actor.id, 'ROOM_BOY');

            const stay = await tx.guest_stay.findUnique({
                where: { id: input.guestStayId },
                select: {
                    id: true,
                    customer_id: true,
                    checked_in_at: true,
                    checked_out_at: true,
                    room: {
                        select: {
                            assigned_room_boy_id: true,
                            is_active: true,
                        },
                    },
                    customer: {
                        select: {
                            is_active: true,
                            customer_type: true,
                        },
                    },
                },
            });

            if (
                !stay ||
                stay.checked_out_at ||
                stay.checked_in_at > new Date() ||
                !stay.room.is_active ||
                !stay.customer.is_active ||
                stay.customer.customer_type !== 'GUEST' ||
                stay.room.assigned_room_boy_id !== actor.id
            ) {
                throw new NotFoundException(
                    'Assigned active guest stay not found',
                );
            }

            const unresolved =
                await tx.laundry_order.findFirst({
                    where: {
                        guest_stay_id: stay.id,
                        status: {
                            in: [
                                'REQUESTED',
                                'RECEIVED',
                                'PROCESSING',
                                'READY',
                            ],
                        },
                        duplicate_override_by_staff_id: null,
                    },
                    select: { id: true },
                });

            if (unresolved) {
                throw new ConflictException(
                    'Guest already has an unresolved order',
                );
            }

            return this.createOrder(
                tx,
                actor.id,
                stay.customer_id,
                'GUEST',
                stay.id,
                input,
            );
        });
    }

    async submitWalkIn(
        actor: StaffPrincipal,
        input: StaffWalkInOrderInput,
    ) {
        return this.transaction(async (tx) => {
            await this.requireRole(tx, actor.id, 'CASHIER');

            const mobile = normalizeWalkInMobile(input.mobile);

            const existing = await tx.customer.findFirst({
                where: {
                    customer_type: 'WALK_IN',
                    mobile,
                },
                select: {
                    id: true,
                    is_active: true,
                },
            });

            if (existing && !existing.is_active) {
                throw new ConflictException(
                    'Walk-in customer is inactive',
                );
            }

            const customer = existing ??
                await tx.customer.create({
                    data: {
                        customer_type: 'WALK_IN',
                        name: input.name,
                        mobile,
                    },
                    select: { id: true },
                });

            return this.createOrder(
                tx,
                actor.id,
                customer.id,
                'WALK_IN',
                null,
                input,
            );
        });
    }

    async listCustomers(actor: StaffPrincipal) {
        await this.requireRole(this.prisma, actor.id, 'ADMIN');
        return this.prisma.customer.findMany({ select: { id: true, name: true, customer_type: true, mobile: true, email: true, notification_channel: true, is_active: true, guest_stay: { orderBy: { checked_in_at: 'desc' }, take: 1, select: { id: true, checked_out_at: true, room: { select: { room_no: true } } } }, laundry_order: { orderBy: { submitted_at: 'desc' }, take: 1, select: { id: true, order_ref: true } } }, orderBy: { name: 'asc' } });
    }

    async updateCustomer(actor: StaffPrincipal, id: string, input: UpdateCustomerInput) {
        return this.transaction(async tx => {
            await this.requireRole(tx, actor.id, 'ADMIN');
            const customer = await tx.customer.findUnique({ where: { id } });
            if (!customer || customer.customer_type === 'CORPORATE') throw new NotFoundException('Guest or walk-in customer not found');
            const mobile = customer.customer_type === 'WALK_IN'
                ? normalizeWalkInMobile(input.mobile ?? '') : input.mobile;
            if ((input.channel === 'EMAIL' && !input.email) || (input.channel === 'WHATSAPP' && !/^\+[1-9]\d{7,14}$/.test(mobile ?? '')))
                throw new ConflictException('Contact required for the selected channel');
            await tx.customer.update({ where: { id }, data: { name: input.name, mobile, email: input.email, notification_channel: input.channel } });
            await tx.audit_event.create({ data: { actor_staff_id: actor.id, entity_name: 'customer', entity_id: id, action: 'UPDATE_CUSTOMER', details: { fields: ['name', 'mobile', 'email', 'notification_channel'] } } });
            return { id };
        });
    }

    async setNotificationPreference(actor: StaffPrincipal, id: string, channel: 'EMAIL' | 'WHATSAPP' | null) {
        return this.transaction(async (tx) => {
            await this.requireRole(tx, actor.id, 'ADMIN');
            const customer = await tx.customer.findUnique({ where: { id }, include: { corporate_account: true } });
            if (!customer) throw new NotFoundException('Customer not found');
            const email = customer.customer_type === 'CORPORATE' ? customer.corporate_account?.registered_email : customer.email;
            if ((channel === 'EMAIL' && !email) || (channel === 'WHATSAPP' && !/^\+[1-9]\d{7,14}$/.test(customer.mobile ?? ''))) throw new ConflictException('Contact required for the selected channel');
            await tx.customer.update({ where: { id }, data: { notification_channel: channel } });
            await tx.audit_event.create({ data: { actor_staff_id: actor.id, entity_name: 'customer', entity_id: id, action: 'UPDATE_NOTIFICATION_PREFERENCE', details: { channel } } });
            return { customerId: id, channel };
        });
    }
}
