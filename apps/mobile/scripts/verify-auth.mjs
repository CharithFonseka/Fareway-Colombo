// Opt-in contract test against the real NestJS app and a fresh migrated test DB.
// Build apps/api first. No customer records, prices or external messages are used.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createApiClient } from '../src/api/client.ts';
import { SessionController } from '../src/auth/session-controller.ts';

const url = new URL(process.env.TEST_DATABASE_URL ?? 'http://missing.invalid');
if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/^\/fareway_test_[a-z0-9]+$/.test(url.pathname)) {
  throw new Error('TEST_DATABASE_URL must point to a dedicated fresh fareway_test_<suffix> PostgreSQL database.');
}
process.env.DATABASE_URL = url.toString();
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.INVOICE_EMAIL_ENABLED = 'false';
process.env.ORDER_MESSAGE_ENABLED = 'false';
const requireApi = createRequire(new URL('../../api/package.json', import.meta.url));
const load = name => import(pathToFileURL(requireApi.resolve(name)).href);
const { NestFactory } = await load('@nestjs/core');
const { PasswordHasher } = await load('@nestjs/authentication');
const { AppModule } = await import('../../api/dist/app.module.js');
const { PrismaService } = await import('../../api/dist/database/prisma.service.js');
const app = await NestFactory.create(AppModule, { logger: false });
const controllers = [];
try {
  await app.listen(0, '127.0.0.1');
  const prisma = app.get(PrismaService);
  assert.equal(await prisma.staff_user.count(), 0, 'Use a fresh test database, not an existing fixture database.');
  const password = randomBytes(24).toString('base64url');
  const passwordHash = await app.get(PasswordHasher).hash(password);
  const users = {};
  for (const role of ['ROOM_BOY', 'ADMIN', 'CASHIER', 'LAUNDRY_STAFF']) {
    users[role] = await prisma.staff_user.create({ data: {
      username: `mobile.test.${role.toLowerCase()}`, role, display_name: `Synthetic ${role}`, password_hash: passwordHash,
    } });
  }
  const baseUrl = await app.getUrl();
  const client = createApiClient(() => baseUrl);
  const createSession = () => {
    let value = null;
    const storage = { read: async () => value, write: async next => { value = next; }, remove: async () => { value = null; } };
    const session = new SessionController(client, storage);
    controllers.push(session);
    return { session, storage, stored: () => value };
  };
  await assert.rejects(client.request('/staff/me'), { status: 401 });
  const room = createSession();
  await room.session.start();
  await room.session.signIn(users.ROOM_BOY.username, password);
  assert.equal(room.session.getSnapshot().status, 'signed-in');
  assert.equal(room.session.getSnapshot().profile.role, 'ROOM_BOY');
  assert.deepEqual(room.session.getSnapshot().profile.permissions, []);
  assert.ok(JSON.parse(room.stored()).expiresAt > Date.now());
  assert.equal(JSON.parse(room.stored()).expiresAt <= Date.now() + 900_000, true);
  await assert.rejects(room.session.request('/staff'), { status: 403 });
  assert.equal(room.session.getSnapshot().status, 'signed-in');
  const restored = new SessionController(client, room.storage);
  controllers.push(restored);
  await restored.start();
  assert.equal(restored.getSnapshot().status, 'signed-in');
  let adminToken;
  // Intercept only the synthetic Admin token in memory so the real Admin API can
  // deactivate the synthetic Room Boy and prove the existing token is denied.
  for (const role of ['ADMIN', 'CASHIER', 'LAUNDRY_STAFF']) {
    const base = createSession();
    if (role === 'ADMIN') {
      const capture = { request: async (path, options) => {
        const response = await client.request(path, options);
        if (path === '/auth/token') adminToken = response.accessToken;
        return response;
      } };
      base.session.dispose();
      base.session = new SessionController(capture, base.storage);
      controllers.push(base.session);
    }
    await base.session.start();
    await base.session.signIn(users[role].username, password);
    assert.deepEqual(base.session.getSnapshot(), { status: 'unsupported', role });
    assert.equal(base.stored(), null);
  }
  await client.request(`/staff/${users.ROOM_BOY.id}/deactivate`, { method: 'PATCH', accessToken: adminToken });
  await restored.revalidate();
  assert.equal(restored.getSnapshot().status, 'expired');
  assert.equal(room.stored(), null);
  await assert.rejects(client.request('/auth/token', { method: 'POST', body: JSON.stringify({ username: 'missing.test', password }) }), { status: 401 });
  await assert.rejects(client.request('/auth/token', { method: 'POST', body: JSON.stringify({ username: 'missing.test', password }) }), { status: 429 });
  assert.equal(await prisma.laundry_order.count(), 0);
  assert.equal(await prisma.invoice.count(), 0);
  assert.ok(await prisma.audit_event.count() > 0);
  console.log('PASS: real API login/profile, secure-session contract, restore, all role gates, 403 handling, deactivation/401, invalid credentials, throttling and persisted Admin audit. No orders, invoices or external messages.');
} finally {
  controllers.forEach(controller => controller.dispose());
  await app.close();
}
