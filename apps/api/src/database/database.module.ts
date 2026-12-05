import { Module } from '@nestjs/common';
import { DatabaseHealthController } from './database-health.controller.js';
import { PrismaService } from './prisma.service.js';

@Module({
  controllers: [DatabaseHealthController],
  providers: [PrismaService],
  exports: [PrismaService],
})
export class DatabaseModule {}
