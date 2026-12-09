import { randomBytes } from 'node:crypto';

export function newInvoiceNo(): string {
    return `FWI-${randomBytes(12).toString('hex').toUpperCase()}`;
}
