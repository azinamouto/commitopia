// PROPOSED (Sprint 5). Pure contribution-claim keys and reward planning.
//
// Goal: make "same activity never pays twice, even when GitHub revises counts" a property of
// data shape, not of caller discipline.
//
// Key namespaces (a key belongs to exactly one namespace; namespaces never overlap):
//   gh:item:<kind>:<githubNodeId>        individually identifiable activity (one GitHub object)
//   gh:agg:commit:<repoDbId>:<YYYY-MM-DD> aggregate: commits by one user in one repo on one UTC day
//   gh:cal:active_day:<YYYY-MM-DD>        calendar aggregate: only ever mints ACTIVE_DAY_BONUS
//
// Rule: the calendar namespace may only produce `active_day_bonus`. Typed rewards (commit, PR,
// review, issue, release) come only from item/aggregate namespaces. A day can therefore never
// be paid twice for the same type from two sources.

import type { ContributionType, ResourceBundle } from '../../../src/contracts/index';

export type ItemClaimKind = 'pr_opened' | 'pr_merged' | 'issue_resolved' | 'pr_review' | 'release';

const NODE_ID = /^[A-Za-z0-9_=+/-]{4,200}$/;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDayKey(dayKey: string): boolean {
  if (!DAY_KEY.test(dayKey)) return false;
  const d = new Date(`${dayKey}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(dayKey);
}

/** UTC day policy: every claim is attributed to the UTC calendar day of GitHub's `occurredAt`. */
export function utcDayKey(occurredAtIso: string): string {
  const d = new Date(occurredAtIso);
  if (Number.isNaN(d.getTime())) throw new RangeError('occurredAt is not a valid ISO timestamp');
  return d.toISOString().slice(0, 10);
}

export const claimKey = {
  /**
   * `pr_review` is keyed by the pull request node id, not the review id: GitHub's
   * `pullRequestReviewContributions` returns only the latest review per PR, so a review-id key
   * would pay again whenever the user reviews the same PR a second time.
   */
  item(kind: ItemClaimKind, githubNodeId: string): string {
    if (!NODE_ID.test(githubNodeId)) throw new RangeError('invalid GitHub node id');
    return `gh:item:${kind}:${githubNodeId}`;
  },
  commitsRepoDay(repoDatabaseId: number, dayKey: string): string {
    if (!Number.isSafeInteger(repoDatabaseId) || repoDatabaseId <= 0) throw new RangeError('invalid repository id');
    if (!isValidDayKey(dayKey)) throw new RangeError('invalid dayKey');
    return `gh:agg:commit:${repoDatabaseId}:${dayKey}`;
  },
  activeDay(dayKey: string): string {
    if (!isValidDayKey(dayKey)) throw new RangeError('invalid dayKey');
    return `gh:cal:active_day:${dayKey}`;
  },
} as const;

export function namespaceOf(key: string): 'item' | 'aggregate_repo_day' | 'aggregate_day' | null {
  if (key.startsWith('gh:item:')) return 'item';
  if (key.startsWith('gh:agg:commit:')) return 'aggregate_repo_day';
  if (key.startsWith('gh:cal:active_day:')) return 'aggregate_day';
  return null;
}

// ---------- Planning ----------

export interface RewardRule {
  baseReward: Partial<ResourceBundle>;
  softCapPerDay: number;
  hardCapPerDay: number;
  diminishedMultiplier: number;
}

export interface Observation {
  claimKey: string;
  type: ContributionType;
  dayKey: string;
  /** Total units GitHub currently reports for this claim (items: 1; commit aggregates: commitCount). */
  observedQuantity: number;
}

/** Units already consumed per claim (rewarded + capped). Monotonic high-water mark; never decreases. */
export type ConsumedByKey = ReadonlyMap<string, number>;

/** Rewarded units already counted toward each day's caps, by type. */
export type DailyUsage = Readonly<Record<string, Partial<Record<ContributionType, number>>>>;

export interface ClaimDecision {
  claimKey: string;
  type: ContributionType;
  dayKey: string;
  /** Units newly seen since the last sync. */
  newUnits: number;
  rewardedUnits: number;
  cappedUnits: number;
  reward: Partial<ResourceBundle>;
  /** New high-water mark to persist. */
  consumedQuantity: number;
  status: 'rewarded' | 'capped' | 'duplicate';
}

export interface ClaimPlan {
  decisions: ClaimDecision[];
  usageAfter: Record<string, Partial<Record<ContributionType, number>>>;
  totalReward: ResourceBundle;
}

const RESOURCE_KEYS = ['materials', 'coins', 'research', 'xp'] as const;

/**
 * Reward for one unit given how many units of this type were already rewarded that day.
 * Same arithmetic as the client rule engine (`ingestContributions`): soft cap switches to the
 * diminished multiplier, hard cap pays nothing, each resource rounded per unit.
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
 * Deterministic: observations are processed in (dayKey, type, claimKey) order so that two
 * workers planning the same input produce the same caps allocation. Callers must run this
 * inside the city-row lock so `consumed` and `usage` are current.
 *
 * Never claws back: if GitHub reports fewer units than already consumed, the decision is
 * `duplicate` with zero units.
 */
export function planClaims(
  observations: readonly Observation[],
  consumed: ConsumedByKey,
  usage: DailyUsage,
  rules: Readonly<Record<ContributionType, RewardRule>>,
): ClaimPlan {
  const usageAfter: Record<string, Partial<Record<ContributionType, number>>> = {};
  for (const [day, byType] of Object.entries(usage)) usageAfter[day] = { ...byType };

  const total: ResourceBundle = { materials: 0, coins: 0, research: 0, xp: 0 };
  const decisions: ClaimDecision[] = [];

  // Collapse accidental duplicates inside one batch to the highest observed quantity.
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
    if (newUnits === 0) {
      decisions.push({
        claimKey: o.claimKey, type: o.type, dayKey: o.dayKey, newUnits: 0, rewardedUnits: 0, cappedUnits: 0,
        reward: {}, consumedQuantity: highWater, status: 'duplicate',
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
        cappedUnits += 1;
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
      claimKey: o.claimKey, type: o.type, dayKey: o.dayKey, newUnits, rewardedUnits, cappedUnits, reward,
      consumedQuantity: highWater + newUnits,
      status: rewardedUnits > 0 ? 'rewarded' : 'capped',
    });
  }

  return { decisions, usageAfter, totalReward: total };
}
