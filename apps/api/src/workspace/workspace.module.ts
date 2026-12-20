import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import {
    OrderingLookupController,
    WorkspaceController,
} from './workspace.controller.js';
import { WorkspaceService } from './workspace.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [OrderingLookupController, WorkspaceController],
    providers: [WorkspaceService],
})
export class WorkspaceModule {}
