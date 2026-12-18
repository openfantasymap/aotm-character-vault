// The AOTM client: headers, no cookies, and errors in words the vault can explain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AotmClient } from '../scripts/api.js';

const reply = (status, body, type = 'application/json') => ({ ok: status < 400, status, json: async () => (type === 'application/json' ? body : JSON.parse('<html')) });

test('bearer token or dev user; never cookies', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => { seen.push({ url, init }); return reply(200, []); };
  await new AotmClient('https://x.test/api/', { auth: async () => ({ token: 'T' }), fetchImpl }).characters();
  assert.equal(seen[0].url, 'https://x.test/api/characters');
  assert.equal(seen[0].init.headers.authorization, 'Bearer T');
  assert.equal(seen[0].init.credentials, 'omit');
  await new AotmClient('https://x.test/api', { auth: async () => ({ devUser: 'gm' }), fetchImpl }).putCharacter('c/1', { a: 1 });
  assert.equal(seen[1].url, 'https://x.test/api/characters/c%2F1');
  assert.equal(seen[1].init.method, 'PUT');
  assert.equal(seen[1].init.headers['x-dev-user'], 'gm');
  assert.equal(seen[1].init.body, '{"a":1}');
});

test('errors have codes', async () => {
  const code = async (fetchImpl, auth = async () => ({ token: 'T' })) => {
    try { await new AotmClient('https://x.test/api', { auth, fetchImpl }).me(); return 'ok'; } catch (e) { return e.code; }
  };
  assert.equal(await code(async () => { throw new TypeError('Failed to fetch'); }), 'down');
  assert.equal(await code(async () => reply(401, { detail: 'Unauthorized' })), 'unauthorized');
  assert.equal(await code(async () => reply(403, {})), 'forbidden');
  assert.equal(await code(async () => reply(404, {})), 'not_found');
  assert.equal(await code(async () => reply(502, {})), 'down');
  assert.equal(await code(async () => reply(500, {})), 'server');
  assert.equal(await code(async () => reply(200, null, 'text/html')), 'not_api');
  assert.equal(await code(async () => reply(200, {}), async () => null), 'signin');
});
