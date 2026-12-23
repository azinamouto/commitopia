// Applies observations to the authoritative ledger in chunks of at most 100 claims.
// Each chunk is one transaction under the per-account lock, so parallel syncs and city commands
// serialize. A crash between chunks is safe: the retry recomputes from the stored high-water marks.

import { grantRequestsFor, planClaims } from './policy';
import type { ClaimStorePort } from './ports';
import type { ClaimDecision, Observation, ResourceBundle, RewardRules } from './types';

export const CHUNK_SIZE = 100;

export interface IngestResult {
  decisions: ClaimDecision[];
  totalReward: ResourceBundle;
  rewardedUnits: number;
  cappedUnits: number;
  duplicateClaims: number;
  revisedDownClaims: number;
}

export async function applyObservations(
  store: ClaimStorePort,
  accountId: string,
  observations: readonly Observation[],
  rules: RewardRules,
  chunkSize: number = CHUNK_SIZE,
): Promise<IngestResult> {
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > CHUNK_SIZE) throw new RangeError('chunkSize must be 1..100');

  // Collapse duplicates and order globally so cap allocation does not depend on chunk boundaries.
  const byKey = new Map<string, Observation>();
  for (const o of observations) {
    const prev = byKey.get(o.claimKey);
    if (!prev || o.observedQuantity > prev.observedQuantity) byKey.set(o.claimKey, o);
  }
  const ordered = [...byKey.values()].sort(
    (a, b) => a.dayKey.localeCompare(b.dayKey) || a.type.localeCompare(b.type) || a.claimKey.localeCompare(b.claimKey),
  );

  const result: IngestResult = {
    decisions: [], totalReward: { materials: 0, coins: 0, research: 0, xp: 0 },
    rewardedUnits: 0, cappedUnits: 0, duplicateClaims: 0, revisedDownClaims: 0,
  };

  for (let i = 0; i < ordered.length; i += chunkSize) {
    const chunk = ordered.slice(i, i + chunkSize);
    const plan = await store.transaction(accountId, async (tx) => {
      const consumed = await tx.loadConsumed(chunk.map((o) => o.claimKey));
      const usage = await tx.loadDailyUsage([...new Set(chunk.map((o) => o.dayKey))]);
      const p = planClaims(chunk, consumed, usage, rules);
      for (const grant of grantRequestsFor(accountId, p)) await tx.grant(grant);
      await tx.recordDecisions(p.decisions, p.usageAfter, chunk);
      return p;
    });
    for (const d of plan.decisions) {
      result.decisions.push(d);
      result.rewardedUnits += d.rewardedUnits;
      result.cappedUnits += d.cappedUnits;
      if (d.status === 'duplicate') result.duplicateClaims += 1;
      if (d.revisedDown) result.revisedDownClaims += 1;
    }
    for (const k of ['materials', 'coins', 'research', 'xp'] as const) result.totalReward[k] += plan.totalReward[k];
  }
  return result;
}
