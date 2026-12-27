import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/api/client.ts';
import { SessionController } from '../src/auth/session-controller.ts';

const profile = { id: 'synthetic-staff', username: 'test.room', displayName: 'Test Room Boy', role: 'ROOM_BOY', permissions: [] };
function fixture(t, saved = null) {
  let stored = saved;
  let clock = 100_000;
  const calls = [];
  const storage = {
    read: async () => stored,
    write: async value => { stored = value; },
    remove: async () => { stored = null; },
  };
  const api = { request: async (path, options) => {
    calls.push({ path, options });
    return path === '/auth/token' ? { accessToken: 'synthetic-token', expiresIn: 900 } : profile;
  } };
  const controller = new SessionController(api, storage, () => clock);
  t.after(() => controller.dispose());
  return { controller, api, storage, calls, stored: () => stored, advance: ms => { clock += ms; } };
}
const savedSession = JSON.stringify({ accessToken: 'saved-token', expiresAt: 1_000_000 });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

test('sign-in uses the actual token/profile contract and never stores the password', async t => {
  const f = fixture(t);
  await f.controller.start();
  await f.controller.signIn(' Test.Room ', 'secret-example');
  assert.equal(f.controller.getSnapshot().status, 'signed-in');
  assert.deepEqual(JSON.parse(f.calls[0].options.body), { username: 'test.room', password: 'secret-example' });
  assert.equal(f.calls[1].path, '/staff/me');
  assert.equal(f.calls[1].options.accessToken, 'synthetic-token');
  assert.deepEqual(JSON.parse(f.stored()), { accessToken: 'synthetic-token', expiresAt: 1_000_000 });
});
test('cold restore checks current server role before granting access', async t => {
  const f = fixture(t, savedSession);
  const gate = deferred();
  f.api.request = async () => gate.promise;
  const restore = f.controller.start();
  await Promise.resolve();
  assert.equal(f.controller.getSnapshot().status, 'checking');
  gate.resolve(profile);
  await restore;
  assert.equal(f.controller.getSnapshot().status, 'signed-in');
});
test('expired saved session is removed without an API call', async t => {
  const f = fixture(t, JSON.stringify({ accessToken: 'old', expiresAt: 99_999 }));
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().status, 'expired');
  assert.equal(f.stored(), null);
  assert.equal(f.calls.length, 0);
});
test('malformed saved data is cleared safely', async t => {
  const f = fixture(t, '{bad data');
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.equal(f.stored(), null);
});
test('secure-storage read failures never grant access', async t => {
  const f = fixture(t, savedSession);
  f.storage.read = async () => { throw new Error('locked storage'); };
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().status, 'storage-error');
  assert.equal(f.calls.length, 0);
  await f.controller.retry();
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.equal(f.stored(), null);
});
test('malformed login/profile responses never persist a session', async t => {
  const f = fixture(t);
  await f.controller.start();
  f.api.request = async () => ({ accessToken: 'test', expiresIn: -1 });
  await f.controller.signIn('test', 'test');
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.equal(f.stored(), null);
  f.api.request = async path => path === '/auth/token' ? { accessToken: 'test', expiresIn: 900 } : { role: 'ROOM_BOY' };
  await f.controller.signIn('test', 'test');
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.equal(f.stored(), null);
});
test('network failure during restore locks routes but preserves session for retry', async t => {
  const f = fixture(t, savedSession);
  f.api.request = async () => { throw new Error('offline'); };
  await f.controller.start();
  assert.equal(f.controller.getSnapshot().status, 'unavailable');
  assert.equal(f.stored(), savedSession);
  f.api.request = async () => profile;
  await f.controller.retry();
  assert.equal(f.controller.getSnapshot().status, 'signed-in');
});
for (const role of ['ADMIN', 'CASHIER', 'LAUNDRY_STAFF']) {
  test(`${role} is rejected by the Room Boy app and leaves no stored token`, async t => {
    const f = fixture(t);
    f.api.request = async path => path === '/auth/token' ? { accessToken: 'wrong-role-token', expiresIn: 900 } : { ...profile, role };
    await f.controller.start();
    await f.controller.signIn('test', 'test');
    assert.deepEqual(f.controller.getSnapshot(), { status: 'unsupported', role });
    assert.equal(f.stored(), null);
    await assert.rejects(f.controller.request('/staff/workspace/orders'), { status: 401 });
  });
}
test('foreground revalidation rejects a changed staff role', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  f.api.request = async () => ({ ...profile, role: 'LAUNDRY_STAFF' });
  await f.controller.revalidate();
  assert.equal(f.controller.getSnapshot().status, 'unsupported');
  assert.equal(f.stored(), null);
});
test('duplicate sign-in taps make one authentication request', async t => {
  const f = fixture(t);
  await f.controller.start();
  const gate = deferred();
  let count = 0;
  f.api.request = async path => { if (path === '/auth/token') { count++; return gate.promise; } return profile; };
  const first = f.controller.signIn('test', 'test');
  await f.controller.signIn('test', 'test');
  gate.resolve({ accessToken: 'one-token', expiresIn: 900 });
  await first;
  assert.equal(count, 1);
});
test('sign-out during an outstanding login cannot restore the old session', async t => {
  const f = fixture(t);
  await f.controller.start();
  const gate = deferred();
  f.api.request = async () => gate.promise;
  const login = f.controller.signIn('test', 'test');
  await f.controller.end();
  gate.resolve({ accessToken: 'late-token', expiresIn: 900 });
  await login;
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.equal(f.stored(), null);
});
test('sign-out during secure persistence queues removal after the write', async t => {
  const f = fixture(t);
  await f.controller.start();
  const entered = deferred();
  const gate = deferred();
  const write = f.storage.write;
  f.storage.write = async value => { entered.resolve(); await gate.promise; await write(value); };
  const login = f.controller.signIn('test', 'test');
  await entered.promise;
  const logout = f.controller.end();
  gate.resolve();
  await Promise.all([login, logout]);
  assert.equal(f.stored(), null);
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
});
test('storage write failure blocks access and clears a partially written session', async t => {
  const f = fixture(t);
  const write = f.storage.write;
  f.storage.write = async value => { await write(value); throw new Error('storage failure'); };
  await f.controller.start();
  await f.controller.signIn('test', 'test');
  assert.equal(f.controller.getSnapshot().status, 'storage-error');
  assert.equal(f.stored(), null);
  await f.controller.retry();
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
});
test('storage removal failure locks routes until deletion succeeds', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  const remove = f.storage.remove;
  f.storage.remove = async () => { throw new Error('locked storage'); };
  await f.controller.end();
  assert.equal(f.controller.getSnapshot().status, 'storage-error');
  await assert.rejects(f.controller.request('/staff/me'), { status: 401 });
  f.storage.remove = remove;
  await f.controller.retry();
  assert.equal(f.stored(), null);
});
test('invalid credentials do not create a session', async t => {
  const f = fixture(t);
  f.api.request = async () => { throw new ApiError(401, 'Invalid credentials'); };
  await f.controller.start();
  await f.controller.signIn('test', 'wrong');
  assert.equal(f.controller.getSnapshot().status, 'signed-out');
  assert.match(f.controller.getSnapshot().error, /incorrect/);
  assert.equal(f.stored(), null);
});
test('429 cooldown blocks immediate repeated requests', async t => {
  const f = fixture(t);
  let count = 0;
  f.api.request = async () => { count++; throw new ApiError(429, 'Limited', 30); };
  await f.controller.start();
  await f.controller.signIn('test', 'wrong');
  await f.controller.signIn('test', 'wrong');
  assert.equal(count, 1);
  f.advance(30_001);
  await f.controller.signIn('test', 'wrong');
  assert.equal(count, 2);
});
test('expiry during background/resume clears secure storage', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  f.advance(900_001);
  await f.controller.revalidate();
  assert.equal(f.controller.getSnapshot().status, 'expired');
  assert.equal(f.stored(), null);
});
test('deactivated staff/401 profile recheck expires the session', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  f.api.request = async () => { throw new ApiError(401, 'Unavailable'); };
  await f.controller.revalidate();
  assert.equal(f.controller.getSnapshot().status, 'expired');
});
test('operation 403 preserves the session; operation 401 removes it', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  f.api.request = async () => { throw new ApiError(403, 'Denied'); };
  await assert.rejects(f.controller.request('/restricted'), { status: 403 });
  assert.equal(f.controller.getSnapshot().status, 'signed-in');
  f.api.request = async () => { throw new ApiError(401, 'Expired'); };
  await assert.rejects(f.controller.request('/restricted'), { status: 401 });
  assert.equal(f.stored(), null);
  assert.equal(f.controller.getSnapshot().status, 'expired');
});
test('stale authenticated responses are discarded after sign-out', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  const gate = deferred();
  f.api.request = async () => gate.promise;
  const result = f.controller.request('/staff/workspace/orders');
  const rejected = assert.rejects(result, { status: 401 });
  await f.controller.end();
  gate.resolve({ rows: ['private result'] });
  await rejected;
});

test('expiry during a slow API call discards the response', async t => {
  const f = fixture(t, savedSession);
  await f.controller.start();
  const gate = deferred();
  f.api.request = async () => gate.promise;
  const pending = f.controller.request('/staff/me');
  const rejected = assert.rejects(pending, { status: 401 });
  f.advance(900_001);
  gate.resolve(profile);
  await rejected;
  assert.equal(f.controller.getSnapshot().status, 'expired');
  assert.equal(f.stored(), null);
});
