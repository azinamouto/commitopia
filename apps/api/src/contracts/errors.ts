// PROPOSED (Sprint 4/5). Not wired into any running code.
// Stable machine-readable error codes for the /api/v1 surface. Clients branch on `code`, never on `message`.

import type { ActionFailure } from '../shared/domain-types';

/** Rule rejections already defined by the shared rule engine; the API passes them through unchanged. */
export type RuleErrorCode = ActionFailure['code'];

export type ApiErrorCode =
  | RuleErrorCode
  // Request shape / transport
  | 'VALIDATION_FAILED'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'REVISION_REQUIRED'
  // Concurrency
  | 'REVISION_CONFLICT'
  | 'COMMAND_IN_PROGRESS'
  // Authn / authz
  | 'UNAUTHENTICATED'
  | 'SESSION_EXPIRED'
  | 'CSRF_REJECTED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  // GitHub link and sync
  | 'GITHUB_NOT_LINKED'
  | 'GITHUB_REAUTH_REQUIRED'
  | 'GITHUB_STATE_MISMATCH'
  | 'GITHUB_UNAVAILABLE'
  | 'GITHUB_RATE_LIMITED'
  | 'SYNC_ALREADY_ACTIVE'
  | 'SYNC_TOO_SOON'
  // Account
  | 'CONFIRMATION_MISMATCH'
  | 'BALANCE_OVERFLOW'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    /** Human-readable; safe to show. Never contains tokens, SQL or stack traces. */
    message: string;
    /** Correlates with server logs. */
    requestId: string;
    /** Field-level problems for VALIDATION_FAILED. */
    details?: Array<{ path: string; issue: string }>;
    /** Present on REVISION_CONFLICT so the client can refetch precisely. */
    currentRevision?: number;
    /** Seconds; present on RATE_LIMITED, GITHUB_RATE_LIMITED, SYNC_TOO_SOON. */
    retryAfterSeconds?: number;
  };
}

/** Single source of truth for code -> HTTP status. */
export const ERROR_HTTP_STATUS: Record<ApiErrorCode, number> = {
  // Rule rejections: request was well-formed, state forbids it.
  INVALID_TILE: 422,
  LOCKED_TERRITORY: 422,
  INVALID_TERRAIN: 422,
  OCCUPIED: 409,
  INSUFFICIENT_RESOURCES: 422,
  LOCKED_BUILDING: 422,
  BUILDING_NOT_FOUND: 404,
  NOT_DEMOLISHABLE: 422,
  MAX_LEVEL: 422,
  STILL_CONSTRUCTING: 409,
  NOT_ROTATABLE: 422,
  MAX_EXPANSION: 422,
  LEVEL_REQUIRED: 422,
  VALIDATION_FAILED: 400,
  IDEMPOTENCY_KEY_REQUIRED: 400,
  IDEMPOTENCY_KEY_REUSED: 422,
  REVISION_REQUIRED: 400,
  REVISION_CONFLICT: 409,
  COMMAND_IN_PROGRESS: 409,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  CSRF_REJECTED: 403,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  GITHUB_NOT_LINKED: 409,
  GITHUB_REAUTH_REQUIRED: 409,
  GITHUB_STATE_MISMATCH: 400,
  GITHUB_UNAVAILABLE: 503,
  GITHUB_RATE_LIMITED: 429,
  SYNC_ALREADY_ACTIVE: 409,
  SYNC_TOO_SOON: 429,
  CONFIRMATION_MISMATCH: 400,
  BALANCE_OVERFLOW: 500,
  SERVICE_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
};
