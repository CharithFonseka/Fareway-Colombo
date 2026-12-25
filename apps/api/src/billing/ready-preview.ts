import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';

export type ReadyPriceItem = {
    id: string;
    item_type_id: string;
    service_type_id: string;
    item_type: { name: string };
    service_type: { name: string };
    verified_qty: number | null;
    unit_price_lkr: Prisma.Decimal;
};

export type ReadyPriceOrder = {
    tier_surcharge_percent: Prisma.Decimal;
    service_tier: { name: string; turnaround_hours: number };
    order_item: ReadyPriceItem[];
};

export function calculateReadyPreview(order: ReadyPriceOrder) {
    if (
        order.order_item.length === 0 ||
        order.order_item.some((item) => item.verified_qty === null) ||
        !order.order_item.some((item) => (item.verified_qty ?? 0) > 0)
    ) {
        throw new ConflictException('Order has no complete physical verification');
    }

    let subtotal = new Prisma.Decimal(0);
    const lines = order.order_item.map((item) => {
        const quantity = item.verified_qty!;
        const amount = item.unit_price_lkr.times(quantity);
        subtotal = subtotal.plus(amount);
        return {
            orderItemId: item.id,
            itemTypeId: item.item_type_id,
            itemName: item.item_type.name,
            serviceTypeId: item.service_type_id,
            serviceName: item.service_type.name,
            verifiedQuantity: quantity,
            unitPriceLkr: item.unit_price_lkr.toFixed(2),
            amountLkr: amount.toFixed(2),
        };
    });

    // Provisional tier formula; the hotel must approve it before final billing.
    const surcharge = subtotal
        .times(order.tier_surcharge_percent)
        .div(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
        finalInvoice: false,
        taxCalculated: false,
        tier: {
            name: order.service_tier.name,
            turnaroundHours: order.service_tier.turnaround_hours,
            surchargePercent: order.tier_surcharge_percent.toFixed(2),
        },
        lines,
        subtotalLkr: subtotal.toFixed(2),
        tierSurchargeLkr: surcharge.toFixed(2),
        totalBeforeTaxAdjustmentLkr: subtotal.plus(surcharge).toFixed(2),
    };
}

export async function readReadyEstimate(db: Prisma.TransactionClient, order: ReadyPriceOrder) {
    const preview = calculateReadyPreview(order);
    const tax = await db.tax_rate.findFirst({ where: { effective_from: { lte: new Date() } }, orderBy: { effective_from: 'desc' }, select: { id: true, percent: true } });
    if (!tax) return { ...preview, estimatedTaxLkr: null, estimatedTotalLkr: null };
    const subtotal = new Prisma.Decimal(preview.totalBeforeTaxAdjustmentLkr);
    const amount = subtotal.times(tax.percent).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return { ...preview, taxCalculated: true, taxRateId: tax.id, taxPercent: tax.percent.toFixed(2), estimatedTaxLkr: amount.toFixed(2), estimatedTotalLkr: subtotal.plus(amount).toFixed(2) };
}

export async function readCustomerOrderEstimate(db:Prisma.TransactionClient,order:Omit<ReadyPriceOrder,'order_item'>&{status:string;order_item:(ReadyPriceItem&{declared_qty:number})[]}) {
    if(!['REQUESTED','RECEIVED','PROCESSING','READY'].includes(order.status))return undefined;
    const items=order.order_item.map(item=>({...item,verified_qty:item.verified_qty??item.declared_qty}));
    if(!items.some(item=>item.verified_qty>0))return undefined;
    return {...await readReadyEstimate(db,{...order,order_item:items}),quantityBasis:order.status==='REQUESTED'?'DECLARED':'VERIFIED'};
}
