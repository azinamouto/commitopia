// PROPOSED (Sprint 4). Integer-safe balance arithmetic mirrored by the database CHECK constraints.
// The database is the final arbiter (see sql/0001_invariants.sql); this module lets the service
// reject early with a precise error and gives tests an in-memory oracle.

import type { ResourceBundle, ResourceType } from '../../../src/contracts/index';

/** Balances are PostgreSQL `integer`. Staying below this keeps `balance + delta` overflow-free. */
export const MAX_BALANCE = 2_000_000_000;

export const RESOURCES: readonly ResourceType[] = ['materials', 'coins', 'research', 'xp'];

export type LedgerPlan =
  | { ok: true; after: ResourceBundle; lines: Array<{ resource: ResourceType; delta: number; balanceAfter: number }> }
  | { ok: false; code: 'INSUFFICIENT_RESOURCES' | 'BALANCE_OVERFLOW' | 'INVALID_DELTA'; resource?: ResourceType };

/**
 * Applies a signed delta to all resources at once, all-or-nothing. A delta of 0 is omitted from lines.
 * XP is monotonic in gameplay, but the arithmetic is the same.
 */
export function planLedger(before: ResourceBundle, delta: Partial<ResourceBundle>): LedgerPlan {
  const after = { ...before };
  const lines: Array<{ resource: ResourceType; delta: number; balanceAfter: number }> = [];
  for (const resource of RESOURCES) {
    const d = delta[resource] ?? 0;
    if (!Number.isSafeInteger(d)) return { ok: false, code: 'INVALID_DELTA', resource };
    if (d === 0) continue;
    const next = before[resource] + d;
    if (next < 0) return { ok: false, code: 'INSUFFICIENT_RESOURCES', resource };
    if (next > MAX_BALANCE) return { ok: false, code: 'BALANCE_OVERFLOW', resource };
    after[resource] = next;
    lines.push({ resource, delta: d, balanceAfter: next });
  }
  return { ok: true, after, lines };
}

/** Reconciliation oracle: balance must equal the sum of all ledger line deltas. */
export function reconcile(
  balance: ResourceBundle,
  lines: ReadonlyArray<{ resource: ResourceType; delta: number }>,
): { ok: true } | { ok: false; resource: ResourceType; expected: number; actual: number } {
  const sums: ResourceBundle = { materials: 0, coins: 0, research: 0, xp: 0 };
  for (const l of lines) sums[l.resource] += l.delta;
  for (const r of RESOURCES) {
    if (sums[r] !== balance[r]) return { ok: false, resource: r, expected: sums[r], actual: balance[r] };
  }
  return { ok: true };
}
