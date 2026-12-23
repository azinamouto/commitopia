// Runs one leased sync job end to end: credentials -> fetch -> normalize -> ledger -> outcome.
// Every failure becomes a stored, typed outcome; nothing is fabricated when GitHub is unavailable.

import { GitHubClient, GitHubError, type FetchLike } from './client';
import { applyObservations } from './ingest';
import type { Logger } from './redact';
import { normalizeSnapshot } from './normalize';
import { DEFAULT_LOOKBACK, syncWindow, type LookbackPolicy } from './policy';
import { fetchContributions } from './provider';
import type { ClaimStorePort, SyncJobStorePort, TokenVaultPort } from './ports';
import { DEFAULT_REWARD_RULES } from './rules';
import { completeJob, failJob, failJobWith, DEFAULT_LEASE_MS, renewLease, type SyncJob } from './syncJob';
import type { RewardRules } from './types';

export interface RunnerDeps {
  jobs: SyncJobStorePort;
  claims: ClaimStorePort;
  vault: TokenVaultPort;
  fetch: FetchLike;
  now?: () => Date;
  rules?: RewardRules;
  lookback?: LookbackPolicy;
  logger?: Logger;
  maxObservations?: number;
  minRateLimitRemaining?: number;
}

export type RunOutcome = 'succeeded' | 'partial' | 'requeued' | 'failed' | 'lost_lease';

/** Claims and runs the next due job. Returns null when nothing is due. */
export async function runNextJob(deps: RunnerDeps, workerId: string, leaseMs: number = DEFAULT_LEASE_MS): Promise<{ job: SyncJob; outcome: RunOutcome } | null> {
  const now = (deps.now ?? (() => new Date()))();
  const leased = await deps.jobs.claimDue(now, workerId, leaseMs);
  if (!leased) return null;
  return runLeasedJob(deps, leased);
}

export async function runLeasedJob(deps: RunnerDeps, leased: SyncJob): Promise<{ job: SyncJob; outcome: RunOutcome }> {
  const clock = deps.now ?? (() => new Date());
  const log = deps.logger;
  // Compare-and-set: a null result means another worker owns the job now. Stop without side effects.
  const store = async (next: SyncJob): Promise<SyncJob | null> => deps.jobs.update(next);
  const finish = async (next: SyncJob, outcome: RunOutcome) => {
    const saved = await store(next);
    return saved ? { job: saved, outcome } : { job: leased, outcome: 'lost_lease' as const };
  };

  // A job that died mid-run may have been exhausted by leaseJob itself.
  if (leased.status === 'failed') return finish(leased, 'failed');

  try {
    const creds = await deps.vault.getCredentials(leased.accountId);
    if (!creds) {
      return finish(failJobWith(leased, clock(), { code: 'GITHUB_NOT_LINKED', message: 'No usable GitHub link. Connect GitHub.' }, null), 'failed');
    }
    const lastOk = await deps.claims.lastSuccessfulSyncAt(leased.accountId);
    const window = syncWindow(clock(), lastOk !== null, deps.lookback ?? DEFAULT_LOOKBACK);
    const client = new GitHubClient({
      fetch: deps.fetch, token: creds.accessToken, now: clock,
      ...(deps.minRateLimitRemaining !== undefined ? { minRemaining: deps.minRateLimitRemaining } : {}),
    });
    const snapshot = await fetchContributions(client, window, deps.maxObservations !== undefined ? { maxObservations: deps.maxObservations } : {});
    if (snapshot.githubUserId !== creds.githubUserId) {
      // The token belongs to a different GitHub account than the one linked. Never reward it.
      throw new GitHubError('AUTH_FAILED', 'token identity does not match the linked account');
    }
    const renewed = await store(renewLease(leased, clock()));
    if (!renewed) return { job: leased, outcome: 'lost_lease' };

    const { observations, dropped } = normalizeSnapshot(snapshot);
    const ingest = await applyObservations(deps.claims, leased.accountId, observations, deps.rules ?? DEFAULT_REWARD_RULES);
    const stats = {
      observations: observations.length,
      rewardedUnits: ingest.rewardedUnits,
      cappedUnits: ingest.cappedUnits,
      duplicateClaims: ingest.duplicateClaims,
      revisedDownClaims: ingest.revisedDownClaims,
      droppedPrivateOrFork: dropped.privateOrFork,
      droppedOutsideWindow: dropped.outsideWindow,
      totalReward: ingest.totalReward,
      releasesAvailable: snapshot.releasesAvailable,
      rateLimitRemaining: client.rateLimit?.remaining ?? null,
      notes: snapshot.notes,
    };
    log?.info('sync finished', { jobId: leased.id, partial: snapshot.partial, rewardedUnits: ingest.rewardedUnits });
    return finish(completeJob(renewed, clock(), stats, snapshot.partial), snapshot.partial ? 'partial' : 'succeeded');
  } catch (error) {
    if (error instanceof GitHubError && error.code === 'AUTH_FAILED') {
      await deps.vault.markReauthRequired(leased.accountId);
    }
    log?.warn('sync failed', { jobId: leased.id, error });
    const next = failJob(leased, clock(), error);
    return finish(next, next.status === 'failed' ? 'failed' : 'requeued');
  }
}
