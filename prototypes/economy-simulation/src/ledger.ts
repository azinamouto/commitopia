import { applyDelta, toBundle } from './bundle.ts';
import { RESOURCE_KEYS, emptyBundle } from './types.ts';
import type { Bundle, PartialBundle } from './types.ts';

export interface LedgerEntry {
  seq: number;
  key: string;
  category: string;
  delta: Bundle;
  balanceAfter: Bundle;
}

export type LedgerResult = { ok: true } | { ok: false; code: 'DUPLICATE_KEY' | 'INSUFFICIENT_FUNDS' };

/**
 * Local model of the DT-302 ledger: every balance change is one entry with a unique idempotency key.
 * A rejected operation leaves balance and entries untouched.
 */
export class Ledger {
  balance: Bundle;
  readonly entries: LedgerEntry[] = [];
  private readonly keys = new Set<string>();
  private readonly opening: Bundle;

  constructor(opening: Bundle) {
    this.opening = { ...opening };
    this.balance = { ...opening };
  }

  has(key: string): boolean {
    return this.keys.has(key);
  }

  /** Applies a signed delta (grants positive, spends negative). */
  apply(key: string, category: string, delta: PartialBundle): LedgerResult {
    if (this.keys.has(key)) return { ok: false, code: 'DUPLICATE_KEY' };
    const next = applyDelta(this.balance, delta);
    if (!next) return { ok: false, code: 'INSUFFICIENT_FUNDS' };
    this.keys.add(key);
    this.balance = next;
    this.entries.push({ seq: this.entries.length, key, category, delta: toBundle(delta), balanceAfter: { ...next } });
    return { ok: true };
  }

  /** Sum of all deltas by category; used for income/spend reporting. */
  totalsByCategory(): Record<string, Bundle> {
    const out: Record<string, Bundle> = {};
    for (const e of this.entries) {
      const t = (out[e.category] ??= emptyBundle());
      for (const k of RESOURCE_KEYS) t[k] += e.delta[k];
    }
    return out;
  }

  /** opening + sum(deltas) must equal the live balance, and no running balance may be negative. */
  reconcile(): { ok: boolean; reason?: string } {
    const run = { ...this.opening };
    for (const e of this.entries) {
      for (const k of RESOURCE_KEYS) {
        run[k] += e.delta[k];
        if (run[k] < 0) return { ok: false, reason: `negative ${k} at seq ${e.seq}` };
        if (run[k] !== e.balanceAfter[k]) return { ok: false, reason: `balanceAfter mismatch at seq ${e.seq}` };
      }
    }
    for (const k of RESOURCE_KEYS) if (run[k] !== this.balance[k]) return { ok: false, reason: `live balance mismatch on ${k}` };
    return { ok: true };
  }
}
