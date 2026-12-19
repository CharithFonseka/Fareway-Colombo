import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { InvoiceAccessController } from './invoice-access.controller.js';
import { InvoiceAccessService } from './invoice-access.service.js';
import { InvoiceEmailService } from './invoice-email.service.js';
import { OrderMessageService } from './order-message.service.js';

@Module({
    imports: [DatabaseModule],
    controllers: [
        NotificationsController,
        InvoiceAccessController,
    ],
    providers: [
        NotificationsService,
        InvoiceAccessService,
        InvoiceEmailService,
        OrderMessageService,
    ],
})
export class NotificationsModule { }