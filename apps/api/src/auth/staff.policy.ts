import { Policy } from '@nestjs/authorization';
import { PrismaService } from '../database/prisma.service.js';
import type { PermissionCode } from './staff.schemas.js';
import type { StaffPrincipal } from './staff.types.js';

@Policy()
export class StaffPolicy {
    constructor(private readonly prisma: PrismaService) { }

    staff(user: StaffPrincipal | null): boolean {
        return user !== null;
    }

    admin(user: StaffPrincipal | null): boolean {
        return user?.role === 'ADMIN';
    }

    async permission(
        user: StaffPrincipal | null,
        code: PermissionCode,
    ): Promise<boolean> {
        if (!user) return false;

        const grant = await this.prisma.staff_permission_grant.findFirst({
            where: {
                staff_user_id: user.id,
                permission_code: code,
                revoked_at: null,
            },
            select: { id: true },
        });
        return grant !== null;
    }
}