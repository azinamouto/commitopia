import { bundleValue, pctOf, scaleBundlePct, toBundle } from './bundle.ts';
import { RESOURCE_KEYS, emptyBundle } from './types.ts';
import type { Bundle, ContributionType, EconomyConfig, RewardedType } from './types.ts';

export interface ContributionEvent {
  /** Stable provider-side key. Replays carry the same key. */
  key: string;
  type: ContributionType;
  /** Day the activity happened on (integer day index, UTC day in production). */
  day: number;
}

export type EventStatus =
  | 'rewarded'
  | 'duplicate'
  | 'replay_of_capped'
  | 'capped'
  | 'expired'
  | 'future'
  | 'rejected_type';

export interface ContribState {
  /** Keys that can never be rewarded again: rewarded AND capped events. */
  consumed: Set<string>;
  /** Subset of consumed that earned nothing because a cap applied. */
  cappedKeys: Set<string>;
  dayCounts: Map<number, Map<string, number>>;
  dayValue: Map<number, number>;
  /** Days that already received the active-day bonus. */
  bonusDays: Set<number>;
}

export interface GrantLine {
  key: string;
  category: 'contribution' | 'active_day_bonus';
  day: number;
  reward: Bundle;
}

export interface IngestResult {
  counts: Record<EventStatus, number>;
  grants: GrantLine[];
}

export function newContribState(): ContribState {
  return {
    consumed: new Set(),
    cappedKeys: new Set(),
    dayCounts: new Map(),
    dayValue: new Map(),
    bonusDays: new Set(),
  };
}

export function emptyCounts(): Record<EventStatus, number> {
  return { rewarded: 0, duplicate: 0, replay_of_capped: 0, capped: 0, expired: 0, future: 0, rejected_type: 0 };
}

/** Multiplier pct for the n-th (1-based) event of a type in one day, or null when past the hard cap. */
export function tierPct(tiers: { upTo: number; pct: number }[], n: number): number | null {
  for (const t of tiers) if (n <= t.upTo) return t.pct;
  return null;
}

export function hardCap(cfg: EconomyConfig, type: RewardedType): number {
  const tiers = cfg.rewards[type].tiers;
  return tiers[tiers.length - 1].upTo;
}

/** Highest total one day can pay out under per-type caps (before the daily value budget). */
export function theoreticalMaxDay(cfg: EconomyConfig): Bundle {
  const total = emptyBundle();
  for (const type of Object.keys(cfg.rewards) as RewardedType[]) {
    const rule = cfg.rewards[type];
    for (let n = 1; n <= hardCap(cfg, type); n++) {
      const r = scaleBundlePct(rule.base, tierPct(rule.tiers, n) ?? 0);
      for (const k of RESOURCE_KEYS) total[k] += r[k] ?? 0;
    }
  }
  for (const k of RESOURCE_KEYS) total[k] += pctOf(cfg.activeDay.base[k], cfg.activeDay.maxScalePct);
  return total;
}

function bonusFor(cfg: EconomyConfig, st: ContribState, day: number): Bundle {
  let recent = 0;
  for (let d = day - 6; d < day; d++) if (st.bonusDays.has(d)) recent++;
  const pct = Math.min(cfg.activeDay.maxScalePct, 100 + recent * cfg.activeDay.scalePctPerExtraActiveDay);
  return toBundle(scaleBundlePct(cfg.activeDay.base, pct));
}

/**
 * Server-side ingestion. Approved rule: an event that hits a cap is CONSUMED. Its key is stored,
 * it earns 0, and no later sync, day or batch can reward it.
 * Caps are charged to the event's own day, not the day it was received.
 */
export function ingest(
  cfg: EconomyConfig,
  st: ContribState,
  events: readonly ContributionEvent[],
  receivedDay: number,
): IngestResult {
  const counts = emptyCounts();
  const grants: GrantLine[] = [];
  const touchedDays = new Set<number>();

  for (const ev of events) {
    if (st.consumed.has(ev.key)) {
      if (st.cappedKeys.has(ev.key)) counts.replay_of_capped++;
      else counts.duplicate++;
      continue;
    }
    if (cfg.ingestion.backfillWindowDays !== null && receivedDay - ev.day > cfg.ingestion.backfillWindowDays) {
      counts.expired++;
      continue;
    }
    if (ev.day - receivedDay > cfg.ingestion.maxFutureSkewDays) {
      counts.future++;
      continue;
    }

    if (ev.type === 'active_day_bonus') {
      // Derived mode: clients cannot claim the bonus at all.
      if (cfg.activeDay.mode === 'derived') {
        counts.rejected_type++;
        continue;
      }
      const used = st.dayCounts.get(ev.day)?.get('active_day_bonus') ?? 0;
      st.consumed.add(ev.key);
      if (used >= 1) {
        st.cappedKeys.add(ev.key);
        counts.capped++;
        continue;
      }
      const m = st.dayCounts.get(ev.day) ?? new Map<string, number>();
      m.set('active_day_bonus', 1);
      st.dayCounts.set(ev.day, m);
      st.bonusDays.add(ev.day);
      grants.push({ key: `contrib:${ev.key}`, category: 'active_day_bonus', day: ev.day, reward: toBundle(cfg.activeDay.base) });
      counts.rewarded++;
      continue;
    }

    const rule = cfg.rewards[ev.type];
    const dayMap = st.dayCounts.get(ev.day) ?? new Map<string, number>();
    const used = dayMap.get(ev.type) ?? 0;
    const pct = tierPct(rule.tiers, used + 1);
    const reward = pct === null ? null : scaleBundlePct(rule.base, pct);
    const value = reward ? bundleValue(reward, cfg.valueWeights) : 0;
    const dayValue = st.dayValue.get(ev.day) ?? 0;
    const overBudget = cfg.dailyValueBudget !== null && dayValue + value > cfg.dailyValueBudget;

    st.consumed.add(ev.key);
    if (reward === null || overBudget) {
      st.cappedKeys.add(ev.key);
      counts.capped++;
      continue;
    }
    dayMap.set(ev.type, used + 1);
    st.dayCounts.set(ev.day, dayMap);
    st.dayValue.set(ev.day, dayValue + value);
    touchedDays.add(ev.day);
    grants.push({ key: `contrib:${ev.key}`, category: 'contribution', day: ev.day, reward: toBundle(reward) });
    counts.rewarded++;
  }

  if (cfg.activeDay.mode === 'derived') {
    for (const day of [...touchedDays].sort((a, b) => a - b)) {
      if (st.bonusDays.has(day) || (st.dayValue.get(day) ?? 0) < cfg.activeDay.minDayValue) continue;
      st.bonusDays.add(day);
      grants.push({ key: `active_day:${day}`, category: 'active_day_bonus', day, reward: bonusFor(cfg, st, day) });
    }
  }
  return { counts, grants };
}

