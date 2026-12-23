import { RESOURCE_KEYS, emptyBundle } from './types.ts';
import type { Bundle, PartialBundle } from './types.ts';

export function toBundle(p: PartialBundle): Bundle {
  const out = emptyBundle();
  for (const k of RESOURCE_KEYS) out[k] = p[k] ?? 0;
  return out;
}

export function addBundle(a: Bundle, b: PartialBundle): Bundle {
  const out = emptyBundle();
  for (const k of RESOURCE_KEYS) out[k] = a[k] + (b[k] ?? 0);
  return out;
}

export function canAfford(balance: Bundle, cost: PartialBundle): boolean {
  return RESOURCE_KEYS.every((k) => balance[k] >= (cost[k] ?? 0));
}

/** Returns null when any resource would go negative (no partial application). */
export function applyDelta(balance: Bundle, delta: PartialBundle): Bundle | null {
  const next = addBundle(balance, delta);
  return RESOURCE_KEYS.every((k) => next[k] >= 0 && Number.isSafeInteger(next[k])) ? next : null;
}

export function negate(p: PartialBundle): PartialBundle {
  const out: PartialBundle = {};
  for (const k of RESOURCE_KEYS) if (p[k]) out[k] = -(p[k] as number);
  return out;
}

export function bundleValue(p: PartialBundle, weights: Bundle): number {
  let v = 0;
  for (const k of RESOURCE_KEYS) v += (p[k] ?? 0) * weights[k];
  return v;
}

export function isEmpty(p: PartialBundle): boolean {
  return RESOURCE_KEYS.every((k) => !p[k]);
}

/** Integer pct scaling, round half up. Matches Math.round for the production positive-value cases. */
export function pctOf(value: number, pct: number): number {
  return Math.floor((value * pct + 50) / 100);
}

export function scaleBundlePct(p: PartialBundle, pct: number): PartialBundle {
  const out: PartialBundle = {};
  for (const k of RESOURCE_KEYS) {
    const v = pctOf(p[k] ?? 0, pct);
    if (v > 0) out[k] = v;
  }
  return out;
}
