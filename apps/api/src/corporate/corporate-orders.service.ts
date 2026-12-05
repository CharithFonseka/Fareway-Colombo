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
import type { SubmitCorporateOrderInput } from './corporate-orders.schemas.js';

export function requireOneCorporatePriceRule<T>(rules: T[]): T {
  if (rules.length !== 1) {
    throw new UnprocessableEntityException(
      'Exactly one current corporate price is required per line',
    );
  }
  return rules[0];
}

function hasWriteConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'P2002' || error.code === 'P2034')
  );
}

@Injectable()
export class CorporateOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async submit(actor: StaffPrincipal, input: SubmitCorporateOrderInput) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const staff = await tx.staff_user.findUnique({
            where: { id: actor.id },
            select: { role: true, is_active: true },
          });
          if (!staff?.is_active || staff.role !== 'CASHIER') {
            throw new ForbiddenException('Active cashier required');
          }

          const account = await tx.corporate_account.findFirst({
            where: {
              registered_email: {
                equals: input.registeredEmail,
                mode: 'insensitive',
              },
            },
            select: {
              id: true,
              is_active: true,
              customer: {
                select: {
                  id: true,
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
            throw new NotFoundException('Active corporate account not found');
          }

          const tier = await tx.service_tier.findUnique({
            where: { id: input.serviceTierId },
            select: {
              id: true,
              is_active: true,
              turnaround_hours: true,
              surcharge_percent: true,
            },
          });
          if (!tier?.is_active) {
            throw new UnprocessableEntityException('Active service tier required');
          }

          const itemIds = [...new Set(input.items.map((item) => item.itemTypeId))];
          const serviceIds = [
            ...new Set(input.items.map((item) => item.serviceTypeId)),
          ];
          const [items, services] = await Promise.all([
            tx.item_type.findMany({
              where: { id: { in: itemIds }, is_active: true },
              select: { id: true },
            }),
            tx.service_type.findMany({
              where: { id: { in: serviceIds }, is_active: true },
              select: { id: true },
            }),
          ]);
          if (
            items.length !== itemIds.length ||
            services.length !== serviceIds.length
          ) {
            throw new UnprocessableEntityException(
              'Active item and service types are required',
            );
          }

          const submittedAt = new Date();
          const pricedLines = [];
          for (const requested of input.items) {
            const rules = await tx.price_rule.findMany({
              where: {
                customer_type: 'CORPORATE',
                corporate_account_id: account.id,
                item_type_id: requested.itemTypeId,
                service_type_id: requested.serviceTypeId,
                effective_from: { lte: submittedAt },
                OR: [
                  { effective_until: null },
                  { effective_until: { gt: submittedAt } },
                ],
              },
              select: { id: true, unit_price_lkr: true },
              take: 2,
            });
            const rule = requireOneCorporatePriceRule(rules);
            pricedLines.push({
              item_type_id: requested.itemTypeId,
              service_type_id: requested.serviceTypeId,
              declared_qty: requested.quantity,
              price_rule_id: rule.id,
              unit_price_lkr: rule.unit_price_lkr,
            });
          }

          // Corporate access is staff-only until registered-email delivery is
          // implemented. The required random tracking token is never exposed.
          const trackingToken = randomBytes(32).toString('base64url');
          const order = await tx.laundry_order.create({
            data: {
              order_ref: `FW-${randomBytes(12).toString('hex').toUpperCase()}`,
              customer_id: account.customer.id,
              service_tier_id: tier.id,
              submitted_by_staff_id: actor.id,
              intake_staff_id: actor.id,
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
              submitted_at: true,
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
              changed_by_staff_id: actor.id,
            },
          });
          await tx.notification.create({
            data: {
              order_id: order.id,
              event_name: 'CORPORATE_ORDER_REQUESTED',
              channel: 'IN_APP',
              recipient: actor.id,
              status: 'PENDING',
            },
          });
          await tx.audit_event.create({
            data: {
              actor_staff_id: actor.id,
              entity_name: 'laundry_order',
              entity_id: order.id,
              action: 'SUBMIT_CORPORATE_ORDER',
              details: { corporateAccountId: account.id },
            },
          });

          return {
            orderId: order.id,
            orderRef: order.order_ref,
            corporateAccountId: account.id,
            status: 'REQUESTED' as const,
            submittedAt: order.submitted_at,
            turnaroundHours: tier.turnaround_hours,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (hasWriteConflict(error)) {
        throw new ConflictException('Corporate order changed; retry');
      }
      throw error;
    }
  }
}
