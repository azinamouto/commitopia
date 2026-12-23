import { createHash } from 'node:crypto';
import { isIdempotencyKey, type Parsed } from '../contracts';
import { DomainError } from './domain-error';

export function unwrap<T>(parsed: Parsed<T>): T {
  if (!parsed.ok) throw new DomainError('VALIDATION_FAILED', 'The request is not valid.', { details: parsed.details });
  return parsed.value;
}

export function idempotencyKeyFrom(header: string | string[] | undefined): string {
  if (header === undefined || header === '') throw new DomainError('IDEMPOTENCY_KEY_REQUIRED', 'The Idempotency-Key header is required.');
  if (typeof header !== 'string' || !isIdempotencyKey(header)) {
    throw new DomainError('VALIDATION_FAILED', 'Idempotency-Key must be a UUID v4.', { details: [{ path: 'Idempotency-Key', issue: 'must be a UUID v4' }] });
  }
  return header.toLowerCase();
}

const OBJECT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Path ids are matched against a strict shape before they reach the database. */
export function objectIdParam(id: string): string {
  if (!OBJECT_ID.test(id)) throw new DomainError('BUILDING_NOT_FOUND', 'Building not found.');
  return id;
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Identifies "the same request" for idempotency: method, concrete route and canonical body. */
export function requestHash(method: string, route: string, body: unknown): string {
  return createHash('sha256').update(`${method} ${route}\n${canonical(body ?? null)}`).digest('hex');
}
