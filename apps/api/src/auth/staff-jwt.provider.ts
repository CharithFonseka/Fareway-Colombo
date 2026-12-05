import { Injectable } from '@nestjs/common';
import {
    AuthenticationRegistry,
    JwtBearerProvider,
    type JwtClaims,
} from '@nestjs/authentication';
import { StaffRepository } from './staff.repository.js';
import type { StaffPrincipal } from './staff.types.js';

@Injectable()
export class StaffJwtProvider extends JwtBearerProvider<StaffPrincipal> {
    constructor(
        private readonly staff: StaffRepository,
        registry: AuthenticationRegistry,
    ) {
        super({ realm: 'fareway-staff' });
        registry.registerProvider(this);
    }

    validate({ sub }: JwtClaims) {
        return sub ? this.staff.findById(sub) : null;
    }
}