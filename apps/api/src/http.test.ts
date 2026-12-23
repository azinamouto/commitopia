import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createApp } from './app.factory';
import { StructuredLogger } from './common/logger';
import { ROUTES } from './contracts';
import { BUILDING_DEFINITIONS, GAME_RULES_VERSION } from './shared/game-rules';
import { MutableClock, testConfig } from './testing/app';

// No database needed: these tests run everywhere. The Prisma client connects lazily, and every route used here
// is rejected (or served) before a query is made. The URL points at a closed port on purpose.
const NO_DB = 'postgresql://nobody:nothing@127.0.0.1:1/none';

let app: INestApplication;
let logs: string[] = [];

before(async () => {
  logs = [];
  app = await createApp(testConfig(NO_DB, { authTestIdentityEnabled: false }), {
    clock: new MutableClock(),
    logger: new StructuredLogger((l) => logs.push(l)),
    rateLimits: { perIpPerMinute: 1000, commandsPerUserPerMinute: 1000 },
  });
});
after(async () => {
  await app.close();
});

const http = () => request(app.getHttpServer());

test('GET /health/live is 200 without any database (AC-401.1)', async () => {
  const res = await http().get('/health/live');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { status: 'ok' });
  assert.match(String(res.headers['x-request-id']), /^[0-9a-f-]{36}$/);
});

test('GET /health/ready is 503 SERVICE_UNAVAILABLE when the database is down, and says nothing about why', async () => {
  const res = await http().get('/health/ready');
  assert.equal(res.status, 503);
  assert.equal(res.body.error.code, 'SERVICE_UNAVAILABLE');
  assert.ok(!JSON.stringify(res.body).match(/prisma|postgres|127\.0\.0\.1|nobody/i));
});

test('GET /api/v1/catalog matches the shared definitions, carries an ETag and honours If-None-Match (AC-401.5)', async () => {
  const res = await http().get('/api/v1/catalog');
  assert.equal(res.status, 200);
  assert.equal(res.body.rulesVersion, GAME_RULES_VERSION);
  assert.equal(res.body.buildings.length, Object.keys(BUILDING_DEFINITIONS).length);
  const cottage = res.body.buildings.find((b: { id: string }) => b.id === 'cottage');
  assert.deepEqual(cottage.cost, BUILDING_DEFINITIONS.cottage.cost);
  assert.match(String(res.headers.etag), /^"[0-9a-f]{32}"$/);
  assert.equal(res.headers['cache-control'], 'public, max-age=300');
  const again = await http().get('/api/v1/catalog').set('If-None-Match', String(res.headers.etag));
  assert.equal(again.status, 304);
});

test('every error has the ApiErrorBody shape with a requestId; unknown routes and bad JSON do not leak internals (AC-401.3)', async () => {
  const notFound = await http().get('/api/v1/nope');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.error.code, 'NOT_FOUND');
  assert.equal(notFound.body.error.requestId, notFound.headers['x-request-id']);

  const badJson = await http().post('/api/v1/auth/logout').set('Content-Type', 'application/json').send('{"a":');
  assert.equal(badJson.status, 400);
  assert.equal(badJson.body.error.code, 'VALIDATION_FAILED');
  assert.ok(!JSON.stringify(badJson.body).includes('Unexpected'));

  const big = await http().post('/api/v1/city/import-layout').set('Content-Type', 'application/json').send(JSON.stringify({ pad: 'x'.repeat(300_000) }));
  assert.equal(big.status, 400);
  assert.equal(big.body.error.code, 'VALIDATION_FAILED');
});

const IMPLEMENTED = ['health', 'catalog', 'session', 'logout', 'getCity', 'placeBuilding', 'moveBuilding', 'rotateBuilding', 'upgradeBuilding', 'demolishBuilding', 'expandCity', 'importLayout', 'updateCitySettings', 'ledger', 'publicTown'] as const;
/** Routes of the blueprint that belong to Sprint 5 (stream S5: GitHub) or later. */
const DEFERRED = ['githubStart', 'githubCallback', 'githubUnlink', 'deleteAccount', 'startSync', 'latestSync', 'listContributions'] as const;

test('route table coverage: every ROUTES entry is implemented here or explicitly deferred', () => {
  const all = Object.keys(ROUTES).sort();
  assert.deepEqual([...IMPLEMENTED, ...DEFERRED].sort(), all);
});

test('every implemented session route answers 401 UNAUTHENTICATED without a session (AC-403.1)', async () => {
  for (const key of IMPLEMENTED) {
    const r = ROUTES[key];
    if (r.auth !== 'session') continue;
    const path = r.path.replace(':id', 'abc').replace(':slug', 'abc');
    const res = await http()[r.method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'](path).send({});
    assert.equal(res.status, 401, `${r.method} ${path}`);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED', `${r.method} ${path}`);
  }
});

test('GET /auth/session without a cookie is a normal 200 { authenticated: false }', async () => {
  const res = await http().get('/api/v1/auth/session');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { authenticated: false });
});

test('the test-identity route does not exist when the flag is off (AC-403.5)', async () => {
  const res = await http().post('/api/v1/test/session').send({ username: 'mallory' });
  assert.equal(res.status, 404);
});

test('test identity is never loaded for a production config, even if the flag is forced on (AC-403.5)', async () => {
  const prod = await createApp(testConfig(NO_DB, { nodeEnv: 'production', authTestIdentityEnabled: true, publicOrigin: 'https://commitopia.example' }), {
    logger: new StructuredLogger(() => undefined),
  });
  try {
    const res = await request(prod.getHttpServer()).post('/api/v1/test/session').send({ username: 'mallory' });
    assert.equal(res.status, 404);
  } finally {
    await prod.close();
  }
});

test('an unexpected failure is INTERNAL_ERROR with a request id and no internals; the log has no cookie (AC-401.3, AC-403.6)', async () => {
  logs.length = 0;
  const secretCookie = '__Host-commitopia_session=SECRET-SESSION-TOKEN-VALUE';
  const res = await http().get('/api/v1/city').set('Cookie', secretCookie);
  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.ok(res.body.error.requestId);
  assert.ok(!JSON.stringify(res.body).match(/prisma|postgres|SELECT|stack|127\.0\.0\.1|SECRET/i));
  const log = logs.join('\n');
  assert.ok(log.includes('unhandled_exception'));
  assert.ok(!log.includes('SECRET-SESSION-TOKEN-VALUE'));
  assert.ok(!log.includes('nobody:nothing'));
});

test('security headers are set on every response and the request id is generated server-side', async () => {
  const res = await http().get('/health/live').set('X-Request-Id', 'forged-by-client');
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.ok(String(res.headers['content-security-policy']).includes("default-src 'none'"));
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.notEqual(res.headers['x-request-id'], 'forged-by-client');
});

test('rate limit: the per-IP limit returns 429 RATE_LIMITED with Retry-After (AC-407.1)', async () => {
  const limited = await createApp(testConfig(NO_DB, { authTestIdentityEnabled: false }), {
    logger: new StructuredLogger(() => undefined),
    rateLimits: { perIpPerMinute: 3, commandsPerUserPerMinute: 60 },
  });
  try {
    const codes: number[] = [];
    let last = await request(limited.getHttpServer()).get('/health/live');
    codes.push(last.status);
    for (let i = 0; i < 4; i += 1) {
      last = await request(limited.getHttpServer()).get('/health/live');
      codes.push(last.status);
    }
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
    assert.equal(last.body.error.code, 'RATE_LIMITED');
    assert.ok(Number(last.headers['retry-after']) >= 1);
    assert.ok(last.body.error.retryAfterSeconds >= 1);
  } finally {
    await limited.close();
  }
});
