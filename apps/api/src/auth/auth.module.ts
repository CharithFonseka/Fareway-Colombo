import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { AuthController } from './auth.controller.js';
import { CredentialsService } from './credentials.service.js';
import { StaffAdminService } from './staff-admin.service.js';
import { StaffController } from './staff.controller.js';
import { StaffJwtProvider } from './staff-jwt.provider.js';
import { StaffPolicy } from './staff.policy.js';
import { StaffRepository } from './staff.repository.js';

@Module({
    imports: [DatabaseModule],
    controllers: [AuthController, StaffController],
    providers: [
        CredentialsService,
        StaffAdminService,
        StaffJwtProvider,
        StaffPolicy,
        StaffRepository,
    ],
})
export class AuthModule { }