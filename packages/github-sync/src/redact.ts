// Token-redacting logger. Secrets are removed by key name AND by value pattern, so a token that
// ends up inside an error message or a URL is still masked.

export const REDACTED = '[REDACTED]';

// GitHub token formats: ghp_/gho_/ghu_/ghs_/ghr_ + base62, and fine-grained github_pat_.
const TOKEN_PATTERNS: readonly RegExp[] = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /([?&](?:access_token|refresh_token|client_secret|code|state|code_verifier)=)[^&\s"']+/gi,
];

const SENSITIVE_KEY = /token|secret|authorization|cookie|password|verifier|code_challenge|^code$|^state$|credential|set-cookie|private[_-]?key/i;

export function redactString(s: string): string {
  let out = s;
  for (const re of TOKEN_PATTERNS) {
    out = out.replace(re, (m, g1?: string) => (typeof g1 === 'string' && /^[?&]/.test(g1) ? `${g1}${REDACTED}` : REDACTED));
  }
  return out;
}

export function redact(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === 'string') return redactString(value);
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? '[Function]' : value;
  if (depth > 6) return '[Truncated]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  if (value instanceof Error) {
    // Message only: no stack (paths), no `cause` (may hold the raw upstream error).
    return { name: value.name, message: redactString(value.message) };
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = SENSITIVE_KEY.test(k) && v !== null && v !== undefined ? REDACTED : redact(v, depth + 1, seen);
  }
  return out;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export interface LogRecord {
  level: LogLevel;
  message: string;
  fields: Record<string, unknown>;
}
export interface Logger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

/** Every record passes through `redact` before it reaches the sink. */
export function createRedactingLogger(sink: (record: LogRecord) => void): Logger {
  const emit = (level: LogLevel) => (message: string, fields: Record<string, unknown> = {}) => {
    sink({ level, message: redactString(message), fields: redact(fields) as Record<string, unknown> });
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}
