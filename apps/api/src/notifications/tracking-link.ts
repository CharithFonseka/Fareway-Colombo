import { createHmac, randomBytes } from 'node:crypto';
import { hashQrToken } from '../hotel/access-tokens.js';

function configuredToken(orderRef: string): string | null {
    const secret = process.env.WALK_IN_TRACKING_SECRET;
    const viewUrl = process.env.WALK_IN_TRACKING_VIEW_URL;
    if (!secret || secret.length < 32 || !viewUrl) return null;
    try {
        if (new URL(viewUrl).protocol !== 'https:') return null;
    } catch {
        return null;
    }
    return createHmac('sha256', secret).update(orderRef).digest('base64url');
}

export function createWalkInTracking(orderRef: string) {
    const configured = configuredToken(orderRef);
    return {
        token: configured ?? randomBytes(32).toString('base64url'),
        deliveryEnabled: configured !== null,
    };
}

export function trackingLink(orderRef: string, hash: string): string | null {
    const token = configuredToken(orderRef);
    if (!token || hashQrToken(token) !== hash) return null;
    const url = new URL(process.env.WALK_IN_TRACKING_VIEW_URL!);
    url.hash = `token=${token}`;
    return url.toString();
}
