import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { StaffAdminService } from './staff-admin.service.js';
import { StaffPolicy } from './staff.policy.js';
import {
  createStaffSchema,
  updateStaffSchema,
  type UpdateStaffInput,
  grantPermissionSchema,
  replacePermissionsSchema,
  type ReplacePermissionsInput,
  permissionCodeSchema,
  type CreateStaffInput,
  type GrantPermissionInput,
  type PermissionCode,
} from './staff.schemas.js';
import type { StaffPrincipal } from './staff.types.js';

@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffAdminService) {}

  @Get('me')
  @Can(StaffPolicy, 'staff')
  me(@CurrentUser() actor: StaffPrincipal) {
    return this.staff.me(actor);
  }

  @Get()
  @Can(StaffPolicy, 'admin')
  list(@CurrentUser() actor: StaffPrincipal) {
    return this.staff.list(actor);
  }

  @Post()
  @Can(StaffPolicy, 'admin')
  create(
    @CurrentUser() actor: StaffPrincipal,
    @Body({ schema: createStaffSchema }) input: CreateStaffInput,
  ) {
    return this.staff.create(actor, input);
  }

  @Post(':staffId/permissions')
  @Can(StaffPolicy, 'admin')
  grant(
    @CurrentUser() actor: StaffPrincipal,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body({ schema: grantPermissionSchema }) input: GrantPermissionInput,
  ) {
    return this.staff.grant(actor, staffId, input.permissionCode);
  }

  @Put(':staffId/permissions')
  @Can(StaffPolicy, 'admin')
  replacePermissions(
    @CurrentUser() actor: StaffPrincipal,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Body({ schema: replacePermissionsSchema }) input: ReplacePermissionsInput,
  ) {
    return this.staff.replacePermissions(actor, staffId, input);
  }

  @Delete(':staffId/permissions/:code')
  @HttpCode(204)
  @Can(StaffPolicy, 'admin')
  revoke(
    @CurrentUser() actor: StaffPrincipal,
    @Param('staffId', ParseUUIDPipe) staffId: string,
    @Param('code', { schema: permissionCodeSchema }) code: PermissionCode,
  ): Promise<void> {
    return this.staff.revoke(actor, staffId, code);
  }

  @Patch(':staffId/deactivate')
  @HttpCode(204)
  @Can(StaffPolicy, 'admin')
  deactivate(
    @CurrentUser() actor: StaffPrincipal,
    @Param('staffId', ParseUUIDPipe) staffId: string,
  ): Promise<void> {
    return this.staff.deactivate(actor, staffId);
  }

  @Patch(':staffId')
  @Can(StaffPolicy, 'admin')
  update(@CurrentUser() actor: StaffPrincipal, @Param('staffId', ParseUUIDPipe) staffId: string, @Body({ schema: updateStaffSchema }) input: UpdateStaffInput) {
    return this.staff.update(actor, staffId, input);
  }
}
