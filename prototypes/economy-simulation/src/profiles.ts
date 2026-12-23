import { Rng } from './rng.ts';
import type { ContributionEvent } from './contributions.ts';
import type { RewardedType } from './types.ts';

interface CountSpec {
  p: number;
  min: number;
  max: number;
}

export interface ProfileSpec {
  id: string;
  label: string;
  activeProbWeekday: number;
  activeProbWeekend: number;
  counts: Record<RewardedType, CountSpec>;
  /** Inclusive [start, end] day ranges with zero activity. */
  vacations: Array<[number, number]>;
  /** Chance an event is delivered twice in the same sync (provider retry). */
  resendProb: number;
  /** Chance an event arrives 1-3 days after it happened. */
  lateProb: number;
  /** Every N days the client re-syncs the last `replayWindowDays` of events (0 = never). */
  replayEveryDays: number;
  replayWindowDays: number;
  /** The provider emits one active_day_bonus event on days with activity (as the demo provider does). */
  emitBonusEvent: boolean;
  /** Forger: emits a bonus event for EVERY day, active or not. */
  forgeBonusEveryDay: boolean;
}

const none: CountSpec = { p: 0, min: 0, max: 0 };

export const PROFILES: Record<string, ProfileSpec> = {
  casual: {
    id: 'casual',
    label: 'Casual (about 2 active days/week)',
    activeProbWeekday: 0.3,
    activeProbWeekend: 0.25,
    counts: {
      commit: { p: 1, min: 1, max: 3 },
      pr_opened: { p: 0.25, min: 1, max: 1 },
      pr_merged: { p: 0.2, min: 1, max: 1 },
      issue_resolved: { p: 0.1, min: 1, max: 1 },
      pr_review: { p: 0.1, min: 1, max: 1 },
      release: { p: 0.01, min: 1, max: 1 },
    },
    vacations: [[40, 60]],
    resendProb: 0.1,
    lateProb: 0.1,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: true,
    forgeBonusEveryDay: false,
  },
  regular: {
    id: 'regular',
    label: 'Regular (about 5 active days/week)',
    activeProbWeekday: 0.9,
    activeProbWeekend: 0.2,
    counts: {
      commit: { p: 1, min: 3, max: 8 },
      pr_opened: { p: 0.6, min: 1, max: 2 },
      pr_merged: { p: 0.5, min: 1, max: 2 },
      issue_resolved: { p: 0.3, min: 1, max: 2 },
      pr_review: { p: 0.5, min: 1, max: 3 },
      release: { p: 0.04, min: 1, max: 1 },
    },
    vacations: [[100, 114]],
    resendProb: 0.15,
    lateProb: 0.1,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: true,
    forgeBonusEveryDay: false,
  },
  high: {
    id: 'high',
    label: 'Highly active (nearly daily, bursts)',
    activeProbWeekday: 0.97,
    activeProbWeekend: 0.8,
    counts: {
      commit: { p: 1, min: 8, max: 22 },
      pr_opened: { p: 0.9, min: 1, max: 4 },
      pr_merged: { p: 0.8, min: 1, max: 4 },
      issue_resolved: { p: 0.7, min: 1, max: 5 },
      pr_review: { p: 0.9, min: 2, max: 6 },
      release: { p: 0.25, min: 1, max: 2 },
    },
    vacations: [[200, 202]],
    resendProb: 0.15,
    lateProb: 0.1,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: true,
    forgeBonusEveryDay: false,
  },
  zero: {
    id: 'zero',
    label: 'Zero activity (never contributes)',
    activeProbWeekday: 0,
    activeProbWeekend: 0,
    counts: { commit: none, pr_opened: none, pr_merged: none, issue_resolved: none, pr_review: none, release: none },
    vacations: [],
    resendProb: 0,
    lateProb: 0,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: false,
    forgeBonusEveryDay: false,
  },
  spammer: {
    id: 'spammer',
    label: 'Adversary: spam every type every day',
    activeProbWeekday: 1,
    activeProbWeekend: 1,
    counts: {
      commit: { p: 1, min: 80, max: 80 },
      pr_opened: { p: 1, min: 25, max: 25 },
      pr_merged: { p: 1, min: 25, max: 25 },
      issue_resolved: { p: 1, min: 25, max: 25 },
      pr_review: { p: 1, min: 25, max: 25 },
      release: { p: 1, min: 5, max: 5 },
    },
    vacations: [],
    resendProb: 0.5,
    lateProb: 0,
    replayEveryDays: 1,
    replayWindowDays: 30,
    emitBonusEvent: true,
    forgeBonusEveryDay: false,
  },
  replayer: {
    id: 'replayer',
    label: 'Adversary: regular developer re-syncing all history daily',
    activeProbWeekday: 0.9,
    activeProbWeekend: 0.2,
    counts: {
      commit: { p: 1, min: 3, max: 8 },
      pr_opened: { p: 0.6, min: 1, max: 2 },
      pr_merged: { p: 0.5, min: 1, max: 2 },
      issue_resolved: { p: 0.3, min: 1, max: 2 },
      pr_review: { p: 0.5, min: 1, max: 3 },
      release: { p: 0.04, min: 1, max: 1 },
    },
    vacations: [[100, 114]],
    resendProb: 0.3,
    lateProb: 0.1,
    replayEveryDays: 1,
    replayWindowDays: 400,
    emitBonusEvent: true,
    forgeBonusEveryDay: false,
  },
  alt: {
    id: 'alt',
    label: 'Adversary: throwaway account with one commit on 3-4 days/week (team ship-week farming)',
    activeProbWeekday: 0.5,
    activeProbWeekend: 0.5,
    counts: { commit: { p: 1, min: 1, max: 1 }, pr_opened: none, pr_merged: none, issue_resolved: none, pr_review: none, release: none },
    vacations: [],
    resendProb: 0,
    lateProb: 0,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: false,
    forgeBonusEveryDay: false,
  },
  forger: {
    id: 'forger',
    label: 'Adversary: no activity, forges active-day bonus events',
    activeProbWeekday: 0,
    activeProbWeekend: 0,
    counts: { commit: none, pr_opened: none, pr_merged: none, issue_resolved: none, pr_review: none, release: none },
    vacations: [],
    resendProb: 0,
    lateProb: 0,
    replayEveryDays: 0,
    replayWindowDays: 0,
    emitBonusEvent: false,
    forgeBonusEveryDay: true,
  },
};

export const LEGIT_PROFILES = ['casual', 'regular', 'high'] as const;

/** Deterministic event feed for one profile. Same (spec, seed) always yields the same sync batches. */
export class Feed {
  private readonly rng: Rng;
  private readonly pending = new Map<number, ContributionEvent[]>();
  private readonly delivered: Array<{ day: number; ev: ContributionEvent }> = [];
  /** Every distinct event the developer actually produced, by day. */
  readonly produced: ContributionEvent[] = [];
  readonly activeDays = new Set<number>();

  constructor(
    private readonly spec: ProfileSpec,
    seed: number,
  ) {
    this.rng = new Rng(seed);
  }

  private isVacation(day: number): boolean {
    return this.spec.vacations.some(([a, b]) => day >= a && day <= b);
  }

  private generate(day: number): ContributionEvent[] {
    const s = this.spec;
    const out: ContributionEvent[] = [];
    const weekend = day % 7 >= 5;
    const active = !this.isVacation(day) && this.rng.chance(weekend ? s.activeProbWeekend : s.activeProbWeekday);
    if (active) {
      this.activeDays.add(day);
      for (const type of Object.keys(s.counts) as RewardedType[]) {
        const c = s.counts[type];
        if (c.max > 0 && this.rng.chance(c.p)) {
          const n = this.rng.int(c.min, c.max);
          for (let i = 0; i < n; i++) out.push({ key: `${s.id}:${day}:${type}:${i}`, type, day });
        }
      }
      if (s.emitBonusEvent && out.length > 0) out.push({ key: `${s.id}:${day}:bonus`, type: 'active_day_bonus', day });
    }
    if (s.forgeBonusEveryDay) out.push({ key: `${s.id}:${day}:bonus`, type: 'active_day_bonus', day });
    return out;
  }

  /** Events the client submits on `day`. */
  deliver(day: number): ContributionEvent[] {
    const s = this.spec;
    const fresh = this.generate(day);
    this.produced.push(...fresh);
    const batch: ContributionEvent[] = [];
    for (const ev of fresh) {
      if (s.lateProb > 0 && this.rng.chance(s.lateProb)) {
        const due = day + this.rng.int(1, 3);
        this.pending.set(due, [...(this.pending.get(due) ?? []), ev]);
      } else batch.push(ev);
    }
    batch.push(...(this.pending.get(day) ?? []));
    this.pending.delete(day);
    if (s.resendProb > 0) for (const ev of [...batch]) if (this.rng.chance(s.resendProb)) batch.push(ev);
    for (const ev of batch) this.delivered.push({ day, ev });
    if (s.replayEveryDays > 0 && day > 0 && day % s.replayEveryDays === 0) {
      for (const d of this.delivered) if (d.day < day && day - d.day <= s.replayWindowDays) batch.push(d.ev);
    }
    return batch;
  }
}
