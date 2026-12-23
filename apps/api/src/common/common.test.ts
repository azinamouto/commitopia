import test from 'node:test';
import assert from 'node:assert/strict';
import { FixedWindowLimiter } from './rate-limit';
import { redact } from './logger';
import { requestHash, idempotencyKeyFrom, objectIdParam } from './validation';
import { DomainError } from './domain-error';
import { csrfTokenFor, hashToken, parseCookie, safeEqual, sessionCookie } from '../auth/session.service';
import { ERROR_HTTP_STATUS } from '../contracts';

test('fixed-window limiter allows the limit, then reports the seconds until reset, then resets', () => {
  let now = 1_000_000;
  const l = new FixedWindowLimiter(3, 60_000, () => now);
  assert.deepEqual([l.hit('a'), l.hit('a'), l.hit('a')], [0, 0, 0]);
  assert.equal(l.hit('a'), 60);
  assert.equal(l.hit('b'), 0, 'keys are independent');
  now += 30_000;
  assert.equal(l.hit('a'), 30);
  now += 30_000;
  assert.equal(l.hit('a'), 0);
});

test('redaction removes values under sensitive keys, recursively', () => {
  const out = redact({ requestId: 'r1', headers: { cookie: 'x', Authorization: 'y' }, nested: { sessionToken: 'z', ok: 1 }, list: [{ csrfToken: 'q' }] });
  assert.deepEqual(out, { requestId: 'r1', headers: { cookie: '[redacted]', Authorization: '[redacted]' }, nested: { sessionToken: '[redacted]', ok: 1 }, list: [{ csrfToken: '[redacted]' }] });
});

test('session helpers: cookie parsing, fixed cookie flags, hashed token, per-session CSRF token', () => {
  assert.equal(parseCookie('a=1; __Host-commitopia_session=tok; b=2', '__Host-commitopia_session'), 'tok');
  assert.equal(parseCookie('a=1', '__Host-commitopia_session'), null);
  assert.equal(parseCookie(undefined, 'x'), null);
  assert.equal(sessionCookie('tok', 60), '__Host-commitopia_session=tok; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=60');
  assert.match(hashToken('tok'), /^[0-9a-f]{64}$/);
  assert.notEqual(hashToken('tok'), 'tok');
  assert.notEqual(csrfTokenFor('s1', 'secret'), csrfTokenFor('s2', 'secret'));
  assert.equal(csrfTokenFor('s1', 'secret'), csrfTokenFor('s1', 'secret'));
  assert.ok(safeEqual('abc', 'abc') && !safeEqual('abc', 'abd') && !safeEqual('abc', 'abcd'));
});

test('request hash is independent of key order and sensitive to every value', () => {
  assert.equal(requestHash('POST', '/a', { x: 1, y: [1, { b: 2, a: 1 }] }), requestHash('POST', '/a', { y: [1, { a: 1, b: 2 }], x: 1 }));
  assert.notEqual(requestHash('POST', '/a', { x: 1 }), requestHash('POST', '/a', { x: 2 }));
  assert.notEqual(requestHash('POST', '/a', { x: 1 }), requestHash('POST', '/b', { x: 1 }));
  assert.notEqual(requestHash('POST', '/a', { x: 1 }), requestHash('PATCH', '/a', { x: 1 }));
});

test('idempotency key and path id validation', () => {
  assert.equal(idempotencyKeyFrom('3F2504E0-4F89-41D3-9A0C-0305E82C3301'), '3f2504e0-4f89-41d3-9a0c-0305e82c3301');
  assert.throws(() => idempotencyKeyFrom(undefined), (e: unknown) => e instanceof DomainError && e.code === 'IDEMPOTENCY_KEY_REQUIRED');
  assert.throws(() => idempotencyKeyFrom('nope'), (e: unknown) => e instanceof DomainError && e.code === 'VALIDATION_FAILED');
  assert.equal(objectIdParam('abc-123_X'), 'abc-123_X');
  assert.throws(() => objectIdParam("x'; DROP--"), (e: unknown) => e instanceof DomainError && e.status === 404);
});

test('domain errors render the documented body and use the single status table (AC-404.2)', () => {
  const e = new DomainError('REVISION_CONFLICT', 'm', { currentRevision: 7 });
  assert.equal(e.status, ERROR_HTTP_STATUS.REVISION_CONFLICT);
  assert.deepEqual(e.toBody('rid'), { error: { code: 'REVISION_CONFLICT', message: 'm', requestId: 'rid', currentRevision: 7 } });
  assert.equal(new DomainError('OCCUPIED', 'm').status, 409);
  assert.equal(new DomainError('INSUFFICIENT_RESOURCES', 'm').status, 422);
  assert.equal(new DomainError('BUILDING_NOT_FOUND', 'm').status, 404);
});
