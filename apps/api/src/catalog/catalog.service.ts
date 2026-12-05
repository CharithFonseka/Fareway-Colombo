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
  ItemInput,
  PriceRuleInput,
  ServiceInput,
  TaxRateInput,
  TierInput,
} from './catalog.schemas.js';

function hasPrismaCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === code;
}

function rethrowWriteError(error: unknown, duplicateMessage: string): never {
  if (hasPrismaCode(error, 'P2002')) throw new ConflictException(duplicateMessage);
  if (hasPrismaCode(error, 'P2034')) {
    throw new ConflictException('Concurrent catalog change; retry');
  }
  throw error;
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  private async requireAdmin(db: Prisma.TransactionClient, actorId: string): Promise<void> {
    const actor = await db.staff_user.findUnique({
      where: { id: actorId },
      select: { role: true, is_active: true },
    });
    if (!actor?.is_active || actor.role !== 'ADMIN') throw new ForbiddenException();
  }

  private async requirePricePermission(
    db: Prisma.TransactionClient,
    actorId: string,
  ): Promise<void> {
    const grant = await db.staff_permission_grant.findFirst({
      where: {
        staff_user_id: actorId,
        permission_code: 'EDIT_PRICES',
        revoked_at: null,
      },
      select: { id: true },
    });
    if (!grant) throw new ForbiddenException('EDIT_PRICES permission is required');
  }

  private async audit(
    db: Prisma.TransactionClient,
    actorId: string,
    entityName: string,
    entityId: string,
    action: string,
  ): Promise<void> {
    await db.audit_event.create({
      data: {
        actor_staff_id: actorId,
        entity_name: entityName,
        entity_id: entityId,
        action,
        details: {},
      },
    });
  }

  listItems() {
    return this.prisma.item_type.findMany({
      where: { is_active: true },
      select: { id: true, name: true, handling_note: true },
      orderBy: { name: 'asc' },
    });
  }

  listServices() {
    return this.prisma.service_type.findMany({
      where: { is_active: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  listTiers() {
    return this.prisma.service_tier.findMany({
      where: { is_active: true },
      select: {
        id: true,
        name: true,
        turnaround_hours: true,
        surcharge_percent: true,
      },
      orderBy: { turnaround_hours: 'asc' },
    });
  }

  async addItem(actor: StaffPrincipal, input: ItemInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireAdmin(tx, actor.id);
        const item = await tx.item_type.create({
          data: { name: input.name, handling_note: input.handlingNote },
        });
        await this.audit(tx, actor.id, 'item_type', item.id, 'CREATE_ITEM_TYPE');
        return item;
      });
    } catch (error) {
      rethrowWriteError(error, 'Item type name already exists');
    }
  }

  async addService(actor: StaffPrincipal, input: ServiceInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireAdmin(tx, actor.id);
        const service = await tx.service_type.create({ data: { name: input.name } });
        await this.audit(tx, actor.id, 'service_type', service.id, 'CREATE_SERVICE_TYPE');
        return service;
      });
    } catch (error) {
      rethrowWriteError(error, 'Service type name already exists');
    }
  }

  async addTier(actor: StaffPrincipal, input: TierInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireAdmin(tx, actor.id);
        const tier = await tx.service_tier.create({
          data: {
            name: input.name,
            turnaround_hours: input.turnaroundHours,
            surcharge_percent: new Prisma.Decimal(input.surchargePercent),
          },
        });
        await this.audit(tx, actor.id, 'service_tier', tier.id, 'CREATE_SERVICE_TIER');
        return tier;
      });
    } catch (error) {
      rethrowWriteError(error, 'Service tier name already exists');
    }
  }

  async listPriceRules(actor: StaffPrincipal) {
    await this.requireAdmin(this.prisma, actor.id);
    return this.prisma.price_rule.findMany({
      orderBy: { effective_from: 'desc' },
    });
  }

  async addPriceRule(actor: StaffPrincipal, input: PriceRuleInput) {
    const from = new Date(input.effectiveFrom);
    const until = input.effectiveUntil ? new Date(input.effectiveUntil) : null;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.requireAdmin(tx, actor.id);
          await this.requirePricePermission(tx, actor.id);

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
            throw new NotFoundException('Active item and service types are required');
          }

          const overlap = await tx.price_rule.findFirst({
            where: {
              customer_type: input.customerType,
              corporate_account_id: null,
              item_type_id: input.itemTypeId,
              service_type_id: input.serviceTypeId,
              ...(until ? { effective_from: { lt: until } } : {}),
              OR: [{ effective_until: null }, { effective_until: { gt: from } }],
            },
            select: { id: true },
          });
          if (overlap) throw new ConflictException('Price rule period overlaps an existing rule');

          const rule = await tx.price_rule.create({
            data: {
              customer_type: input.customerType,
              item_type_id: input.itemTypeId,
              service_type_id: input.serviceTypeId,
              unit_price_lkr: new Prisma.Decimal(input.unitPriceLkr),
              effective_from: from,
              effective_until: until,
            },
          });
          await this.audit(tx, actor.id, 'price_rule', rule.id, 'CREATE_PRICE_RULE');
          return rule;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      rethrowWriteError(error, 'Price rule already exists');
    }
  }

  async listTaxRates(actor: StaffPrincipal) {
    await this.requireAdmin(this.prisma, actor.id);
    return this.prisma.tax_rate.findMany({
      orderBy: { effective_from: 'desc' },
    });
  }

  async addTaxRate(actor: StaffPrincipal, input: TaxRateInput) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.requireAdmin(tx, actor.id);
        await this.requirePricePermission(tx, actor.id);
        const rate = await tx.tax_rate.create({
          data: {
            percent: new Prisma.Decimal(input.percent),
            effective_from: new Date(input.effectiveFrom),
            set_by_staff_id: actor.id,
          },
        });
        await this.audit(tx, actor.id, 'tax_rate', rate.id, 'CREATE_TAX_RATE');
        return rate;
      });
    } catch (error) {
      rethrowWriteError(error, 'Tax rate effective date already exists');
    }
  }
}
