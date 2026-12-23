import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { SKIP_NO_POSTGRES, withClient } from '../testing/db';
import { getCity, login, ORIGIN, startHarness, type Harness } from '../testing/app';

// DT-403 acceptance (AC-403.x) plus the public-town and settings surface. Real PostgreSQL only.
let h: Harness;
let n = 0;

before(async () => {
  if (SKIP_NO_POSTGRES) return;
  h = await startHarness();
});
after(async () => {
  if (h) await h.close();
});

const fresh = () => login(h, `auth${(n += 1)}`);

test('the session cookie has the fixed flags and the database stores only a hash (AC-403.4)', { skip: SKIP_NO_POSTGRES }, async () => {
  const res = await h.http().post('/api/v1/test/session').send({ username: 'cookiecheck' });
  assert.equal(res.status, 200);
  const header = String(res.headers['set-cookie']![0]);
  assert.match(header, /^__Host-commitopia_session=[A-Za-z0-9_-]{43}; /);
  for (const flag of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=3600']) assert.ok(header.includes(flag), flag);
  assert.ok(!/Domain=/i.test(header));
  const token = header.split(';')[0]!.split('=')[1]!;
  const rows = await withClient(h.db.adminDbUrl, async (c) => (await c.query(`SELECT * FROM "Session" WHERE "userId" = '${res.body.user.id}'`)).rows);
  assert.equal(rows.length, 1);
  assert.match(rows[0].tokenHash, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(rows).includes(token), 'the raw token is not stored');
});

test('GET /auth/session reports the identity, a CSRF token and the test-identity flag', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const res = await h.http().get('/api/v1/auth/session').set('Cookie', p.cookie);
  assert.equal(res.status, 200);
  assert.equal(res.body.authenticated, true);
  assert.equal(res.body.testIdentity, true);
  assert.equal(res.body.csrfToken, p.csrf);
  assert.deepEqual(res.body.github, { linked: false });
  assert.equal(res.body.user.displayName, p.username);
});

test('unauthenticated, forged, expired and revoked sessions are rejected (AC-403.1)', { skip: SKIP_NO_POSTGRES }, async () => {
  const forged = await h.http().get('/api/v1/city').set('Cookie', '__Host-commitopia_session=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  assert.equal(forged.status, 401);
  assert.equal(forged.body.error.code, 'UNAUTHENTICATED');

  const expiring = await fresh();
  assert.equal((await h.http().get('/api/v1/city').set('Cookie', expiring.cookie)).status, 200);
  h.clock.advance(3601 * 1000);
  const expired = await h.http().get('/api/v1/city').set('Cookie', expiring.cookie);
  assert.equal(expired.status, 401);
  assert.equal(expired.body.error.code, 'SESSION_EXPIRED');

  const leaving = await fresh();
  const out = await h.http().post('/api/v1/auth/logout').set(leaving.headers());
  assert.equal(out.status, 204);
  assert.match(String(out.headers['set-cookie']![0]), /Max-Age=0/);
  const revoked = await h.http().get('/api/v1/city').set('Cookie', leaving.cookie);
  assert.equal(revoked.status, 401);
  assert.equal(revoked.body.error.code, 'SESSION_EXPIRED');
});

test('non-GET requests need a matching Origin and X-CSRF-Token (AC-403.3)', { skip: SKIP_NO_POSTGRES }, async () => {
  const alice = await fresh();
  const bob = await fresh();
  const c = await getCity(h, alice);
  const body = { expectedRevision: c.revision };
  const send = (headers: Record<string, string>) => h.http().post('/api/v1/city/expand').set(headers).send(body);
  const base = alice.headers();
  const without = { ...base } as Record<string, string>;
  delete without['X-CSRF-Token'];
  const noOrigin = { ...base } as Record<string, string>;
  delete noOrigin.Origin;
  for (const [name, headers] of Object.entries({
    'missing token': without,
    'missing origin': noOrigin,
    'foreign origin': { ...base, Origin: 'https://evil.example' },
    'another session token': { ...base, 'X-CSRF-Token': bob.csrf },
    'garbage token': { ...base, 'X-CSRF-Token': 'x' },
  })) {
    const res = await send(headers);
    assert.equal(res.status, 403, name);
    assert.equal(res.body.error.code, 'CSRF_REJECTED', name);
  }
  assert.equal((await send({ ...base, Origin: ORIGIN })).status, 422, 'a valid token reaches the rules (LEVEL_REQUIRED)');
  assert.equal((await h.http().get('/api/v1/city').set('Cookie', alice.cookie)).status, 200, 'GET needs no CSRF token');
});

test('test identity: strict username, no extra fields, users carry the test_ prefix', { skip: SKIP_NO_POSTGRES }, async () => {
  for (const body of [{}, { username: 'a' }, { username: 'Bad Name' }, { username: 'ok_name', admin: true }, { username: 42 }]) {
    const res = await h.http().post('/api/v1/test/session').send(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  await h.http().post('/api/v1/test/session').send({ username: 'prefixed' });
  const rows = await withClient(h.db.adminDbUrl, async (c) => (await c.query(`SELECT username FROM "User" WHERE username LIKE '%prefixed'`)).rows);
  assert.deepEqual(rows, [{ username: 'test_prefixed' }]);
});

test('logs contain no cookie, session token, CSRF token or idempotency secret for any request in this suite (AC-403.6)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const token = p.cookie.split('=')[1]!;
  await h.http().get('/api/v1/city').set('Cookie', p.cookie);
  await h.http().post('/api/v1/city/expand').set(p.headers()).send({ expectedRevision: 0 });
  await h.http().get('/api/v1/city').set('Cookie', '__Host-commitopia_session=forged');
  const log = h.logs.join('\n');
  assert.ok(log.length > 0);
  assert.ok(!log.includes(token));
  assert.ok(!log.includes(p.csrf));
  assert.ok(!log.includes('commitopia_test_pw'));
  assert.ok(h.logs.every((l) => JSON.parse(l).level));
});

test('city settings: validated name, visibility toggle, unknown fields rejected', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const patch = (body: unknown) => h.http().patch('/api/v1/city/settings').set(p.headers()).send(body as object);
  assert.equal((await patch({ name: 'Neo Tokyo' })).body.name, 'Neo Tokyo');
  for (const bad of [{ name: 'ab' }, { name: 'http://spam.example' }, { name: '<script>' }, { name: 'x'.repeat(40) }, { isPublic: 'yes' }, { role: 'admin' }, {}]) {
    assert.equal((await patch(bad)).status, 400, JSON.stringify(bad));
  }
});

test('public town: private and missing slugs are indistinguishable; the public payload is a whitelist (AC-507.2 shape)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const city = await getCity(h, p);
  const slug = (await withClient(h.db.adminDbUrl, async (c) => (await c.query(`SELECT slug FROM "City" WHERE id='${city.id}'`)).rows[0])).slug as string;
  const priv = await h.http().get(`/api/v1/towns/${slug}`);
  const missing = await h.http().get('/api/v1/towns/does-not-exist');
  assert.equal(priv.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual({ ...priv.body, error: { ...priv.body.error, requestId: '' } }, { ...missing.body, error: { ...missing.body.error, requestId: '' } });

  await h.http().patch('/api/v1/city/settings').set(p.headers()).send({ isPublic: true });
  const pub = await h.http().get(`/api/v1/towns/${slug}`);
  assert.equal(pub.status, 200);
  assert.deepEqual(Object.keys(pub.body).sort(), ['buildings', 'gridSize', 'isDemo', 'level', 'name', 'ownerDisplayName', 'slug', 'tiles', 'unlockedGridSize']);
  assert.deepEqual(Object.keys(pub.body.buildings[0]).sort(), ['definitionId', 'level', 'rotation', 'status', 'x', 'y']);
  assert.equal(pub.body.isDemo, false);
  assert.ok(!JSON.stringify(pub.body).match(/balance|ledger|githubUserId|email|userId|ownerId/i));
  assert.equal(pub.headers['cache-control'], 'private, max-age=30');
  assert.equal((await h.http().get('/api/v1/towns/Bad_Slug!')).status, 404);
});
