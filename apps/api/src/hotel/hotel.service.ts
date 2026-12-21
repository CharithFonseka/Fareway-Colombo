import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
} from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import {
    hashQrToken,
    newRoomQrToken,
    newStayAccessCode,
} from './access-tokens.js';
import type {
    AssignRoomBoyInput,
    CreateRoomInput,
    CreateStayInput,
} from './hotel.schemas.js';

function hasCode(error: unknown, code: string): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === code
    );
}

function rethrowConflict(error: unknown): never {
    if (hasCode(error, 'P2002') || hasCode(error, 'P2034')) {
        throw new ConflictException('Record changed or already exists; retry');
    }
    throw error;
}

@Injectable()
export class HotelService {
    constructor(
        private readonly prisma: PrismaService,
        private readonly passwords: PasswordHasher,
    ) {}

    private async requireAdmin(
        tx: Prisma.TransactionClient,
        actorId: string,
        permission?: 'MANAGE_QR',
    ): Promise<void> {
        const actor = await tx.staff_user.findUnique({
            where: { id: actorId },
            select: { role: true, is_active: true },
        });
        if (!actor?.is_active || actor.role !== 'ADMIN') {
            throw new ForbiddenException();
        }

        if (permission) {
            const grant = await tx.staff_permission_grant.findFirst({
                where: {
                    staff_user_id: actorId,
                    permission_code: permission,
                    revoked_at: null,
                },
                select: { id: true },
            });
            if (!grant)
                throw new ForbiddenException('MANAGE_QR permission required');
        }
    }

    private async requireRoomBoy(
        tx: Prisma.TransactionClient,
        staffId: string | null | undefined,
    ): Promise<void> {
        if (!staffId) return;
        const staff = await tx.staff_user.findUnique({
            where: { id: staffId },
            select: { role: true, is_active: true },
        });
        if (!staff?.is_active || staff.role !== 'ROOM_BOY') {
            throw new BadRequestException('An active room boy is required');
        }
    }

    async listRooms(actor: StaffPrincipal) {
        await this.requireAdmin(this.prisma, actor.id);
        return this.prisma.room.findMany({
            select: {
                id: true,
                room_no: true,
                assigned_room_boy_id: true,
                is_active: true,
            },
            orderBy: { room_no: 'asc' },
        });
    }

    async createRoom(actor: StaffPrincipal, input: CreateRoomInput) {
        try {
            return await this.prisma.$transaction(async (tx) => {
                await this.requireAdmin(tx, actor.id);
                await this.requireRoomBoy(tx, input.assignedRoomBoyId);

                const room = await tx.room.create({
                    data: {
                        room_no: input.roomNo,
                        assigned_room_boy_id: input.assignedRoomBoyId ?? null,
                    },
                    select: {
                        id: true,
                        room_no: true,
                        assigned_room_boy_id: true,
                        is_active: true,
                    },
                });
                await tx.audit_event.create({
                    data: {
                        actor_staff_id: actor.id,
                        entity_name: 'room',
                        entity_id: room.id,
                        action: 'CREATE_ROOM',
                        details: {
                            roomNo: room.room_no,
                            assignedRoomBoyId: room.assigned_room_boy_id,
                        },
                    },
                });
                return room;
            });
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async assignRoomBoy(
        actor: StaffPrincipal,
        roomId: string,
        input: AssignRoomBoyInput,
    ) {
        return this.prisma.$transaction(async (tx) => {
            await this.requireAdmin(tx, actor.id);
            const room = await tx.room.findUnique({
                where: { id: roomId },
                select: { id: true, is_active: true },
            });
            if (!room?.is_active)
                throw new NotFoundException('Active room not found');

            await this.requireRoomBoy(tx, input.roomBoyId);
            const updated = await tx.room.update({
                where: { id: roomId },
                data: { assigned_room_boy_id: input.roomBoyId },
                select: {
                    id: true,
                    room_no: true,
                    assigned_room_boy_id: true,
                    is_active: true,
                },
            });
            await tx.audit_event.create({
                data: {
                    actor_staff_id: actor.id,
                    entity_name: 'room',
                    entity_id: roomId,
                    action: 'ASSIGN_ROOM_BOY',
                    details: { roomBoyId: input.roomBoyId },
                },
            });
            return updated;
        });
    }

    async listActiveStays(actor: StaffPrincipal) {
        await this.requireAdmin(this.prisma, actor.id);
        const stays = await this.prisma.guest_stay.findMany({
            where: { checked_out_at: null },
            select: {
                id: true,
                checked_in_at: true,
                room: {
                    select: {
                        id: true,
                        room_no: true,
                        assigned_room_boy_id: true,
                        is_active: true,
                    },
                },
                customer: {
                    select: {
                        id: true,
                        name: true,
                        mobile: true,
                        email: true,
                    },
                },
                laundry_order_laundry_order_guest_stay_id_customer_idToguest_stay: {
                    where: { status: { in: ['REQUESTED', 'RECEIVED', 'PROCESSING', 'READY'] } },
                    select: { id: true, order_ref: true, status: true, due_at: true },
                    orderBy: { submitted_at: 'asc' },
                },
                folio_posting: {
                    where: { status: { not: 'POSTED' },
                        invoice_folio_posting_invoice_idToinvoice: { status: { not: 'CANCELLED' } } },
                    select: { id: true, status: true, amount_lkr: true,
                        invoice_folio_posting_invoice_idToinvoice: { select: { invoice_no: true } } },
                },
            },
            orderBy: { checked_in_at: 'desc' },
        });
        return stays.map(stay => ({
            ...stay,
            pendingFolioTotalLkr: stay.folio_posting
                .reduce((total, folio) => total.plus(folio.amount_lkr), new Prisma.Decimal(0))
                .toFixed(2),
        }));
    }

    async lookupGuests(actor: StaffPrincipal, search?: string) {
        await this.requireAdmin(this.prisma, actor.id);
        return this.prisma.customer.findMany({
            where: { customer_type: 'GUEST', is_active: true,
                ...(search ? { OR: [
                    { name: { contains: search, mode: 'insensitive' as const } },
                    { mobile: { contains: search } },
                    { email: { contains: search, mode: 'insensitive' as const } },
                ] } : {}),
            },
            select: { id: true, name: true, mobile: true, email: true },
            orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 50,
        });
    }

    async qrDirectory(actor: StaffPrincipal) {
        await this.requireAdmin(this.prisma, actor.id);
        const [rooms, codes] = await Promise.all([
            this.prisma.room.findMany({
                select: { id: true, room_no: true, is_active: true },
                orderBy: { room_no: 'asc' },
            }),
            this.prisma.qr_code.findMany({
                distinct: ['qr_kind', 'room_id'],
                orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
                select: { id: true, qr_kind: true, room_id: true, created_at: true, revoked_at: true },
            }),
        ]);
        const roomCodes = new Map(codes.filter(code => code.qr_kind === 'ROOM').map(code => [code.room_id, code]));
        return [
            ...rooms.map(room => ({ kind: 'ROOM' as const, roomId: room.id,
                label: 'Room ' + room.room_no, enabled: room.is_active, code: roomCodes.get(room.id) ?? null })),
            { kind: 'COUNTER' as const, roomId: null, label: 'Main counter', enabled: true,
                code: codes.find(code => code.qr_kind === 'COUNTER') ?? null },
        ];
    }

    async createStay(actor: StaffPrincipal, input: CreateStayInput) {
        const checkedInAt = new Date(input.checkedInAt);
        if (checkedInAt.getTime() > Date.now()) {
            throw new BadRequestException('A guest must already be checked in');
        }

        const accessCode = newStayAccessCode();
        const accessCodeHash = await this.passwords.hash(accessCode);

        try {
            const stay = await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id);

                    const room = await tx.room.findUnique({
                        where: { id: input.roomId },
                        select: { id: true, is_active: true },
                    });
                    if (!room?.is_active) {
                        throw new NotFoundException('Active room not found');
                    }

                    const activeStay = await tx.guest_stay.findFirst({
                        where: { room_id: input.roomId, checked_out_at: null },
                        select: { id: true },
                    });
                    if (activeStay) {
                        throw new ConflictException(
                            'Room already has an active stay',
                        );
                    }

                    let customerId: string;
                    if (input.customer.kind === 'existing') {
                        const customer = await tx.customer.findUnique({
                            where: { id: input.customer.customerId },
                            select: {
                                id: true,
                                customer_type: true,
                                is_active: true,
                            },
                        });
                        if (
                            !customer?.is_active ||
                            customer.customer_type !== 'GUEST'
                        ) {
                            throw new BadRequestException(
                                'Active guest customer required',
                            );
                        }
                        customerId = customer.id;
                    } else {
                        const customer = await tx.customer.create({
                            data: {
                                customer_type: 'GUEST',
                                name: input.customer.name,
                                mobile: input.customer.mobile,
                                email: input.customer.email,
                            },
                            select: { id: true },
                        });
                        customerId = customer.id;
                    }

                    const created = await tx.guest_stay.create({
                        data: {
                            room_id: input.roomId,
                            customer_id: customerId,
                            checked_in_at: checkedInAt,
                            access_code_hash: accessCodeHash,
                        },
                        select: {
                            id: true,
                            room_id: true,
                            customer_id: true,
                            checked_in_at: true,
                        },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'guest_stay',
                            entity_id: created.id,
                            action: 'CHECK_IN_GUEST',
                            details: {
                                roomId: created.room_id,
                                customerId: created.customer_id,
                            },
                        },
                    });
                    return created;
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );

            return { ...stay, accessCode };
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async rotateStayAccessCode(actor: StaffPrincipal, stayId: string) {
        const accessCode = newStayAccessCode();
        const hash = await this.passwords.hash(accessCode);

        try {
            const stay = await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id);
                    const existing = await tx.guest_stay.findUnique({
                        where: { id: stayId },
                        select: { id: true, checked_out_at: true },
                    });
                    if (!existing || existing.checked_out_at) {
                        throw new NotFoundException('Active stay not found');
                    }

                    await tx.guest_stay.update({
                        where: { id: stayId },
                        data: { access_code_hash: hash },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'guest_stay',
                            entity_id: stayId,
                            action: 'ROTATE_STAY_ACCESS_CODE',
                            details: {},
                        },
                    });
                    return { id: stayId };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            return { ...stay, accessCode };
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async checkOut(actor: StaffPrincipal, stayId: string) {
        try {
            return await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id);
                    const stay = await tx.guest_stay.findUnique({
                        where: { id: stayId },
                        select: { checked_in_at: true, checked_out_at: true },
                    });
                    if (!stay || stay.checked_out_at) {
                        throw new NotFoundException('Active stay not found');
                    }

                    const checkedOutAt = new Date();
                    if (checkedOutAt <= stay.checked_in_at) {
                        throw new ConflictException(
                            'Checkout must follow check-in',
                        );
                    }

                    const [pendingOrder, pendingFolio] = await Promise.all([
                        tx.laundry_order.findFirst({
                            where: {
                                guest_stay_id: stayId,
                                status: {
                                    in: [
                                        'REQUESTED',
                                        'RECEIVED',
                                        'PROCESSING',
                                        'READY',
                                    ],
                                },
                            },
                            select: { id: true },
                        }),
                        tx.folio_posting.findFirst({
                            where: {
                                guest_stay_id: stayId,
                                status: { not: 'POSTED' },
                                invoice_folio_posting_invoice_idToinvoice: {
                                    status: { not: 'CANCELLED' },
                                },
                            },
                            select: { id: true },
                        }),
                    ]);
                    if (pendingOrder || pendingFolio) {
                        throw new ConflictException(
                            'Complete laundry orders and post outstanding folio charges before checkout',
                        );
                    }

                    const updated = await tx.guest_stay.updateMany({
                        where: { id: stayId, checked_out_at: null },
                        data: { checked_out_at: checkedOutAt },
                    });
                    if (updated.count !== 1) {
                        throw new ConflictException('Stay changed; retry');
                    }

                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'guest_stay',
                            entity_id: stayId,
                            action: 'CHECK_OUT_GUEST',
                            details: {
                                checkedOutAt: checkedOutAt.toISOString(),
                            },
                        },
                    });
                    return { id: stayId, checkedOutAt };
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async rotateRoomQr(actor: StaffPrincipal, roomId: string) {
        const token = newRoomQrToken();

        try {
            const qr = await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id, 'MANAGE_QR');
                    const room = await tx.room.findUnique({
                        where: { id: roomId },
                        select: { id: true, is_active: true },
                    });
                    if (!room?.is_active) {
                        throw new NotFoundException('Active room not found');
                    }

                    await tx.$executeRaw`
            UPDATE qr_code
            SET revoked_at = now()
            WHERE room_id = ${roomId}::uuid
              AND qr_kind = 'ROOM'
              AND revoked_at IS NULL
          `;

                    const created = await tx.qr_code.create({
                        data: {
                            qr_kind: 'ROOM',
                            room_id: roomId,
                            token_hash: hashQrToken(token),
                            created_by_staff_id: actor.id,
                        },
                        select: { id: true, qr_kind: true, room_id: true },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'qr_code',
                            entity_id: created.id,
                            action: 'ROTATE_ROOM_QR',
                            details: { roomId },
                        },
                    });
                    return created;
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            return { ...qr, token };
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async rotateCounterQr(actor: StaffPrincipal) {
        const token = newRoomQrToken();

        try {
            const qr = await this.prisma.$transaction(
                async (tx) => {
                    await this.requireAdmin(tx, actor.id, 'MANAGE_QR');

                    await tx.$executeRaw`
            UPDATE qr_code
            SET revoked_at = now()
            WHERE qr_kind = 'COUNTER'
              AND revoked_at IS NULL
          `;

                    const created = await tx.qr_code.create({
                        data: {
                            qr_kind: 'COUNTER',
                            token_hash: hashQrToken(token),
                            created_by_staff_id: actor.id,
                        },
                        select: { id: true, qr_kind: true },
                    });
                    await tx.audit_event.create({
                        data: {
                            actor_staff_id: actor.id,
                            entity_name: 'qr_code',
                            entity_id: created.id,
                            action: 'ROTATE_COUNTER_QR',
                            details: {},
                        },
                    });
                    return created;
                },
                {
                    isolationLevel:
                        Prisma.TransactionIsolationLevel.Serializable,
                },
            );
            return { ...qr, token };
        } catch (error) {
            rethrowConflict(error);
        }
    }

    async deactivateQr(actor: StaffPrincipal, id: string) {
        return this.prisma.$transaction(
            async (tx) => {
                await this.requireAdmin(tx, actor.id, 'MANAGE_QR');
                const changed = await tx.qr_code.updateMany({
                    where: { id, revoked_at: null },
                    data: { revoked_at: new Date() },
                });
                if (changed.count !== 1)
                    throw new NotFoundException('Active QR not found');
                await tx.audit_event.create({
                    data: {
                        actor_staff_id: actor.id,
                        entity_name: 'qr_code',
                        entity_id: id,
                        action: 'DEACTIVATE_QR',
                        details: {},
                    },
                });
                return { id, revoked: true };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
    }

    async overrideDuplicate(
        actor: StaffPrincipal,
        orderId: string,
        reason: string,
    ) {
        return this.prisma.$transaction(
            async (tx) => {
                await this.requireAdmin(tx, actor.id);
                const changed = await tx.laundry_order.updateMany({
                    where: {
                        id: orderId,
                        guest_stay_id: { not: null },
                        is_internal: false,
                        status: {
                            in: [
                                'REQUESTED',
                                'RECEIVED',
                                'PROCESSING',
                                'READY',
                            ],
                        },
                        duplicate_override_by_staff_id: null,
                    },
                    data: {
                        duplicate_override_by_staff_id: actor.id,
                        duplicate_override_reason: reason,
                    },
                });
                if (changed.count !== 1)
                    throw new ConflictException(
                        'Unresolved guest order is unavailable for override',
                    );
                await tx.audit_event.create({
                    data: {
                        actor_staff_id: actor.id,
                        entity_name: 'laundry_order',
                        entity_id: orderId,
                        action: 'OVERRIDE_GUEST_DUPLICATE',
                        details: { reason },
                    },
                });
                return { orderId, overrideGranted: true };
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
    }
}
