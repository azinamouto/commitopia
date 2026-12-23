// Reward policy: pure functions from observations + stored high-water marks to ledger-grant requests.
//
// Decisions (see docs/progress/s5.md):
//  - Day = UTC day of GitHub's timestamp. Lookback: 30 days on the first sync, 14 days rolling (D-6).
//  - Capped units are consumed permanently: they advance the high-water mark and are never re-offered.
//  - Revised counts are non-punitive: an upward revision pays only the difference, a downward one
//    pays nothing and never claws back.
//  - The active-day bonus is derived here from verified activity (itemized public activity, or the
//    GitHub calendar for days with no itemized activity). Exactly one bonus key exists per day, so
//    a day that has events is never also rewarded from the calendar aggregate.

import { addUtcDays, claimKey, isValidDayKey, utcDayKey } from './keys';
import {
  RESOURCE_KEYS,
  type ClaimDecision,
  type ClaimPlan,
  type ConsumedByKey,
  type ContributionType,
  type DailyUsage,
  type LedgerGrantRequest,
  type Observation,
  type ResourceBundle,
  type RewardRule,
  type RewardRules,
} from './types';

// ---------- Window ----------

export interface LookbackPolicy {
  firstSyncDays: number;
  /** Window for every later sync. Overlap is safe because claims are idempotent. */
  rollingDays: number;
}
export const DEFAULT_LOOKBACK: LookbackPolicy = { firstSyncDays: 30, rollingDays: 14 };
/** One contributionsCollection call spans at most a year; we stay far below it so queries stay bounded. */
export const MAX_LOOKBACK_DAYS = 90;

export interface SyncWindow {
  /** Start of a UTC day. */
  from: string;
  to: string;
  fromDayKey: string;
  toDayKey: string;
}

export function syncWindow(now: Date, hasPreviousSuccess: boolean, policy: LookbackPolicy = DEFAULT_LOOKBACK): SyncWindow {
  const days = hasPreviousSuccess ? policy.rollingDays : policy.firstSyncDays;
  if (!Number.isInteger(days) || days < 1 || days > MAX_LOOKBACK_DAYS) {
    throw new RangeError(`lookback days must be an integer in [1, ${MAX_LOOKBACK_DAYS}]`);
  }
  const toDayKey = utcDayKey(now.toISOString());
  const fromDayKey = addUtcDays(toDayKey, -days);
  return { from: `${fromDayKey}T00:00:00.000Z`, to: now.toISOString(), fromDayKey, toDayKey };
}

/** Drops observations outside the window; future-dated claims are never rewarded. */
export function withinWindow(observations: readonly Observation[], window: SyncWindow): Observation[] {
  return observations.filter((o) => o.dayKey >= window.fromDayKey && o.dayKey <= window.toDayKey);
}

// ---------- Active-day derivation ----------

export interface CalendarDay {
  dayKey: string;
  count: number;
}

/**
 * One `active_day_bonus` observation per qualifying UTC day.
 * Basis "events": the day has at least one itemized, public observation. Calendar data is ignored.
 * Basis "calendar": no itemized observation that day, but GitHub's calendar shows contributions
 * (for example private-only activity when the user opted into `read:user`).
 */
export function deriveActiveDays(
  itemized: readonly Observation[],
  calendar: readonly CalendarDay[],
  window: SyncWindow,
): Observation[] {
  const eventDays = new Set<string>();
  for (const o of itemized) {
    if (o.type !== 'active_day_bonus' && o.observedQuantity > 0) eventDays.add(o.dayKey);
  }
  const out = new Map<string, Observation>();
  for (const day of eventDays) {
    out.set(day, activeDay(day, 'github_event'));
  }
  for (const c of calendar) {
    if (c.count < 1 || out.has(c.dayKey) || !isValidDayKey(c.dayKey)) continue;
    if (c.dayKey < window.fromDayKey || c.dayKey > window.toDayKey) continue;
    out.set(c.dayKey, activeDay(c.dayKey, 'github_calendar'));
  }
  return [...out.values()];
}

function activeDay(dayKey: string, source: Observation['source']): Observation {
  return {
    claimKey: claimKey.activeDay(dayKey),
    type: 'active_day_bonus',
    dayKey,
    observedQuantity: 1,
    source,
    granularity: 'aggregate_day',
    summary: source === 'github_event' ? 'Active day (public contributions)' : 'Active day (GitHub contribution calendar)',
  };
}

// ---------- Planning ----------

/**
 * Reward for one unit given how many units of the type were already rewarded that day.
 * Same arithmetic as the client rule engine: soft cap switches to the diminished multiplier,
 * hard cap pays nothing, each resource is rounded per unit.
 */
export function rewardForUnit(rule: RewardRule, alreadyRewardedToday: number): Partial<ResourceBundle> | null {
  if (alreadyRewardedToday >= rule.hardCapPerDay) return null;
  const multiplier = alreadyRewardedToday >= rule.softCapPerDay ? rule.diminishedMultiplier : 1;
  const out: Partial<ResourceBundle> = {};
  for (const key of RESOURCE_KEYS) {
    const base = rule.baseReward[key] ?? 0;
    if (base > 0) {
      const v = Math.round(base * multiplier);
      if (v > 0) out[key] = v;
    }
  }
  return out;
}

/**
 * Deterministic: observations are processed in (dayKey, type, claimKey) order so two workers
 * planning the same input allocate caps identically. Callers must run it inside the account lock
 * so `consumed` and `usage` are current.
 */
export function planClaims(
  observations: readonly Observation[],
  consumed: ConsumedByKey,
  usage: DailyUsage,
  rules: RewardRules,
): ClaimPlan {
  const usageAfter: Record<string, Partial<Record<ContributionType, number>>> = {};
  for (const [day, byType] of Object.entries(usage)) usageAfter[day] = { ...byType };

  const total: ResourceBundle = { materials: 0, coins: 0, research: 0, xp: 0 };
  const decisions: ClaimDecision[] = [];

  // Duplicates inside one batch collapse to the highest observed quantity.
  const merged = new Map<string, Observation>();
  for (const o of observations) {
    if (!Number.isInteger(o.observedQuantity) || o.observedQuantity < 0) {
      throw new RangeError(`observedQuantity must be a non-negative integer (${o.claimKey})`);
    }
    const prev = merged.get(o.claimKey);
    if (!prev || o.observedQuantity > prev.observedQuantity) merged.set(o.claimKey, o);
  }

  const ordered = [...merged.values()].sort(
    (a, b) => a.dayKey.localeCompare(b.dayKey) || a.type.localeCompare(b.type) || a.claimKey.localeCompare(b.claimKey),
  );

  for (const o of ordered) {
    const highWater = consumed.get(o.claimKey) ?? 0;
    const newUnits = Math.max(0, o.observedQuantity - highWater);
    const base = {
      claimKey: o.claimKey, type: o.type, dayKey: o.dayKey, source: o.source,
      granularity: o.granularity, summary: o.summary, observedQuantity: o.observedQuantity,
    };
    if (newUnits === 0) {
      decisions.push({
        ...base, newUnits: 0, rewardedUnits: 0, cappedUnits: 0, reward: {},
        consumedQuantity: highWater, status: 'duplicate', revisedDown: o.observedQuantity < highWater,
      });
      continue;
    }

    const rule = rules[o.type];
    const dayUsage = (usageAfter[o.dayKey] ??= {});
    let rewardedUnits = 0;
    let cappedUnits = 0;
    const reward: Partial<ResourceBundle> = {};
    for (let i = 0; i < newUnits; i += 1) {
      const used = dayUsage[o.type] ?? 0;
      const unitReward = rewardForUnit(rule, used);
      if (unitReward === null) {
        cappedUnits += 1; // consumed permanently: the high-water mark advances below
        continue;
      }
      rewardedUnits += 1;
      dayUsage[o.type] = used + 1;
      for (const key of RESOURCE_KEYS) {
        const v = unitReward[key] ?? 0;
        if (v > 0) {
          reward[key] = (reward[key] ?? 0) + v;
          total[key] += v;
        }
      }
    }
    decisions.push({
      ...base, newUnits, rewardedUnits, cappedUnits, reward,
      consumedQuantity: highWater + newUnits,
      status: rewardedUnits > 0 ? 'rewarded' : 'capped', revisedDown: false,
    });
  }
  return { decisions, usageAfter, totalReward: total };
}

/**
 * The ledger key includes the new high-water mark, so a replayed decision hits the ledger's unique
 * key even if every layer above it failed.
 */
export function grantRequestsFor(accountId: string, plan: ClaimPlan): LedgerGrantRequest[] {
  return plan.decisions
    .filter((d) => d.rewardedUnits > 0)
    .map((d) => ({
      accountId,
      idempotencyKey: `claim:${d.claimKey}:${d.consumedQuantity}`,
      claimKey: d.claimKey,
      type: d.type,
      dayKey: d.dayKey,
      source: d.source,
      units: d.rewardedUnits,
      reward: d.reward,
    }));
}
