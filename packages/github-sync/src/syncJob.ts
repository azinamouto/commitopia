// Sync job state machine. Pure transitions; persistence goes through SyncJobStorePort.
//
//   queued --lease--> running --ok--> succeeded | partial
//      ^                 |--rate limit (no attempt counted)--> queued @ retryAt
//      |                 |--5xx / network / bad response--> queued @ backoff, failed after 5 attempts
//      |                 |--auth failure / not linked--> failed (terminal until the user reconnects)
//      +--lease expired--+
//
// One active job per account is enforced by the store (unique index); requestSync coalesces onto it.

import type { SyncJobStorePort, SyncFailure } from './ports';
import type { FailureCode, ResourceBundle } from './types';
import { GitHubError } from './client';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'partial' | 'failed';
export type JobTrigger = 'manual' | 'scheduled';

export interface SyncStats {
  observations: number;
  rewardedUnits: number;
  cappedUnits: number;
  duplicateClaims: number;
  revisedDownClaims: number;
  droppedPrivateOrFork: number;
  droppedOutsideWindow: number;
  totalReward: ResourceBundle;
  releasesAvailable: boolean;
  rateLimitRemaining: number | null;
  notes: string[];
}

export interface SyncJob {
  id: string;
  accountId: string;
  status: JobStatus;
  /** Compare-and-set counter; bumped by every stored update. */
  version: number;
  trigger: JobTrigger;
  /** Failed attempts so far (rate limits do not count). */
  attempts: number;
  /** ISO timestamps keep the row trivially serializable. */
  nextRunAt: string;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  /** Extra requests folded into this job while it was active. */
  coalesced: number;
  failure: SyncFailure | null;
  /** Visible, recoverable condition for the UI (e.g. wait until this time). */
  retryAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  stats: SyncStats | null;
}

export const MAX_ATTEMPTS = 5;
/** Delay after the n-th failed attempt: 30 s, 2 min, 10 min, 1 h. The 5th failure ends the job. */
export const BACKOFF_MS: readonly number[] = [30_000, 120_000, 600_000, 3_600_000];
export const DEFAULT_LEASE_MS = 5 * 60_000;
export const MANUAL_COOLDOWN_MS = 5 * 60_000;

const iso = (d: Date) => d.toISOString();

export function newJob(id: string, accountId: string, trigger: JobTrigger, now: Date): SyncJob {
  return {
    id, accountId, status: 'queued', version: 0, trigger, attempts: 0, nextRunAt: iso(now),
    leaseOwner: null, leaseExpiresAt: null, coalesced: 0, failure: null, retryAt: null,
    createdAt: iso(now), startedAt: null, finishedAt: null, stats: null,
  };
}

export function isActive(job: SyncJob): boolean {
  return job.status === 'queued' || job.status === 'running';
}

/** queued (due) or running (expired lease) -> running. Used by stores in claimDue. */
export function leaseJob(job: SyncJob, owner: string, now: Date, leaseMs: number = DEFAULT_LEASE_MS): SyncJob | null {
  if (job.status === 'queued' && new Date(job.nextRunAt) <= now) {
    return { ...job, status: 'running', leaseOwner: owner, leaseExpiresAt: iso(new Date(now.getTime() + leaseMs)), startedAt: job.startedAt ?? iso(now), retryAt: null };
  }
  if (job.status === 'running' && job.leaseExpiresAt !== null && new Date(job.leaseExpiresAt) <= now) {
    // The previous worker died or stalled. Count it as an attempt so a poison job cannot loop forever.
    const attempts = job.attempts + 1;
    if (attempts >= MAX_ATTEMPTS) {
      return failed(job, now, { code: 'SYNC_INTERNAL_ERROR', message: 'worker lease expired repeatedly' }, attempts);
    }
    return { ...job, attempts, leaseOwner: owner, leaseExpiresAt: iso(new Date(now.getTime() + leaseMs)) };
  }
  return null;
}

export function renewLease(job: SyncJob, now: Date, leaseMs: number = DEFAULT_LEASE_MS): SyncJob {
  return { ...job, leaseExpiresAt: iso(new Date(now.getTime() + leaseMs)) };
}

export function completeJob(job: SyncJob, now: Date, stats: SyncStats, partial: boolean): SyncJob {
  return {
    ...job, status: partial ? 'partial' : 'succeeded', leaseOwner: null, leaseExpiresAt: null,
    failure: null, retryAt: null, finishedAt: iso(now), stats,
  };
}

function failed(job: SyncJob, now: Date, failure: SyncFailure, attempts = job.attempts): SyncJob {
  return {
    ...job, status: 'failed', attempts, leaseOwner: null, leaseExpiresAt: null, failure, retryAt: null, finishedAt: iso(now),
  };
}

export function failureFromError(error: unknown): { failure: SyncFailure; retryAt: Date | null } {
  if (error instanceof GitHubError) {
    switch (error.code) {
      case 'AUTH_FAILED':
        return { failure: { code: 'GITHUB_REAUTH_REQUIRED', message: 'GitHub rejected the stored authorization. Reconnect GitHub.' }, retryAt: null };
      case 'RATE_LIMITED':
        return { failure: { code: 'GITHUB_RATE_LIMITED', message: 'GitHub rate limit reached. Sync resumes automatically.' }, retryAt: error.retryAt };
      case 'UNAVAILABLE':
        return { failure: { code: 'GITHUB_UNAVAILABLE', message: 'GitHub is unavailable. Sync will retry.' }, retryAt: null };
      case 'BAD_RESPONSE':
        return { failure: { code: 'GITHUB_BAD_RESPONSE', message: 'GitHub returned data in an unexpected shape.' }, retryAt: null };
    }
  }
  // Never put raw error text here: it may carry SQL, URLs or secrets.
  return { failure: { code: 'SYNC_INTERNAL_ERROR', message: 'Internal error during sync. Sync will retry.' }, retryAt: null };
}

const TERMINAL: ReadonlySet<FailureCode> = new Set<FailureCode>(['GITHUB_REAUTH_REQUIRED', 'GITHUB_NOT_LINKED']);

export function failJob(job: SyncJob, now: Date, error: unknown): SyncJob {
  const { failure, retryAt } = failureFromError(error);
  return failJobWith(job, now, failure, retryAt);
}

export function failJobWith(job: SyncJob, now: Date, failure: SyncFailure, retryAt: Date | null): SyncJob {
  if (TERMINAL.has(failure.code)) return failed(job, now, failure);
  if (failure.code === 'GITHUB_RATE_LIMITED') {
    const at = retryAt && retryAt > now ? retryAt : new Date(now.getTime() + 60_000);
    return { ...job, status: 'queued', leaseOwner: null, leaseExpiresAt: null, failure, retryAt: iso(at), nextRunAt: iso(at) };
  }
  const attempts = job.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) return failed(job, now, failure, attempts);
  const at = new Date(now.getTime() + (BACKOFF_MS[attempts - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1] ?? 3_600_000));
  return { ...job, status: 'queued', attempts, leaseOwner: null, leaseExpiresAt: null, failure, retryAt: iso(at), nextRunAt: iso(at) };
}

// ---------- request / coalesce ----------

export interface RequestResult {
  job: SyncJob;
  /** False when the request was folded into an active job or cooled down. */
  created: boolean;
  reason: 'created' | 'coalesced' | 'cooldown';
}

export interface RequestOptions {
  trigger: JobTrigger;
  now: Date;
  newId: () => string;
  manualCooldownMs?: number;
}

/**
 * Idempotent enqueue: concurrent calls converge on one active job per account. The store's unique
 * constraint is the arbiter; a lost race re-reads and coalesces.
 */
export async function requestSync(store: SyncJobStorePort, accountId: string, options: RequestOptions): Promise<RequestResult> {
  const { trigger, now } = options;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const active = await store.findActive(accountId);
    if (active) {
      // The counter is informational. A stale version (another request or the worker updated the row
      // first) must not fail the request: the active job is the answer either way.
      const bumped = await store.update({ ...active, coalesced: active.coalesced + 1 });
      return { job: bumped ?? active, created: false, reason: 'coalesced' };
    }
    if (trigger === 'manual') {
      const last = await store.latest(accountId);
      const cooldown = options.manualCooldownMs ?? MANUAL_COOLDOWN_MS;
      if (last?.finishedAt && last.status !== 'failed' && now.getTime() - new Date(last.finishedAt).getTime() < cooldown) {
        return { job: last, created: false, reason: 'cooldown' };
      }
    }
    const job = newJob(options.newId(), accountId, trigger, now);
    if (await store.insert(job)) return { job, created: true, reason: 'created' };
    // Lost the race to another request: loop and coalesce onto the winner.
  }
  throw new Error('could not enqueue sync after repeated conflicts');
}
