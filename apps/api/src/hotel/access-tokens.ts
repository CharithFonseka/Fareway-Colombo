import { createHash, randomBytes } from 'node:crypto';

export function newRoomQrToken(): string {
    return randomBytes(32).toString('base64url');
}

export function hashQrToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function newStayAccessCode(): string {
    return randomBytes(18).toString('base64url');
}