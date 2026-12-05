import type { StaffPrincipal } from './staff.types.js';

declare module '@nestjs/authentication' {
    interface AuthenticationTypes {
        user: StaffPrincipal;
        refreshTokens: false;
    }
}