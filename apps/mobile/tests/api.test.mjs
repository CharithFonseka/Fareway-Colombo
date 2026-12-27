import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiClient, validateApiUrl } from '../src/api/client.ts';

test('production configuration requires HTTPS without embedded secrets', () => {
  assert.equal(validateApiUrl('https://laundry.example.test/', false), 'https://laundry.example.test');
  for (const value of [undefined, 'http://host', 'https://user:secret@host', 'https://host?token=x', 'https://host#token']) {
    assert.throws(() => validateApiUrl(value, false));
  }
  assert.equal(validateApiUrl('http://10.0.2.2:3000', true), 'http://10.0.2.2:3000');
});
test('client sends the existing Bearer/JSON contract and disables redirects', async () => {
  let observed;
  const client = createApiClient(() => 'https://api.example.test', async (url, options) => {
    observed = { url, options }; return Response.json({ role: 'ROOM_BOY' });
  });
  const result = await client.request('/staff/me', { accessToken: 'synthetic-token' });
  assert.equal(observed.url, 'https://api.example.test/staff/me');
  assert.equal(observed.options.headers.get('Authorization'), 'Bearer synthetic-token');
  assert.equal(observed.options.redirect, 'error');
  assert.equal(result.role, 'ROOM_BOY');
  await assert.rejects(client.request('https://other.example.test', { accessToken: 'synthetic-token' }));
});
test('errors preserve permission status and retry-after; empty success is accepted', async () => {
  const client = createApiClient(() => 'https://api.example.test', async () => Response.json({ message: ['Wait before retrying'] }, {
    status: 429, headers: { 'Retry-After': '60' },
  }));
  await assert.rejects(client.request('/auth/token'), { status: 429, retryAfterSeconds: 60, message: 'Wait before retrying' });
  const empty = createApiClient(() => 'https://api.example.test', async () => new Response(null, { status: 204 }));
  assert.equal(await empty.request('/empty'), undefined);
});
test('network failures return a safe actionable error', async () => {
  const client = createApiClient(() => 'https://api.example.test', async () => { throw new Error('internal connection detail'); });
  await assert.rejects(client.request('/health'), /Check your connection/);
});
