import {
    BadRequestException,
    Controller,
    Get,
    Header,
    NotFoundException,
    Param,
    ParseUUIDPipe,
    Post,
    StreamableFile,
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { PrismaService } from '../database/prisma.service.js';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { MAX_PHOTO_SIZE, PhotoStorageService } from './photo-storage.service.js';

@Controller('staff/photos')
export class PhotosController {
    constructor(
        private readonly storage: PhotoStorageService,
        private readonly prisma: PrismaService,
    ) {}

    @Post('orders/:orderId/items/:itemId')
    @Can(StaffPolicy, 'staff')
    @UseInterceptors(FileInterceptor('photo', {
        limits: { fileSize: MAX_PHOTO_SIZE, files: 1, fields: 0 },
    }))
    async upload(
        @CurrentUser() actor: StaffPrincipal,
        @Param('orderId', ParseUUIDPipe) orderId: string,
        @Param('itemId', ParseUUIDPipe) itemId: string,
        @UploadedFile() file?: { buffer: Buffer },
    ) {
        const staff = await this.prisma.staff_user.findUnique({
            where: { id: actor.id },
            select: { role: true, is_active: true },
        });
        const item = await this.prisma.order_item.findFirst({
            where: { id: itemId, order_id: orderId },
            select: {
                laundry_order: {
                    select: { status: true, intake_staff_id: true, guest_stay_id: true, processing_staff_id: true },
                },
            },
        });
        const order = item?.laundry_order;

        if (
            !staff?.is_active || !order ||
            !(
                (order.status === 'REQUESTED' && (
                    (staff.role === 'ROOM_BOY' && order.intake_staff_id === actor.id) ||
                    (staff.role === 'CASHIER' && (order.intake_staff_id === actor.id || !order.guest_stay_id))
                )) ||
                (order.status === 'PROCESSING' && staff.role === 'LAUNDRY_STAFF' && order.processing_staff_id === actor.id)
            )
        ) {
            throw new NotFoundException('Upload unavailable');
        }
        if (!file?.buffer) throw new BadRequestException('Photo required');

        return this.storage.upload(orderId, itemId, file.buffer);
    }

    @Get('issues/:issueId')
    @Can(StaffPolicy, 'staff')
    @Header('Cache-Control', 'private, no-store')
    @Header('X-Content-Type-Options', 'nosniff')
    async download(
        @CurrentUser() actor: StaffPrincipal,
        @Param('issueId', ParseUUIDPipe) issueId: string,
    ) {
        const staff = await this.prisma.staff_user.findUnique({
            where: { id: actor.id },
            select: { role: true, is_active: true },
        });
        const issue = await this.prisma.item_issue.findUnique({
            where: { id: issueId },
            select: {
                photo_object_key: true,
                order_item: {
                    select: {
                        id: true,
                        order_id: true,
                        laundry_order: {
                            select: { intake_staff_id: true, processing_staff_id: true },
                        },
                    },
                },
            },
        });
        const order = issue?.order_item.laundry_order;

        if (
            !staff?.is_active || !issue?.photo_object_key || !order ||
            !(
                staff.role === 'ADMIN' ||
                (['ROOM_BOY', 'CASHIER'].includes(staff.role) && order.intake_staff_id === actor.id) ||
                (staff.role === 'LAUNDRY_STAFF' && order.processing_staff_id === actor.id)
            )
        ) {
            throw new NotFoundException('Photo unavailable');
        }

        const photo = await this.storage.download(
            issue.order_item.order_id,
            issue.order_item.id,
            issue.photo_object_key,
        );

        return new StreamableFile(photo.buffer, { type: photo.contentType });
    }
}
