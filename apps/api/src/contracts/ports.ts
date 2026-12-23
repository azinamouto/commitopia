// Module hooks shared between streams. Typed interfaces only: this file imports no Nest, Prisma or
// GitHub code. Stream S4 (api-persistence) implements LedgerGrantPort and TreasuryPort. Stream S5
// (github) implements ContributionClaimIngestionPort in apps/api/src/modules/github/** and calls
// LedgerGrantPort from inside it.
//
// Trust model: nothing reachable from an HTTP controller may call LedgerGrantPort.grant. The
// allow-list below is enforced at runtime by LedgerService and at build time by an architecture
// test (apps/api/src/architecture.test.ts) that scans import sites.

import type { ResourceBundle } from '../shared/domain-types';
import type { ClaimDecision, Observation } from './claims';

/** DI tokens (Nest providers are registered under these). */
export const LEDGER_GRANT_PORT = Symbol('LEDGER_GRANT_PORT');
export const TREASURY_PORT = Symbol('TREASURY_PORT');
export const CONTRIBUTION_CLAIM_INGESTION_PORT = Symbol('CONTRIBUTION_CLAIM_INGESTION_PORT');
export const TRANSACTION_PORT = Symbol('TRANSACTION_PORT');

// ------------------------------------------------------------------ transactions

/**
 * Proof that the caller holds the city row lock (`SELECT ... FOR UPDATE`) inside an open database
 * transaction. The concrete object is created only by TransactionPort and is opaque to callers.
 */
export interface LockedCityTx {
  readonly cityId: string;
  /** City revision at the moment the lock was taken. */
  readonly revision: number;
}

export interface TransactionPort {
  /**
   * Runs `fn` in one database transaction holding the lock on `cityId`. Lock order rule: city row
   * first, then child rows. A thrown error rolls everything back.
   */
  runLocked<T>(cityId: string, fn: (tx: LockedCityTx) => Promise<T>): Promise<T>;
}

// ------------------------------------------------------------------ ledger

export type TrustedGrantCaller = 'contributions' | 'level-rewards' | 'city-creation';
export type TrustedGrantKind = 'CONTRIBUTION_REWARD' | 'LEVEL_REWARD' | 'STARTER_GRANT';

/**
 * Key formats (unique per city in the database):
 *   claim:<eventId>:<consumedQuantity>   level:<cityId>:<level>   starter:<cityId>
 */
export interface TrustedGrantRequest {
  kind: TrustedGrantKind;
  idempotencyKey: string;
  reason: string;
  /** Strictly non-negative integers; at least one positive. */
  delta: Partial<ResourceBundle>;
  /** Set for contribution rewards so the player can see why they were paid. */
  contribution?: { eventId: string; rewardedUnits: number };
}

export type GrantFailureCode = 'BALANCE_OVERFLOW' | 'INVALID_DELTA' | 'UNTRUSTED_CALLER' | 'IDEMPOTENCY_CONFLICT' | 'UNKNOWN_CITY';

export type GrantResult =
  | { ok: true; replayed: boolean; entryId: string; balances: ResourceBundle; cityRevision: number }
  | { ok: false; code: GrantFailureCode };

export interface LedgerGrantPort {
  /**
   * Trusted internal path only. Atomic with the caller's transaction (`tx`). Replaying the same
   * `idempotencyKey` with the same delta returns `replayed: true` and writes nothing; a different
   * delta under the same key is `IDEMPOTENCY_CONFLICT`. Never clamps: overflow is rejected.
   */
  grant(caller: TrustedGrantCaller, tx: LockedCityTx, request: TrustedGrantRequest): Promise<GrantResult>;
}

// ------------------------------------------------------------------ treasury

export interface TreasuryTransferRequest {
  /** Client-or-service chosen key; one transfer per key. */
  idempotencyKey: string;
  fromCityId: string;
  toCityId: string;
  /** Positive integers. `xp` is not transferable. */
  amount: Partial<Omit<ResourceBundle, 'xp'>>;
  reason: string;
}

export type TreasuryTransferResult =
  | { ok: true; replayed: boolean; transferId: string; fromBalances: ResourceBundle; toBalances: ResourceBundle }
  | { ok: false; code: 'INSUFFICIENT_RESOURCES' | 'BALANCE_OVERFLOW' | 'INVALID_DELTA' | 'SAME_CITY' | 'UNKNOWN_CITY' | 'IDEMPOTENCY_CONFLICT' };

export interface TreasuryPort {
  /**
   * Debits one city and credits another in a single transaction. Both city rows are locked in
   * ascending id order, so two opposite transfers cannot deadlock. Authorization (who may move
   * money out of which treasury) is the caller's job and is not decided here.
   */
  transfer(request: TreasuryTransferRequest): Promise<TreasuryTransferResult>;
}

// ------------------------------------------------------------------ contribution claims

export interface ClaimObservationInput extends Observation {
  source: 'GITHUB_EVENT' | 'GITHUB_CALENDAR';
  granularity: 'ITEM' | 'AGGREGATE_REPO_DAY' | 'AGGREGATE_DAY';
  occurredAt: string;
  repositoryId?: number;
  /** owner/name, public repositories only. */
  repositoryName?: string;
  /** Generated text; never a title, message or SHA. */
  summary: string;
}

export interface ClaimIngestionInput {
  userId: string;
  /** GitHub databaseId. Uniqueness is (githubUserId, claimKey), so relinking cannot re-earn. */
  githubUserId: bigint;
  syncId: string | null;
  observations: readonly ClaimObservationInput[];
}

export interface ClaimIngestionResult {
  decisions: ClaimDecision[];
  totalReward: ResourceBundle;
  ledgerEntryIds: string[];
}

export interface ContributionClaimIngestionPort {
  /**
   * Implemented by S5. Required behavior (acceptance AC-504.x):
   *  - run inside TransactionPort.runLocked so caps and high-water marks are read under the lock;
   *  - plan with planClaims(), persist ContributionEvent + DailyContributionUsage, then call
   *    LedgerGrantPort.grant('contributions', tx, ...) with key `claim:<eventId>:<consumedQuantity>`;
   *  - capped units are consumed permanently (consumedQuantity advances); counts are never clawed back;
   *  - calendar observations may only be ACTIVE_DAY_BONUS (database CHECK backs this up).
   */
  ingest(input: ClaimIngestionInput): Promise<ClaimIngestionResult>;
}
