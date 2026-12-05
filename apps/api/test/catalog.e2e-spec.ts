import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

describe('Catalog access (e2e)', () => {
    let app: INestApplication;

    beforeEach(async () => {
        vi.stubEnv(
            'JWT_SECRET',
            'fareway-test-secret-at-least-thirty-two-bytes-long',
        );

        const module = await Test.createTestingModule({
            imports: [AppModule],
        })
            .overrideProvider(PrismaService)
            .useValue({
                item_type: { findMany: vi.fn().mockResolvedValue([]) },
            })
            .compile();

        app = module.createNestApplication();
        await app.init();
    });

    afterEach(async () => {
        await app.close();
        vi.unstubAllEnvs();
    });

    it('lists active catalog items publicly', () => {
        return request(app.getHttpServer())
            .get('/catalog/items')
            .expect(200, []);
    });

    it('rejects an unauthenticated catalog change', () => {
        return request(app.getHttpServer())
            .post('/catalog/items')
            .send({ name: 'Example' })
            .expect(401);
    });
});