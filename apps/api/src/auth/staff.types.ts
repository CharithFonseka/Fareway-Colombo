import type { StaffRole } from './staff.schemas.js';

export interface StaffPrincipal {
    id: string;
    username: string;
    displayName: string;
    role: StaffRole;
}