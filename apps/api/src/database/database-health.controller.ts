import { Controller, Get } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';
import { Public } from '@nestjs/authentication';

@Public()
@Controller('health')
export class DatabaseHealthController {
  constructor(private readonly prisma: PrismaService) { }

  @Get('db')
  async getDatabaseHealth(): Promise<{ status: 'ok' }> {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}
