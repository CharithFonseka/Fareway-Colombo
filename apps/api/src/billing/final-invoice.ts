import { Prisma } from '../generated/prisma/client.js';
import { calculateReadyPreview, type ReadyPriceOrder } from './ready-preview.js';

type GrossLine = {
    orderItemId: string | null;
    lineType: 'ITEM' | 'TIER_SURCHARGE';
    description: string;
    quantity: number;
    unitPriceLkr: Prisma.Decimal;
    sourceAmountLkr: Prisma.Decimal;
};

export function calculateFinalInvoice(
    order: ReadyPriceOrder,
    taxPercent: Prisma.Decimal,
) {
    const preview = calculateReadyPreview(order);
    const grossLines: GrossLine[] = preview.lines
        .filter((line) => line.verifiedQuantity > 0)
        .map((line) => ({
            orderItemId: line.orderItemId,
            lineType: 'ITEM',
            description: `${line.itemName} - ${line.serviceName}`,
            quantity: line.verifiedQuantity,
            unitPriceLkr: new Prisma.Decimal(line.unitPriceLkr),
            sourceAmountLkr: new Prisma.Decimal(line.amountLkr),
        }));
    const surcharge = new Prisma.Decimal(preview.tierSurchargeLkr);
    if (!surcharge.isZero()) {
        grossLines.push({
            orderItemId: null,
            lineType: 'TIER_SURCHARGE',
            description: `${preview.tier.name} tier surcharge`,
            quantity: 1,
            unitPriceLkr: surcharge,
            sourceAmountLkr: surcharge,
        });
    }

    const lines = grossLines.map((line) => ({
        ...line,
        amountLkr: line.sourceAmountLkr,
    }));
    const subtotalLkr = lines.reduce(
        (sum, line) => sum.plus(line.amountLkr),
        new Prisma.Decimal(0),
    );
    const taxLkr = subtotalLkr.times(taxPercent).div(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
        lines,
        subtotalLkr,
        taxLkr,
        totalLkr: subtotalLkr.plus(taxLkr),
    };
}
