// Environment schema, validated once at boot. The process refuses to start on any violation.
// This is the only module allowed to read process.env (architecture test). Values of secrets are never
// echoed in error messages.

export const CONFIG = Symbol('CONFIG');

export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  /** App role connection (no DDL rights). */
  databaseUrl: string;
  /** Exact origin (scheme + host + port, no path) used for cookies, CSRF Origin checks and OAuth redirects. */
  publicOrigin: string;
  /** Test-only login route. Impossible with NODE_ENV=production (boot fails). */
  authTestIdentityEnabled: boolean;
  /** `1:<base64 32 bytes>[,2:...]`, newest first. Consumed by the GitHub stream; validated here. */
  tokenEncryptionKeys: string | null;
  sessionTtlSeconds: number;
}

export class ConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`Invalid configuration:\n - ${issues.join('\n - ')}`);
    this.name = 'ConfigError';
  }
}

type Env = Readonly<Record<string, string | undefined>>;

function parseBool(env: Env, name: string, fallback: boolean, issues: string[]): boolean {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  if (v === 'true') return true;
  if (v === 'false') return false;
  issues.push(`${name} must be "true" or "false"`);
  return fallback;
}

function parseInt10(env: Env, name: string, fallback: number, min: number, max: number, issues: string[]): number {
  const v = env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    issues.push(`${name} must be an integer between ${min} and ${max}`);
    return fallback;
  }
  return n;
}

function validEncryptionKeys(v: string): boolean {
  const parts = v.split(',');
  return parts.every((p) => {
    const m = /^(\d+):([A-Za-z0-9+/_-]+={0,2})$/.exec(p.trim());
    return m !== null && Buffer.from(m[2]!, 'base64').length === 32;
  });
}

export function loadConfig(env: Env): AppConfig {
  const issues: string[] = [];

  const rawEnv = env.NODE_ENV;
  let nodeEnv: NodeEnv = 'development';
  if (rawEnv === undefined || rawEnv === '') {
    issues.push('NODE_ENV is required (development, test or production)');
  } else if (rawEnv === 'development' || rawEnv === 'test' || rawEnv === 'production') {
    nodeEnv = rawEnv;
  } else {
    issues.push('NODE_ENV must be development, test or production');
  }
  const production = nodeEnv === 'production';

  const databaseUrl = env.DATABASE_URL ?? '';
  if (databaseUrl === '') issues.push('DATABASE_URL is required');
  else if (!/^postgres(ql)?:\/\//.test(databaseUrl)) issues.push('DATABASE_URL must be a postgresql:// URL');

  const authTestIdentityEnabled = parseBool(env, 'AUTH_TEST_IDENTITY_ENABLED', false, issues);
  if (authTestIdentityEnabled && production) {
    issues.push('AUTH_TEST_IDENTITY_ENABLED=true is not allowed when NODE_ENV=production');
  }

  let publicOrigin = env.PUBLIC_ORIGIN ?? '';
  if (publicOrigin === '') {
    if (production) issues.push('PUBLIC_ORIGIN is required in production');
    publicOrigin = 'http://127.0.0.1:3000';
  } else {
    let origin: string | null = null;
    try {
      const u = new URL(publicOrigin);
      if (u.origin === publicOrigin) origin = u.origin;
    } catch {
      origin = null;
    }
    if (origin === null) issues.push('PUBLIC_ORIGIN must be an origin such as https://example.org (no path, no trailing slash)');
    else if (production && !origin.startsWith('https://')) issues.push('PUBLIC_ORIGIN must use https in production');
  }

  const keys = env.TOKEN_ENCRYPTION_KEYS ?? '';
  if (keys === '') {
    if (production) issues.push('TOKEN_ENCRYPTION_KEYS is required in production');
  } else if (!validEncryptionKeys(keys)) {
    issues.push('TOKEN_ENCRYPTION_KEYS must look like "1:<base64 of 32 bytes>[,2:...]"');
  }

  const port = parseInt10(env, 'PORT', 3001, 1, 65535, issues);
  const sessionTtlSeconds = parseInt10(env, 'SESSION_TTL_SECONDS', 7 * 24 * 3600, 60, 90 * 24 * 3600, issues);

  if (issues.length > 0) throw new ConfigError(issues);
  return {
    nodeEnv,
    port,
    databaseUrl,
    publicOrigin,
    authTestIdentityEnabled,
    tokenEncryptionKeys: keys === '' ? null : keys,
    sessionTtlSeconds,
  };
}
