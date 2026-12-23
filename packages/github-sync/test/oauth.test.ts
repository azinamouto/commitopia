import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import type { FetchLike } from '../src/client';
import { MemoryAuthFlowStore } from '../src/memory';
import {
  FLOW_TTL_MS, createPkce, exchangeCode, parseTokenResponse, revokeGrant, safeReturnTo, scopesFor, startAuthFlow, verifyCallback,
} from '../src/oauth';
import { REDACTED, createRedactingLogger, redact, redactString, type LogRecord } from '../src/redact';
import { jsonResponse } from '../fixtures/github';

const CFG = { clientId: 'Iv1.testclientid', redirectUri: 'https://api.example.test/auth/github/callback' };
const T0 = 1_800_000_000_000;

async function start(store = new MemoryAuthFlowStore(), includePrivateCounts = false) {
  const flow = await startAuthFlow(store, CFG, { includePrivateCounts, returnTo: '/city', now: T0 });
  const url = new URL(flow.authorizeUrl);
  return { store, flow, url, state: url.searchParams.get('state')! };
}

describe('OAuth state + PKCE', () => {
  it('builds an S256 authorize URL with the minimum scope', async () => {
    const { url } = await start();
    assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.get('scope'), 'offline_access');
    assert.equal(url.searchParams.get('redirect_uri'), CFG.redirectUri);
    assert.equal(url.searchParams.has('client_secret'), false);
  });

  it('adds read:user only when private counts are opted in, and never repo scopes', async () => {
    assert.deepEqual(scopesFor(true), ['offline_access', 'read:user']);
    const { url } = await start(new MemoryAuthFlowStore(), true);
    assert.equal(url.searchParams.get('scope'), 'offline_access read:user');
    for (const bad of ['repo', 'public_repo', 'repo:status', 'user:email', 'read:org']) {
      assert.equal(url.searchParams.get('scope')!.split(' ').includes(bad), false);
    }
  });

  it('challenge is the SHA-256 of the verifier (RFC 7636 test vector)', () => {
    const fixed = createPkce(() => Buffer.from('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', 'base64url'));
    assert.equal(fixed.verifier, 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    assert.equal(fixed.challenge, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    const r = createPkce();
    assert.equal(r.verifier.length, 43);
    assert.equal(r.challenge, createHash('sha256').update(r.verifier).digest('base64url'));
  });

  it('stores only hashes of state and cookie, and never the raw state', async () => {
    const { flow, state, store } = await start();
    assert.notEqual(flow.record.stateHash, state);
    assert.equal(JSON.stringify([...store.flows.values()]).includes(state), false);
    assert.equal(JSON.stringify(flow.record).includes(flow.bindingCookie), false);
  });

  it('accepts a valid callback once, and rejects the replay', async () => {
    const { store, flow, state } = await start();
    const ok = await verifyCallback(store, { state, code: 'c1', bindingCookie: flow.bindingCookie, now: T0 + 1000 });
    assert.equal(ok.ok, true);
    const replay = await verifyCallback(store, { state, code: 'c1', bindingCookie: flow.bindingCookie, now: T0 + 2000 });
    assert.deepEqual(replay, { ok: false, reason: 'unknown_or_replayed_state' });
  });

  it('rejects tampered or unknown state', async () => {
    const { store, flow, state } = await start();
    const r = await verifyCallback(store, { state: `${state}x`, code: 'c', bindingCookie: flow.bindingCookie, now: T0 });
    assert.equal(r.ok, false);
    // The real state still works (a wrong guess does not burn someone else's flow).
    assert.equal((await verifyCallback(store, { state, code: 'c', bindingCookie: flow.bindingCookie, now: T0 })).ok, true);
  });

  it('rejects a callback from another browser (binding cookie mismatch or missing) and burns the flow', async () => {
    const { store, state } = await start();
    const r = await verifyCallback(store, { state, code: 'c', bindingCookie: 'attacker-cookie', now: T0 });
    assert.deepEqual(r, { ok: false, reason: 'binding_mismatch' });
    const again = await verifyCallback(store, { state, code: 'c', bindingCookie: undefined, now: T0 });
    assert.equal(again.ok, false);
  });

  it('rejects an expired flow (more than 10 minutes)', async () => {
    const { store, flow, state } = await start();
    const r = await verifyCallback(store, { state, code: 'c', bindingCookie: flow.bindingCookie, now: T0 + FLOW_TTL_MS });
    assert.deepEqual(r, { ok: false, reason: 'expired' });
  });

  it('rejects missing parameters without touching the store', async () => {
    const { store } = await start();
    assert.deepEqual(await verifyCallback(store, { state: undefined, code: 'c', bindingCookie: 'x', now: T0 }), { ok: false, reason: 'missing_params' });
    assert.deepEqual(await verifyCallback(store, { state: 's', code: '', bindingCookie: 'x', now: T0 }), { ok: false, reason: 'missing_params' });
    assert.equal(store.flows.size, 1);
  });

  it('returnTo only accepts relative paths', () => {
    assert.equal(safeReturnTo('/city?x=1'), '/city?x=1');
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil', 'javascript:alert(1)', '', undefined, 42, '/a\nb']) {
      assert.equal(safeReturnTo(bad), '/');
    }
  });
});

describe('token endpoint parsing (offline, injected fetch)', () => {
  it('parses an expiring token and reads granted scopes from the response', () => {
    const t = parseTokenResponse({ access_token: 'gho_abcdefghijklmnopqrstuvwxyz0123456789', refresh_token: 'ghr_abcdefghijklmnopqrstuvwxyz0123456789', expires_in: 28800, refresh_token_expires_in: 15897600, scope: '' }, T0);
    assert.equal(t.accessExpiresAt, T0 + 28_800_000);
    assert.equal(t.refreshExpiresAt, T0 + 15_897_600_000);
    assert.deepEqual(t.grantedScopes, []);
  });
  it('public-only mode: the user may grant less than requested', () => {
    const t = parseTokenResponse({ access_token: 'gho_abcdefghijklmnopqrstuvwxyz0123456789', scope: 'offline_access' }, T0);
    assert.equal(t.grantedScopes.includes('read:user'), false);
  });
  it('GitHub reports errors with HTTP 200: they are rejected without echoing the description', () => {
    assert.throws(() => parseTokenResponse({ error: 'bad_verification_code', error_description: 'secret detail gho_x' }, T0), (e: unknown) =>
      e instanceof Error && e.message.includes('bad_verification_code') && !e.message.includes('secret detail'));
  });
  it('refuses a token that carries scopes outside the contract', () => {
    assert.throws(() => parseTokenResponse({ access_token: 'gho_abcdefghijklmnopqrstuvwxyz0123456789', scope: 'repo,read:user' }, T0), /outside the permission contract/);
  });
  it('exchangeCode sends the PKCE verifier and fixed redirect_uri to the injected fetch', async () => {
    let sent = '';
    const fetchFn: FetchLike = async (_url, init) => {
      sent = init.body ?? '';
      return jsonResponse(200, { access_token: 'gho_abcdefghijklmnopqrstuvwxyz0123456789', scope: '' });
    };
    await exchangeCode(fetchFn, { ...CFG, clientSecret: 'shh' }, 'the-code', 'the-verifier', T0);
    const p = new URLSearchParams(sent);
    assert.equal(p.get('code_verifier'), 'the-verifier');
    assert.equal(p.get('redirect_uri'), CFG.redirectUri);
  });
  it('revokeGrant treats 204 and 404 as revoked and never throws', async () => {
    const mk = (status: number): FetchLike => async () => jsonResponse(status, {});
    assert.equal(await revokeGrant(mk(204), { clientId: 'a', clientSecret: 'b' }, 't'), true);
    assert.equal(await revokeGrant(mk(404), { clientId: 'a', clientSecret: 'b' }, 't'), true);
    assert.equal(await revokeGrant(mk(500), { clientId: 'a', clientSecret: 'b' }, 't'), false);
    assert.equal(await revokeGrant(async () => { throw new Error('down'); }, { clientId: 'a', clientSecret: 'b' }, 't'), false);
  });
});

describe('token-redacting logger', () => {
  const tok = 'gho_abcdefghijklmnopqrstuvwxyz0123456789';
  it('masks tokens by pattern in strings, URLs and headers', () => {
    assert.equal(redactString(`failed with ${tok}`).includes('gho_'), false);
    assert.equal(redactString('https://x.test/cb?code=abc123&state=zzz&ok=1'), `https://x.test/cb?code=${REDACTED}&state=${REDACTED}&ok=1`);
    assert.equal(redactString('Authorization: Bearer abcdefghijkl12345').includes('abcdefghijkl'), false);
    assert.equal(redactString('github_pat_11ABCDEFG0123456789_abcdefghijklmnop').includes('github_pat_11'), false);
    assert.equal(redactString('ghr_abcdefghijklmnopqrstuvwxyz0123456789').includes('ghr_'), false);
  });
  it('masks sensitive keys at any depth, handles cycles and errors', () => {
    const cyc: Record<string, unknown> = { name: 'ok' };
    cyc.self = cyc;
    const out = redact({ accessToken: tok, nested: { client_secret: 's', refresh_token: 'r', verifier: 'v', list: [{ cookie: 'c' }] }, err: new Error(`bad ${tok}`), cyc, n: 3 }) as Record<string, any>;
    const blob = JSON.stringify(out);
    assert.equal(blob.includes('gho_'), false);
    assert.equal(out.accessToken, REDACTED);
    assert.equal(out.nested.client_secret, REDACTED);
    assert.equal(out.nested.list[0].cookie, REDACTED);
    assert.equal(out.cyc.self, '[Circular]');
    assert.equal(out.n, 3);
    assert.equal(out.err.stack, undefined);
  });
  it('every log record passes through redaction', () => {
    const records: LogRecord[] = [];
    const log = createRedactingLogger((r) => records.push(r));
    log.info(`token ${tok} issued`, { access_token: tok, accountId: 'a1' });
    log.error('oops', { error: new Error(tok) });
    assert.equal(JSON.stringify(records).includes('gho_'), false);
    assert.equal((records[0]!.fields as Record<string, unknown>).accountId, 'a1');
  });
});
