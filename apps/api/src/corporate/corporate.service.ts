import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type {
  CorporatePriceRuleInput,
  CreateCorporateAccountInput,
  UpdateCorporateAccountInput,
} from './corporate.schemas.js';

function rethrowWriteError(error: unknown): never {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'P2002' || error.code === 'P2034')
  ) {
    throw new ConflictException(
      'Corporate account or price rule changed; retry',
    );
  }
  throw error;
}

@Injectable()
export class CorporateService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireAdmin(
    tx: Prisma.TransactionClient,
    actorId: string,
    needsPricePermission = false,
  ): Promise<void> {
    const staff = await tx.staff_user.findUnique({
      where: { id: actorId },
      select: { role: true, is_active: true },
    });
    if (!staff?.is_active || staff.role !== 'ADMIN') {
      throw new ForbiddenException('Active Admin required');
    }

    if (needsPricePermission) {
      const grant = await tx.staff_permission_grant.findFirst({
        where: {
          staff_user_id: actorId,
          permission_code: 'EDIT_PRICES',
          revoked_at: null,
        },
        select: { id: true },
      });
      if (!grant) {
        throw new ForbiddenException('EDIT_PRICES permission required');
      }
    }
  }

  async accounts(actor: StaffPrincipal) {
    await this.requireAdmin(this.prisma, actor.id);

    const accounts = await this.prisma.corporate_account.findMany({
      select: {
        id: true,
        customer_id: true,
        registered_email: true,
        billing_cycle: true,
        credit_days: true,
        is_active: true,
        customer: {
          select: {
            name: true,
            is_active: true,
            mobile: true,
            notification_channel: true,
            laundry_order: { orderBy: { submitted_at: 'desc' }, take: 5, select: { id: true, order_ref: true, status: true } },
            invoice: { where: { status: { not: 'CANCELLED' } }, orderBy: { issued_at: 'desc' }, select: { invoice_no: true, status: true, total_lkr: true, invoice_adjustment: { select: { signed_amount_lkr: true } }, payment: { where: { status: 'SETTLED' }, select: { amount_lkr: true } } } },
          },
        },
      },
      orderBy: { registered_email: 'asc' },
    });
    return accounts.map(account => {
      const { invoice, ...customer } = account.customer;
      const outstanding = invoice.reduce((sum, row) => {
        const payable = row.invoice_adjustment.reduce((total, adjustment) => total.plus(adjustment.signed_amount_lkr), row.total_lkr);
        const paid = row.payment.reduce((total, payment) => total.plus(payment.amount_lkr), new Prisma.Decimal(0));
        return sum.plus(payable.minus(paid));
      }, new Prisma.Decimal(0));
      return { ...account, customer, outstandingLkr: outstanding.toFixed(2), recentInvoices: invoice.slice(0, 5).map(row => ({ invoice_no: row.invoice_no, status: row.status, total_lkr: row.total_lkr })) };
    });
  }

  async createAccount(
    actor: StaffPrincipal,
    input: CreateCorporateAccountInput,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.requireAdmin(tx, actor.id);

          if (input.notificationChannel === 'WHATSAPP' && !input.mobile) throw new ConflictException('WhatsApp requires a valid mobile number');
          const customer = await tx.customer.create({
            data: {
              customer_type: 'CORPORATE',
              name: input.name,
              email: input.registeredEmail,
              mobile: input.mobile,
              notification_channel: input.notificationChannel,
            },
            select: { id: true },
          });

          const account = await tx.corporate_account.create({
            data: {
              customer_id: customer.id,
              registered_email: input.registeredEmail,
              billing_cycle: input.billingCycle,
              credit_days: input.creditDays,
            },
            select: {
              id: true,
              customer_id: true,
              registered_email: true,
              billing_cycle: true,
              credit_days: true,
              is_active: true,
            },
          });

          await tx.audit_event.create({
            data: {
              actor_staff_id: actor.id,
              entity_name: 'corporate_account',
              entity_id: account.id,
              action: 'CREATE_CORPORATE_ACCOUNT',
              details: {
                customerId: customer.id,
                billingCycle: input.billingCycle,
                creditDays: input.creditDays,
              },
            },
          });

          return account;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async priceRules(actor: StaffPrincipal, accountId: string) {
    await this.requireAdmin(this.prisma, actor.id);

    const account = await this.prisma.corporate_account.findUnique({
      where: { id: accountId },
      select: { id: true },
    });
    if (!account) {
      throw new NotFoundException('Corporate account not found');
    }

    return this.prisma.price_rule.findMany({
      where: {
        customer_type: 'CORPORATE',
        corporate_account_id: accountId,
      },
      orderBy: { effective_from: 'desc' },
    });
  }

  async updateAccount(
    actor: StaffPrincipal,
    accountId: string,
    input: UpdateCorporateAccountInput,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.requireAdmin(tx, actor.id);
          const account = await tx.corporate_account.findUnique({
            where: { id: accountId },
            include: { customer: true },
          });
          if (!account)
            throw new NotFoundException('Corporate account not found');
          if (
            input.isActive === false ||
            (input.billingCycle && input.billingCycle !== account.billing_cycle)
          ) {
            const outstanding = await tx.laundry_order.findFirst({
              where: {
                customer_id: account.customer_id,
                status: { not: 'CANCELLED' },
                invoice_line: { none: {} },
              },
              select: { id: true },
            });
            if (outstanding)
              throw new ConflictException(
                'Complete billing for existing orders before changing account status or cycle',
              );
          }
          const channel =
            input.notificationChannel === undefined
              ? account.customer.notification_channel
              : input.notificationChannel;
          const mobile =
            input.mobile === undefined ? account.customer.mobile : input.mobile;
          if (
            channel === 'WHATSAPP' &&
            !/^\+[1-9]\d{7,14}$/.test(mobile ?? '')
          ) {
            throw new ConflictException(
              'WhatsApp requires a valid mobile number',
            );
          }
          if (
            input.registeredEmail &&
            input.registeredEmail !== account.registered_email
          ) {
            await tx.invoice.updateMany({
              where: {
                customer_id: account.customer_id,
                invoice_type: 'CORPORATE',
              },
              data: { access_token_hash: null, access_expires_at: null },
            });
          }
          await tx.customer.update({
            where: { id: account.customer_id },
            data: {
              name: input.name,
              email: input.registeredEmail,
              mobile: input.mobile,
              notification_channel: input.notificationChannel,
              is_active: input.isActive,
            },
          });
          const updated = await tx.corporate_account.update({
            where: { id: accountId },
            data: {
              registered_email: input.registeredEmail,
              billing_cycle: input.billingCycle,
              credit_days: input.creditDays,
              is_active: input.isActive,
            },
            include: {
              customer: {
                select: {
                  name: true,
                  notification_channel: true,
                  mobile: true,
                },
              },
            },
          });
          await tx.audit_event.create({
            data: {
              actor_staff_id: actor.id,
              entity_name: 'corporate_account',
              entity_id: accountId,
              action: 'UPDATE_CORPORATE_ACCOUNT',
              details: { changedFields: Object.keys(input) },
            },
          });
          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      rethrowWriteError(error);
    }
  }

  async addPriceRule(
    actor: StaffPrincipal,
    accountId: string,
    input: CorporatePriceRuleInput,
  ) {
    const from = new Date(input.effectiveFrom);
    const until = input.effectiveUntil ? new Date(input.effectiveUntil) : null;

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.requireAdmin(tx, actor.id, true);

          const account = await tx.corporate_account.findUnique({
            where: { id: accountId },
            select: {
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
            throw new NotFoundException('Active corporate account required');
          }

          const [item, service] = await Promise.all([
            tx.item_type.findUnique({
              where: { id: input.itemTypeId },
              select: { is_active: true },
            }),
            tx.service_type.findUnique({
              where: { id: input.serviceTypeId },
              select: { is_active: true },
            }),
          ]);
          if (!item?.is_active || !service?.is_active) {
            throw new NotFoundException(
              'Active item and service types required',
            );
          }

          const overlap = await tx.price_rule.findFirst({
            where: {
              customer_type: 'CORPORATE',
              corporate_account_id: accountId,
              item_type_id: input.itemTypeId,
              service_type_id: input.serviceTypeId,
              ...(until ? { effective_from: { lt: until } } : {}),
              OR: [
                { effective_until: null },
                { effective_until: { gt: from } },
              ],
            },
            select: { id: true },
          });
          if (overlap) {
            throw new ConflictException('Corporate price rule period overlaps');
          }

          const rule = await tx.price_rule.create({
            data: {
              customer_type: 'CORPORATE',
              corporate_account_id: accountId,
              item_type_id: input.itemTypeId,
              service_type_id: input.serviceTypeId,
              unit_price_lkr: new Prisma.Decimal(input.unitPriceLkr),
              effective_from: from,
              effective_until: until,
            },
            select: {
              id: true,
              corporate_account_id: true,
              item_type_id: true,
              service_type_id: true,
              unit_price_lkr: true,
              effective_from: true,
              effective_until: true,
            },
          });

          await tx.audit_event.create({
            data: {
              actor_staff_id: actor.id,
              entity_name: 'price_rule',
              entity_id: rule.id,
              action: 'CREATE_CORPORATE_PRICE_RULE',
              details: { corporateAccountId: accountId },
            },
          });

          return rule;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      rethrowWriteError(error);
    }
  }
}
