import type {
  CityState,
  LedgerPosting,
  LedgerReconciliation,
  LedgerResult,
  ResourceBundle,
} from '../contracts';
import { LEDGER_RETAIN_ENTRIES } from './definitions';

const RESOURCE_KEYS = ['materials', 'coins', 'research', 'xp'] as const;

/** Keys already posted. Falls back to the visible ledger for saves written before `ledgerKeys`. */
export function ledgerKeysOf(state: Pick<CityState, 'ledger' | 'ledgerKeys'>): string[] {
  return state.ledgerKeys ?? state.ledger.map((e) => e.idempotencyKey);
}

/**
 * The only way balances change. Atomic: a rejected posting returns a failure code and the caller keeps
 * its previous state. A repeated key is rejected, so replays cannot grant or spend twice.
 */
export function postToLedger(state: CityState, p: LedgerPosting): LedgerResult {
  const keys = ledgerKeysOf(state);
  if (keys.includes(p.key)) return { ok: false, code: 'DUPLICATE_KEY' };

  const next: ResourceBundle = { ...state.resources };
  for (const k of RESOURCE_KEYS) {
    const d = p.delta[k] ?? 0;
    if (!Number.isSafeInteger(d)) return { ok: false, code: 'INVALID_DELTA' };
    next[k] += d;
    if (next[k] < 0) return { ok: false, code: 'INSUFFICIENT_FUNDS' };
    if (!Number.isSafeInteger(next[k])) return { ok: false, code: 'INVALID_DELTA' };
  }

  const entry = {
    id: `tx_${p.key}`,
    idempotencyKey: p.key,
    category: p.category,
    timestamp: new Date(p.nowMs).toISOString(),
    source: p.source,
    delta: p.delta,
    balanceAfter: next,
    reason: p.reason,
    ...(p.eventKey ? { eventKey: p.eventKey } : {}),
  };
  const all = [entry, ...state.ledger];
  const kept = all.slice(0, LEDGER_RETAIN_ENTRIES);
  return {
    ok: true,
    state: {
      ...state,
      resources: next,
      ledger: kept,
      ledgerKeys: [...keys, p.key],
      ledgerCompacted: (state.ledgerCompacted ?? 0) + (all.length - kept.length),
    },
  };
}

/**
 * Every retained entry must continue from the one before it and the newest must equal the live
 * balance. Compacted history is not checked; the oldest retained entry anchors the chain.
 */
export function reconcileLedger(state: Pick<CityState, 'ledger' | 'resources'>): LedgerReconciliation {
  const entries = state.ledger;
  if (entries.length === 0) return { ok: true };
  for (const k of RESOURCE_KEYS) {
    if (entries[0].balanceAfter[k] !== state.resources[k]) {
      return { ok: false, reason: `live ${k} differs from newest entry` };
    }
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    for (const k of RESOURCE_KEYS) {
      if (e.balanceAfter[k] < 0) return { ok: false, reason: `negative ${k} in ${e.idempotencyKey}` };
      const prior = entries[i + 1];
      if (prior && prior.balanceAfter[k] + (e.delta[k] ?? 0) !== e.balanceAfter[k]) {
        return { ok: false, reason: `chain broken at ${e.idempotencyKey} (${k})` };
      }
    }
  }
  return { ok: true };
}
