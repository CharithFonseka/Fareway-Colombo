import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
    CreateStaffInput,
    UpdateStaffInput,
    PermissionCode,
    ReplacePermissionsInput,
} from './staff.schemas.js';
import type { StaffPrincipal } from './staff.types.js';

const publicStaff = {
    id: true,
    username: true,
    display_name: true,
    role: true,
    is_active: true,
    created_at: true,
} as const;

function hasPrismaCode(error: unknown, code: string): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === code
    );
}

@Injectable()
export class StaffAdminService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly passwords: PasswordHasher,
    ) {}

    private async requireAdmin(
        db: Prisma.TransactionClient,
        actorId: string,
    ): Promise<void> {
        const actor = await db.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });
        if (!actor?.is_active || actor.role !== 'ADMIN') {
            throw new ForbiddenException();
        }
    }

    async list(actor: StaffPrincipal) {
        await this.requireAdmin(this.prisma, actor.id);
        const [staff, grants] = await Promise.all([
            this.prisma.staff_user.findMany({
                select: publicStaff,
                orderBy: { created_at: 'asc' },
            }),
            this.prisma.staff_permission_grant.findMany({
                where: { revoked_at: null },
                select: { staff_user_id: true, permission_code: true },
            }),
        ]);
        const byStaff = new Map<string, string[]>();
        for (const grant of grants) {
            const codes = byStaff.get(grant.staff_user_id) ?? [];
            codes.push(grant.permission_code);
            byStaff.set(grant.staff_user_id, codes);
        }
        return staff.map(person => ({ ...person, permissions: byStaff.get(person.id) ?? [] }));
    }

    async me(actor: StaffPrincipal) {
        const grants = await this.prisma.staff_permission_grant.findMany({
            where: { staff_user_id: actor.id, revoked_at: null },
            select: { permission_code: true },
        });
        return {
            ...actor,
            permissions: grants.map((grant) => grant.permission_code),
        };
    }

    async create(actor: StaffPrincipal, input: CreateStaffInput) {
        const passwordHash = await this.passwords.hash(input.password);

        try {
            return await this.prisma.$transaction(async (tx) => {
                await this.requireAdmin(tx, actor.id);
                const created = await tx.staff_user.create({
                    data: {
                        username: input.username,
                        display_name: input.displayName,
                        password_hash: passwordHash,
                        role: input.role,
                    },
                    select: publicStaff,
                });
                await tx.audit_event.create({
                    data: {
                        actor_staff_id: actor.id,
                        entity_name: 'staff_user',
                        entity_id: created.id,
                        action: 'CREATE_STAFF',
                        details: {
                            username: created.username,
                            role: created.role,
                        },
                    },
                });
                return created;
            });
        } catch (error) {
            if (hasPrismaCode(error, 'P2002')) {
                throw new ConflictException('Username already exists');
            }
            throw error;
        }
    }

    private async activeTarget(tx: Prisma.TransactionClient, staffId: string) {
        const target = await tx.staff_user.findUnique({
            where: { id: staffId }, select: { is_active: true },
        });
        if (!target?.is_active) throw new NotFoundException('Active staff not found');
    }

    private async addGrant(tx: Prisma.TransactionClient, actorId: string, staffId: string, code: PermissionCode) {
        const grant = await tx.staff_permission_grant.create({
            data: { staff_user_id: staffId, permission_code: code, granted_by_staff_id: actorId },
            select: { id: true, permission_code: true },
        });
        await tx.audit_event.create({
            data: { actor_staff_id: actorId, entity_name: 'staff_user', entity_id: staffId,
                action: 'GRANT_PERMISSION', details: { permissionCode: code, grantId: grant.id } },
        });
        return grant;
    }

    private async removeGrant(tx: Prisma.TransactionClient, actorId: string, staffId: string, code: PermissionCode) {
        const grant = await tx.staff_permission_grant.findFirst({
            where: { staff_user_id: staffId, permission_code: code, revoked_at: null },
            select: { id: true },
        });
        if (!grant) throw new NotFoundException('Active grant not found');
        const updated = await tx.staff_permission_grant.updateMany({
            where: { id: grant.id, revoked_at: null },
            data: { revoked_at: new Date(), revoked_by_staff_id: actorId },
        });
        if (updated.count !== 1) throw new ConflictException('Permission changed; retry');
        await tx.audit_event.create({
            data: { actor_staff_id: actorId, entity_name: 'staff_user', entity_id: staffId,
                action: 'REVOKE_PERMISSION', details: { permissionCode: code, grantId: grant.id } },
        });
    }

    async grant(actor: StaffPrincipal, staffId: string, code: PermissionCode) {
        try {
            return await this.prisma.$transaction(async tx => {
                await this.requireAdmin(tx, actor.id);
                await this.activeTarget(tx, staffId);
                return this.addGrant(tx, actor.id, staffId, code);
            });
        } catch (error) {
            if (hasPrismaCode(error, 'P2002')) throw new ConflictException('Permission is already active');
            throw error;
        }
    }

    async revoke(actor: StaffPrincipal, staffId: string, code: PermissionCode): Promise<void> {
        await this.prisma.$transaction(async tx => {
            await this.requireAdmin(tx, actor.id);
            await this.removeGrant(tx, actor.id, staffId, code);
        });
    }

    async replacePermissions(actor: StaffPrincipal, staffId: string, input: ReplacePermissionsInput) {
        try {
            return await this.prisma.$transaction(async tx => {
                await this.requireAdmin(tx, actor.id);
                await this.activeTarget(tx, staffId);
                const grants = await tx.staff_permission_grant.findMany({
                    where: { staff_user_id: staffId, revoked_at: null },
                    select: { permission_code: true },
                });
                const current = grants.map(grant => grant.permission_code);
                if (current.length !== input.expectedPermissions.length ||
                    input.expectedPermissions.some(code => !current.includes(code))) {
                    throw new ConflictException('Permissions changed; reload before saving');
                }
                for (const code of input.expectedPermissions) {
                    if (!input.permissions.includes(code)) await this.removeGrant(tx, actor.id, staffId, code);
                }
                for (const code of input.permissions) {
                    if (!current.includes(code)) await this.addGrant(tx, actor.id, staffId, code);
                }
                return { permissions: input.permissions };
            }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        } catch (error) {
            if (hasPrismaCode(error, 'P2002') || hasPrismaCode(error, 'P2034'))
                throw new ConflictException('Permissions changed; reload before saving');
            throw error;
        }
    }

    private async ensureNoAssignments(tx: Prisma.TransactionClient, staffId: string) {
        const [room, order] = await Promise.all([
            tx.room.findFirst({
                where: { assigned_room_boy_id: staffId, is_active: true },
                select: { id: true },
            }),
            tx.laundry_order.findFirst({
                where: { status: { in: ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'] },
                    OR: [{ intake_staff_id: staffId }, { processing_staff_id: staffId }] },
                select: { id: true },
            }),
        ]);
        if (room || order) throw new ConflictException('Resolve assigned rooms and open orders first');
    }

    async deactivate(actor: StaffPrincipal, staffId: string): Promise<void> {
        if (actor.id === staffId) {
            throw new ForbiddenException('You cannot deactivate yourself');
        }

        try {
            await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id);
                    const target = await tx.staff_user.findUnique({
                        where: { id: staffId },
                        select: { role: true, is_active: true },
                    });
                    if (!target?.is_active)
                        throw new NotFoundException('Active staff not found');

                    if (target.role === 'ADMIN') {
                        const activeAdmins = await tx.staff_user.count({
                            where: { role: 'ADMIN', is_active: true },
                        });
                        if (activeAdmins <= 1) {
                            throw new ForbiddenException(
                                'Keep at least one active Admin',
                            );
                        }
                    }

                    await this.ensureNoAssignments(tx, staffId);
                    await tx.staff_user.update({
                        where: { id: staffId },
                        data: { is_active: false },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'staff_user',
                            entity_id: staffId,
                            action: 'DEACTIVATE_STAFF',
                            details: {},
                        },
                    });
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            if (hasPrismaCode(error, 'P2034')) {
                throw new ConflictException('Staff record changed; retry');
            }
            throw error;
        }
    }

    async update(
        actor: StaffPrincipal,
        staffId: string,
        input: UpdateStaffInput,
    ) {
        const passwordHash =
            input.password === undefined
                ? undefined
                : await this.passwords.hash(input.password);
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id);
                    const target = await tx.staff_user.findUnique({
                        where: { id: staffId },
                        select: publicStaff,
                    });
                    if (!target) throw new NotFoundException('Staff not found');
                    if (input.role && input.role !== target.role) {
                        if (actor.id === staffId)
                            throw new ForbiddenException(
                                'You cannot change your own role',
                            );
                        if (
                            target.role === 'ADMIN' &&
                            target.is_active &&
                            (await tx.staff_user.count({
                                where: { role: 'ADMIN', is_active: true },
                            })) <= 1
                        )
                            throw new ForbiddenException(
                                'Keep at least one active Admin',
                            );
                        await this.ensureNoAssignments(tx, staffId);
                    }
                    const updated = await tx.staff_user.update({
                        where: { id: staffId },
                        data: {
                            username: input.username,
                            display_name: input.displayName,
                            role: input.role,
                            password_hash: passwordHash,
                            is_active: input.isActive,
                        },
                        select: publicStaff,
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'staff_user',
                            entity_id: staffId,
                            action: 'UPDATE_STAFF',
                            details: { changedFields: Object.keys(input) },
                        },
                    });
                    return updated;
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            if (hasPrismaCode(error, 'P2002') || hasPrismaCode(error, 'P2034'))
                throw new ConflictException(
                    'Staff record changed or username exists',
                );
            throw error;
        }
    }
}
