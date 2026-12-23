// Ports the S4 API (PostgreSQL, Prisma, ledger) implements. The package never imports a database,
// a framework or a secret store. Contracts are stated so an implementation cannot violate them by accident.

import type {
  ClaimDecision,
  ConsumedByKey,
  DailyUsage,
  FailureCode,
  LedgerGrantRequest,
  Observation,
} from './types';
import type { SyncJob } from './syncJob';

export interface LedgerGrantResult {
  /** `duplicate`: the idempotency key already exists; nothing was added. */
  status: 'granted' | 'duplicate';
  ledgerEntryId: string;
}

/**
 * Authoritative ledger write. Must run inside the same database transaction as the claim
 * bookkeeping (`ClaimTx.grant`). The unique `idempotencyKey` is the last line of defense:
 * a repeated key returns `duplicate` and changes no balance.
 */
export interface LedgerGrantPort {
  grant(request: LedgerGrantRequest): Promise<LedgerGrantResult>;
}

/** One open transaction holding the per-account lock (in PostgreSQL: the City row `FOR UPDATE`). */
export interface ClaimTx extends LedgerGrantPort {
  /** Stored high-water marks for the given claim keys. Missing keys are 0. */
  loadConsumed(claimKeys: readonly string[]): Promise<Map<string, number>>;
  /** Rewarded units already counted toward each day's caps. */
  loadDailyUsage(dayKeys: readonly string[]): Promise<DailyUsage>;
  /**
   * Upserts claim rows (observed = max(old, new); consumed never decreases) and daily usage.
   * `observations` carry provenance (source, granularity, generated summary) for the explain view.
   */
  recordDecisions(decisions: readonly ClaimDecision[], usageAfter: DailyUsage, observations: readonly Observation[]): Promise<void>;
}

export interface ClaimStorePort {
  /**
   * Runs `fn` in one transaction while holding an exclusive lock on the account, serializing
   * parallel syncs and city commands. Commit on resolve, roll back on reject.
   */
  transaction<T>(accountId: string, fn: (tx: ClaimTx) => Promise<T>): Promise<T>;
  /** Finish time of the last successful (or partial) sync, or null for a first sync. */
  lastSuccessfulSyncAt(accountId: string): Promise<Date | null>;
}

export interface GitHubCredentials {
  accessToken: string;
  /** GitHub numeric user id (stable identity). */
  githubUserId: number;
  /** Current login; may change, refreshed by sync. */
  login: string;
  grantedScopes: readonly string[];
}

/** Tokens are encrypted at rest and only ever decrypted inside the server process. */
export interface TokenVaultPort {
  /**
   * Returns a currently valid access token, refreshing under a lock when it expires within 5 minutes.
   * Returns null when the account is unlinked or needs re-authorization.
   */
  getCredentials(accountId: string): Promise<GitHubCredentials | null>;
  /** Called when GitHub rejects the token (401, revoked grant, bad refresh token). */
  markReauthRequired(accountId: string): Promise<void>;
}

/**
 * Durable job rows. The store must enforce ONE active (queued or running) job per account, for
 * example a partial unique index, and `update` must be a compare-and-set on `version`.
 */
export interface SyncJobStorePort {
  findActive(accountId: string): Promise<SyncJob | null>;
  /** Returns false when an active job already exists for the account (unique violation). */
  insert(job: SyncJob): Promise<boolean>;
  /** Compare-and-set on `version`; returns the stored job or null when the version is stale. */
  update(job: SyncJob): Promise<SyncJob | null>;
  /**
   * Atomically picks one due job and returns it already `running` with a lease (use `leaseJob`):
   * a queued job whose nextRunAt <= now, or a running job whose lease expired (a dead worker).
   * In PostgreSQL: FOR UPDATE SKIP LOCKED.
   */
  claimDue(now: Date, owner: string, leaseMs: number): Promise<SyncJob | null>;
  latest(accountId: string): Promise<SyncJob | null>;
}

/** Single-use OAuth flow records. `take` must find and delete atomically. */
export interface AuthFlowStorePort {
  save(flow: AuthFlowRecord): Promise<void>;
  take(stateHash: string): Promise<AuthFlowRecord | null>;
}

export interface AuthFlowRecord {
  stateHash: string;
  /** PKCE verifier. Store encrypted; never log. */
  codeVerifier: string;
  /** Hash of the browser-binding cookie value, so a callback from another browser is rejected. */
  bindingHash: string;
  includePrivateCounts: boolean;
  returnTo: string;
  expiresAt: number;
}

export type SyncFailure = { code: FailureCode; message: string };
