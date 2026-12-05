import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { StaffRepository } from './staff.repository.js';
import type { StaffPrincipal } from './staff.types.js';

@Injectable()
export class CredentialsService {
    constructor(
        private readonly staff: StaffRepository,
        private readonly passwords: PasswordHasher,
    ) { }

    async verify(
        username: string,
        password: string,
    ): Promise<StaffPrincipal | null> {
        const row = await this.staff.findCredentials(username);

        // Passing undefined performs the package's dummy hash check for unknown
        // or inactive accounts.
        const storedHash = row?.is_active ? row.password_hash : undefined;
        const valid = await this.passwords.verify(password, storedHash);
        if (!valid || !row?.is_active) return null;

        if (this.passwords.needsRehash(row.password_hash)) {
            await this.staff.updatePasswordHash(
                row.id,
                await this.passwords.hash(password),
            );
        }

        return this.staff.toPrincipal(row);
    }
}