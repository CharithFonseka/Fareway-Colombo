import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { HotelModule } from './hotel/hotel.module.js';
import { GuestOrdersModule } from './guest-orders/guest-orders.module.js';
import { InternalOrdersModule } from './internal-orders/internal-orders.module.js';
import { WalkInOrdersModule } from './walk-in-orders/walk-in-orders.module.js';
import { CorporateModule } from './corporate/corporate.module.js';
import { BillingModule } from './billing/billing.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { PhotosModule } from './photos/photos.module.js';
import { StaffOrdersModule } from './staff-orders/staff-orders.module.js';
import { WorkspaceModule } from './workspace/workspace.module.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    DatabaseModule,
    // Authentication must run before authorization so policies see the user.
    AuthenticationModule.forRootAsync({
      useFactory: () => {
        const key = process.env.JWT_SECRET;
        if (!key || Buffer.byteLength(key) < 32) {
          throw new Error('JWT_SECRET must be at least 32 bytes');
        }
        return {
          accessToken: {
            key,
            issuer: 'fareway-laundry-api',
            audience: 'fareway-staff',
            ttl: '15m',
          },
          refreshToken: false as const,
        };
      },
    }),
    AuthorizationModule.forRoot(),
    AuthModule,
    CatalogModule,
    HotelModule,
    GuestOrdersModule,
    InternalOrdersModule,
    WalkInOrdersModule,
    CorporateModule,
    BillingModule,
    ReportsModule,
    NotificationsModule,
    PhotosModule,
    StaffOrdersModule,
    WorkspaceModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_PIPE, useFactory: () => new StandardSchemaValidationPipe() },
  ],
})
export class AppModule { }
