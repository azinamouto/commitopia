// OAuth App web-flow helpers (D-9): state + PKCE (S256), minimal scopes, token response parsing.
// Pure and offline: the HTTP exchange takes an injected fetch. No credentials live in this package.
//
// Scopes requested: `offline_access` always (expiring tokens), plus `read:user` only when the player
// opts into private contribution counts. Never `repo`, `public_repo`, `repo:status`, `user:email`,
// `read:org` or any write scope.

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { GitHubError, isRecord, type FetchLike } from './client';
import type { AuthFlowRecord, AuthFlowStorePort } from './ports';

export const FLOW_TTL_MS = 10 * 60_000; // GitHub's code also expires after 10 minutes
export const ALLOWED_SCOPES: ReadonlySet<string> = new Set(['read:user', 'offline_access']);
const AUTHORIZE_URL = 'https://github.com/login/oauth/authorize';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';

const b64url = (b: Buffer) => b.toString('base64url');
export const sha256Hex = (s: string) => createHash('sha256').update(s).digest('hex');

export interface PkcePair { verifier: string; challenge: string }

export function randomToken(bytes = 32, rand: (n: number) => Buffer = randomBytes): string {
  return b64url(rand(bytes));
}

/** RFC 7636 S256: verifier is 43 base64url chars (32 random bytes). GitHub supports only S256. */
export function createPkce(rand: (n: number) => Buffer = randomBytes): PkcePair {
  const verifier = randomToken(32, rand);
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}

export function scopesFor(includePrivateCounts: boolean): string[] {
  return includePrivateCounts ? ['offline_access', 'read:user'] : ['offline_access'];
}

export interface AuthorizeParams {
  clientId: string;
  /** Fixed in server config. Never taken from the request. */
  redirectUri: string;
  state: string;
  codeChallenge: string;
  includePrivateCounts: boolean;
}

export function buildAuthorizeUrl(p: AuthorizeParams): string {
  const u = new URL(AUTHORIZE_URL);
  u.searchParams.set('client_id', p.clientId);
  u.searchParams.set('redirect_uri', p.redirectUri);
  u.searchParams.set('state', p.state);
  u.searchParams.set('code_challenge', p.codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('scope', scopesFor(p.includePrivateCounts).join(' '));
  u.searchParams.set('allow_signup', 'true');
  return u.toString();
}

/** Only a relative path on this site is accepted as `returnTo` (blocks open redirects). */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value)) return '/';
  return value;
}

export interface StartedFlow {
  authorizeUrl: string;
  /** Value for the short-lived `__Host-` binding cookie. The server stores only its hash. */
  bindingCookie: string;
  record: AuthFlowRecord;
}

export async function startAuthFlow(
  store: AuthFlowStorePort,
  config: { clientId: string; redirectUri: string },
  options: { includePrivateCounts: boolean; returnTo: unknown; now: number; rand?: (n: number) => Buffer },
): Promise<StartedFlow> {
  const state = randomToken(32, options.rand);
  const binding = randomToken(32, options.rand);
  const pkce = createPkce(options.rand);
  const record: AuthFlowRecord = {
    stateHash: sha256Hex(state),
    codeVerifier: pkce.verifier,
    bindingHash: sha256Hex(binding),
    includePrivateCounts: options.includePrivateCounts,
    returnTo: safeReturnTo(options.returnTo),
    expiresAt: options.now + FLOW_TTL_MS,
  };
  await store.save(record);
  return {
    authorizeUrl: buildAuthorizeUrl({
      clientId: config.clientId, redirectUri: config.redirectUri, state,
      codeChallenge: pkce.challenge, includePrivateCounts: options.includePrivateCounts,
    }),
    bindingCookie: binding,
    record,
  };
}

export type CallbackCheck =
  | { ok: true; flow: AuthFlowRecord }
  | { ok: false; reason: 'missing_params' | 'unknown_or_replayed_state' | 'expired' | 'binding_mismatch' };

/**
 * Single use: `take` deletes the record, so a replay finds nothing. The record is consumed even on
 * failure, which also burns a tampered attempt. All comparisons are constant time.
 */
export async function verifyCallback(
  store: AuthFlowStorePort,
  input: { state: unknown; code: unknown; bindingCookie: unknown; now: number },
): Promise<CallbackCheck> {
  if (typeof input.state !== 'string' || typeof input.code !== 'string' || !input.state || !input.code) {
    return { ok: false, reason: 'missing_params' };
  }
  const flow = await store.take(sha256Hex(input.state));
  if (!flow) return { ok: false, reason: 'unknown_or_replayed_state' };
  if (input.now >= flow.expiresAt) return { ok: false, reason: 'expired' };
  if (typeof input.bindingCookie !== 'string' || !constantTimeEqual(sha256Hex(input.bindingCookie), flow.bindingHash)) {
    return { ok: false, reason: 'binding_mismatch' };
  }
  return { ok: true, flow };
}

function constantTimeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

// ---------- token endpoint ----------

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  /** Absolute times in ms since epoch. */
  accessExpiresAt: number | null;
  refreshExpiresAt: number | null;
  grantedScopes: string[];
}

/** GitHub answers HTTP 200 with `error` in the body, so the body is checked, not just the status. */
export function parseTokenResponse(body: unknown, now: number): TokenSet {
  if (!isRecord(body)) throw new GitHubError('BAD_RESPONSE', 'token response is not an object');
  if (typeof body.error === 'string') {
    // `error` is a short code such as bad_verification_code. Never echo error_description.
    throw new GitHubError('AUTH_FAILED', `token exchange refused: ${body.error.replace(/[^a-z_]/g, '').slice(0, 40)}`);
  }
  if (typeof body.access_token !== 'string' || body.access_token.length < 10) {
    throw new GitHubError('BAD_RESPONSE', 'token response has no access_token');
  }
  const scopeStr = typeof body.scope === 'string' ? body.scope : '';
  const grantedScopes = scopeStr.split(/[,\s]+/).filter(Boolean);
  const excess = grantedScopes.filter((s) => !ALLOWED_SCOPES.has(s));
  if (excess.length > 0) {
    // We never ask for these. Refuse the token rather than hold more access than the contract allows.
    throw new GitHubError('AUTH_FAILED', `token carries scopes outside the permission contract: ${excess.join(',')}`);
  }
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const exp = num(body.expires_in);
  const rexp = num(body.refresh_token_expires_in);
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === 'string' ? body.refresh_token : null,
    accessExpiresAt: exp === null ? null : now + exp * 1000,
    refreshExpiresAt: rexp === null ? null : now + rexp * 1000,
    grantedScopes,
  };
}

export async function exchangeCode(
  fetchFn: FetchLike,
  config: { clientId: string; clientSecret: string; redirectUri: string },
  code: string,
  codeVerifier: string,
  now: number,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret, code,
    redirect_uri: config.redirectUri, code_verifier: codeVerifier,
  }).toString();
  return postToken(fetchFn, body, now);
}

export async function refreshTokens(
  fetchFn: FetchLike,
  config: { clientId: string; clientSecret: string },
  refreshToken: string,
  now: number,
): Promise<TokenSet> {
  const body = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken,
  }).toString();
  return postToken(fetchFn, body, now);
}

async function postToken(fetchFn: FetchLike, body: string, now: number): Promise<TokenSet> {
  let res;
  try {
    res = await fetchFn(TOKEN_URL, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'commitopia-github-sync' }, body });
  } catch {
    throw new GitHubError('UNAVAILABLE', 'network error during token exchange');
  }
  if (res.status >= 500) throw new GitHubError('UNAVAILABLE', `token endpoint returned ${res.status}`, res.status);
  let json: unknown;
  try { json = await res.json(); } catch { throw new GitHubError('BAD_RESPONSE', 'token response is not JSON', res.status); }
  return parseTokenResponse(json, now);
}

/**
 * Disconnect: DELETE /applications/{client_id}/grant removes the grant and every token the app holds
 * for the user. Best effort: the caller deletes local tokens whether or not this succeeds.
 */
export async function revokeGrant(
  fetchFn: FetchLike,
  config: { clientId: string; clientSecret: string },
  accessToken: string,
): Promise<boolean> {
  const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64');
  try {
    const res = await fetchFn(`https://api.github.com/applications/${encodeURIComponent(config.clientId)}/grant`, {
      method: 'DELETE',
      headers: { accept: 'application/vnd.github+json', authorization: `Basic ${basic}`, 'content-type': 'application/json', 'user-agent': 'commitopia-github-sync', 'x-github-api-version': '2022-11-28' },
      body: JSON.stringify({ access_token: accessToken }),
    });
    return res.status === 204 || res.status === 404; // 404: already revoked
  } catch {
    return false;
  }
}
