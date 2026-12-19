import { BadRequestException, NotFoundException, StreamableFile } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { StaffPrincipal } from '../auth/staff.types.js';
import type { PrismaService } from '../database/prisma.service.js';
import { StaffIntakeService } from '../guest-orders/staff-intake.service.js';
import type { PhotoStorageService } from './photo-storage.service.js';
import { PhotosController } from './photos.controller.js';

const actor = { id: 'staff-id' } as StaffPrincipal;
const orderId = 'order-id';
const itemId = 'item-id';
const photoKey = 'photo-key';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

function fixture(role: string, active = true, intakeId = 'other-staff', processingId = 'other-staff') {
    const order = { status: 'REQUESTED', intake_staff_id: intakeId, processing_staff_id: processingId, guest_stay_id: 'guest-stay-id' };
    const prisma = {
        staff_user: { findUnique: vi.fn().mockResolvedValue({ role, is_active: active }) },
        order_item: { findFirst: vi.fn().mockResolvedValue({ laundry_order: order }) },
        item_issue: { findUnique: vi.fn().mockResolvedValue({
            photo_object_key: photoKey,
            order_item: { id: itemId, order_id: orderId, laundry_order: order },
        }) },
    };
    const storage = {
        upload: vi.fn().mockResolvedValue({ photoObjectKey: photoKey }),
        download: vi.fn().mockResolvedValue({ buffer: jpeg, contentType: 'image/jpeg' }),
    };
    return {
        controller: new PhotosController(storage as unknown as PhotoStorageService, prisma as unknown as PrismaService),
        order, storage,
    };
}

describe('photo access', () => {
    it('allows assigned intake staff to upload for a requested order', async () => {
        const { controller, storage } = fixture('ROOM_BOY', true, actor.id);
        await expect(controller.upload(actor, orderId, itemId, { buffer: jpeg })).resolves.toEqual({ photoObjectKey: photoKey });
        expect(storage.upload).toHaveBeenCalledWith(orderId, itemId, jpeg);
    });

    it('blocks unassigned staff and items past intake before uploading', async () => {
        const unassigned = fixture('ROOM_BOY');
        await expect(unassigned.controller.upload(actor, orderId, itemId, { buffer: jpeg })).rejects.toThrow(NotFoundException);
        expect(unassigned.storage.upload).not.toHaveBeenCalled();
        const received = fixture('CASHIER', true, actor.id);
        received.order.status = 'RECEIVED';
        await expect(received.controller.upload(actor, orderId, itemId, { buffer: jpeg })).rejects.toThrow(NotFoundException);
        expect(received.storage.upload).not.toHaveBeenCalled();
    });

    it('allows Admin, assigned intake, and assigned processing staff to download', async () => {
        for (const context of [fixture('ADMIN'), fixture('CASHIER', true, actor.id), fixture('LAUNDRY_STAFF', true, 'other-staff', actor.id)]) {
            expect(await context.controller.download(actor, 'issue-id')).toBeInstanceOf(StreamableFile);
            expect(context.storage.download).toHaveBeenCalledWith(orderId, itemId, photoKey);
        }
    });

    it('denies photo access to inactive or unassigned staff', async () => {
        for (const context of [fixture('ADMIN', false), fixture('CASHIER'), fixture('LAUNDRY_STAFF')]) {
            await expect(context.controller.download(actor, 'issue-id')).rejects.toThrow(NotFoundException);
            expect(context.storage.download).not.toHaveBeenCalled();
        }
    });

    it('rejects intake before changing the order if a photo cannot be verified', async () => {
        const tx = {
            staff_user: { findUnique: vi.fn().mockResolvedValue({ role: 'ROOM_BOY', is_active: true }) },
            laundry_order: {
                findUnique: vi.fn().mockResolvedValue({
                    id: orderId,
                    status: 'REQUESTED',
                    source: 'QR',
                    guest_stay_id: 'stay-id',
                    intake_staff_id: actor.id,
                    is_internal: false,
                    service_tier: { turnaround_hours: 24 },
                    order_item: [{ id: itemId, declared_qty: 1 }],
                }),
                updateMany: vi.fn(),
            },
        };
        const prisma = {
            $transaction: vi.fn(async (work: (db: typeof tx) => Promise<unknown>) => work(tx)),
        } as unknown as PrismaService;
        const storage = {
            assertUploaded: vi.fn().mockRejectedValue(new BadRequestException('Photo could not be verified')),
        } as unknown as PhotoStorageService;
        await expect(new StaffIntakeService(prisma, storage).receive(actor, orderId, {
            items: [{ orderItemId: itemId, verifiedQuantity: 1, issues: [
                { type: 'DAMAGED', note: 'Torn seam', photoObjectKey: photoKey },
            ] }],
        })).rejects.toThrow(BadRequestException);
        expect(storage.assertUploaded).toHaveBeenCalledWith(orderId, itemId, photoKey);
        expect(tx.laundry_order.updateMany).not.toHaveBeenCalled();
    });
});
