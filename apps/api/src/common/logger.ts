import type { LoggerService } from '@nestjs/common';

export const LOG_SINK = Symbol('LOG_SINK');
export type LogSink = (line: string) => void;

const SENSITIVE_KEY = /token|cookie|authorization|secret|password|csrf|session|key|hash|credential/i;

/** Redacts values under sensitive keys, recursively. Logs only carry controlled fields, this is the safety net. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[depth]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE_KEY.test(k) ? '[redacted]' : redact(v, depth + 1);
    return out;
  }
  return value;
}

/** One JSON object per line. No request bodies, headers or cookies are ever passed in. */
export class StructuredLogger implements LoggerService {
  constructor(private readonly sink: LogSink = (l) => process.stdout.write(`${l}\n`)) {}

  private write(level: string, message: unknown, fields?: Record<string, unknown>): void {
    const line = { level, time: new Date().toISOString(), msg: typeof message === 'string' ? message : String(message), ...(fields ? (redact(fields) as object) : {}) };
    this.sink(JSON.stringify(line));
  }

  /** Structured entry point used by the access log and the exception filter. */
  event(level: 'info' | 'warn' | 'error', message: string, fields?: Record<string, unknown>): void {
    this.write(level, message, fields);
  }

  log(message: unknown): void {
    this.write('info', message);
  }
  error(message: unknown): void {
    this.write('error', message);
  }
  warn(message: unknown): void {
    this.write('warn', message);
  }
  debug(): void {}
  verbose(): void {}
}
