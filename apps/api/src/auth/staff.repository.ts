import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { staffRoleSchema } from './staff.schemas.js';
import type { StaffPrincipal } from './staff.types.js';

const principalSelect = {
    id: true,
    username: true,
    display_name: true,
    role: true,
    is_active: true,
} as const;

@Injectable()
export class StaffRepository {
    constructor(private readonly prisma: PrismaService) { }

    async findById(id: string): Promise<StaffPrincipal | null> {
        const row = await this.prisma.staff_user.findUnique({
            where: { id },
            select: principalSelect,
        });
        if (!row?.is_active) return null;
        return this.toPrincipal(row);
    }

    async findCredentials(username: string) {
        return this.prisma.staff_user.findUnique({
            where: { username },
            select: { ...principalSelect, password_hash: true },
        });
    }

    async updatePasswordHash(id: string, passwordHash: string): Promise<void> {
        await this.prisma.staff_user.update({
            where: { id },
            data: { password_hash: passwordHash },
        });
    }

    toPrincipal(row: {
        id: string;
        username: string;
        display_name: string;
        role: string;
    }): StaffPrincipal {
        return {
            id: row.id,
            username: row.username,
            displayName: row.display_name,
            role: staffRoleSchema.parse(row.role),
        };
    }
}