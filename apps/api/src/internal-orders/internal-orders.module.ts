import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { InternalOrdersController } from './internal-orders.controller.js';
import { InternalOrdersService } from './internal-orders.service.js';
import { InternalCompletionController } from './internal-completion.controller.js';
import { InternalCompletionService } from './internal-completion.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [InternalOrdersController, InternalCompletionController],
    providers: [InternalOrdersService, InternalCompletionService],
})
export class InternalOrdersModule { }