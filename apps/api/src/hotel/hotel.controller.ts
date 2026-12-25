import {
    Body,
    Controller,
    Get,
    Param,
    ParseUUIDPipe,
    Patch,
    Post,
    Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffPolicy } from '../auth/staff.policy.js';
import type { StaffPrincipal } from '../auth/staff.types.js';
import { HotelService } from './hotel.service.js';
import {
    assignRoomBoySchema,
    createRoomSchema,
    createStaySchema,
    guestLookupSchema,
    type GuestLookupInput,
    duplicateOverrideSchema,
    type DuplicateOverrideInput,
    type AssignRoomBoyInput,
    type CreateRoomInput,
    type CreateStayInput,
} from './hotel.schemas.js';

@Controller('hotel')
export class HotelController {
    constructor(private readonly hotel: HotelService) { }

    @Get('rooms')
    @Can(StaffPolicy, 'admin')
    rooms(@CurrentUser() actor: StaffPrincipal) {
        return this.hotel.listRooms(actor);
    }

    @Post('rooms')
    @Can(StaffPolicy, 'admin')
    createRoom(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: createRoomSchema }) input: CreateRoomInput,
    ) {
        return this.hotel.createRoom(actor, input);
    }

    @Patch('rooms/:id/room-boy')
    @Can(StaffPolicy, 'admin')
    assignRoomBoy(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
        @Body({ schema: assignRoomBoySchema }) input: AssignRoomBoyInput,
    ) {
        return this.hotel.assignRoomBoy(actor, id, input);
    }

    @Get('stays/active')
    @Can(StaffPolicy, 'admin')
    activeStays(@CurrentUser() actor: StaffPrincipal) {
        return this.hotel.listActiveStays(actor);
    }

    @Get('guests')
    @Can(StaffPolicy, 'admin')
    guests(@CurrentUser() actor: StaffPrincipal, @Query({ schema: guestLookupSchema }) query: GuestLookupInput) {
        return this.hotel.lookupGuests(actor, query.search);
    }

    @Get('qr/directory')
    @Can(StaffPolicy, 'admin')
    qrDirectory(@CurrentUser() actor: StaffPrincipal) {
        return this.hotel.qrDirectory(actor);
    }

    @Post('stays')
    @Can(StaffPolicy, 'admin')
    createStay(
        @CurrentUser() actor: StaffPrincipal,
        @Body({ schema: createStaySchema }) input: CreateStayInput,
    ) {
        return this.hotel.createStay(actor, input);
    }

    @Post('stays/:id/access-code/rotate')
    @Can(StaffPolicy, 'admin')
    rotateAccessCode(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.hotel.rotateStayAccessCode(actor, id);
    }

    @Patch('stays/:id/check-out')
    @Can(StaffPolicy, 'admin')
    checkOut(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.hotel.checkOut(actor, id);
    }

    @Post('rooms/:id/qr/rotate')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['MANAGE_QR' as const])
    rotateRoomQr(
        @CurrentUser() actor: StaffPrincipal,
        @Param('id', ParseUUIDPipe) id: string,
    ) {
        return this.hotel.rotateRoomQr(actor, id);
    }

    @Post('qr/counter/rotate')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['MANAGE_QR' as const])
    rotateCounterQr(@CurrentUser() actor: StaffPrincipal) {
        return this.hotel.rotateCounterQr(actor);
    }

    @Patch('qr/:id/deactivate')
    @Can(StaffPolicy, 'admin')
    @Can(StaffPolicy, 'permission', () => ['MANAGE_QR' as const])
    deactivateQr(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string) {
        return this.hotel.deactivateQr(actor, id);
    }

    @Post('orders/:id/duplicate-override')
    @Can(StaffPolicy, 'admin')
    overrideDuplicate(@CurrentUser() actor: StaffPrincipal, @Param('id', ParseUUIDPipe) id: string, @Body({ schema: duplicateOverrideSchema }) input: DuplicateOverrideInput) {
        return this.hotel.overrideDuplicate(actor, id, input.reason);
    }
}
