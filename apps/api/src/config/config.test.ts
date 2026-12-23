import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfigError, loadConfig } from './config';

const KEY = `1:${Buffer.alloc(32, 7).toString('base64')}`;
const base = { NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

function issuesOf(env: Record<string, string | undefined>): string[] {
  try {
    loadConfig(env);
  } catch (e) {
    assert.ok(e instanceof ConfigError);
    return [...e.issues];
  }
  return [];
}

test('valid development config loads with defaults', () => {
  const c = loadConfig(base);
  assert.equal(c.nodeEnv, 'development');
  assert.equal(c.port, 3001);
  assert.equal(c.authTestIdentityEnabled, false);
  assert.equal(c.publicOrigin, 'http://127.0.0.1:3000');
});

test('missing DATABASE_URL and NODE_ENV are both reported', () => {
  const issues = issuesOf({});
  assert.ok(issues.some((i) => i.includes('NODE_ENV')));
  assert.ok(issues.some((i) => i.includes('DATABASE_URL is required')));
});

test('test identity enabled in production refuses to boot', () => {
  const issues = issuesOf({ ...base, NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://commitopia.example', TOKEN_ENCRYPTION_KEYS: KEY, AUTH_TEST_IDENTITY_ENABLED: 'true' });
  assert.deepEqual(issues, ['AUTH_TEST_IDENTITY_ENABLED=true is not allowed when NODE_ENV=production']);
});

test('production requires PUBLIC_ORIGIN (https) and TOKEN_ENCRYPTION_KEYS', () => {
  const issues = issuesOf({ ...base, NODE_ENV: 'production' });
  assert.ok(issues.some((i) => i.includes('PUBLIC_ORIGIN is required')));
  assert.ok(issues.some((i) => i.includes('TOKEN_ENCRYPTION_KEYS is required')));
  assert.ok(issuesOf({ ...base, NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://x.example', TOKEN_ENCRYPTION_KEYS: KEY }).some((i) => i.includes('https')));
  assert.deepEqual(issuesOf({ ...base, NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://x.example', TOKEN_ENCRYPTION_KEYS: KEY }), []);
});

test('malformed values are rejected and secrets are not echoed', () => {
  const issues = issuesOf({ ...base, DATABASE_URL: 'mysql://user:SUPERSECRET@h/db', TOKEN_ENCRYPTION_KEYS: 'nonsense', PORT: '99999', PUBLIC_ORIGIN: 'https://x.example/path' });
  assert.equal(issues.length, 4);
  assert.ok(!issues.join('\n').includes('SUPERSECRET'));
});
