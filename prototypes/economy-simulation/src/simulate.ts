import { bundleValue } from './bundle.ts';
import { playDay } from './bot.ts';
import { emptyCounts } from './contributions.ts';
import type { EventStatus } from './contributions.ts';
import { Player } from './player.ts';
import { Feed, PROFILES } from './profiles.ts';
import type { ProfileSpec } from './profiles.ts';
import { RESOURCE_KEYS, emptyBundle } from './types.ts';
import type { Bundle, EconomyConfig, ResourceKey } from './types.ts';

export interface DaySnapshot {
  day: number;
  active: boolean;
  level: number;
  balance: Bundle;
  /** Resources earned this day (contribution + bonus + dividend + level rewards), excluding refunds. */
  income: Bundle;
  population: number;
  happiness: number;
  productivity: number;
  prosperity: number;
  buildings: number;
  stalled: boolean;
}

export interface SimSummary {
  config: string;
  profile: string;
  seed: number;
  days: number;
  activeDays: number;
  levelReachedOnDay: Record<number, number | null>;
  levelAt: Record<number, number>;
  finalBalance: Bundle;
  incomeByCategory: Record<string, Bundle>;
  spendByCategory: Record<string, Bundle>;
  incomeValuePerDay: { overall: number; activeDay: number; peakDay: number };
  finalStockInDaysOfIncome: number;
  eventCounts: Record<EventStatus, number>;
  consumedKeys: number;
  cappedKeys: number;
  stalledDays: number;
  /** First day with nothing left worth buying (null = never within the horizon). */
  completionDay: number | null;
  blockedBy: Record<string, number>;
  final: { population: number; happiness: number; productivity: number; prosperity: number; buildings: number; upgraded: number; unlocked: number };
  ledgerReconciles: boolean;
}

export interface SimResult {
  summary: SimSummary;
  daily: DaySnapshot[];
}

export const MILESTONES = [7, 14, 30, 60, 90, 180, 365];

export function runSim(cfg: EconomyConfig, spec: ProfileSpec | string, opts: { days: number; seed: number }): SimResult {
  const profile = typeof spec === 'string' ? PROFILES[spec] : spec;
  const feed = new Feed(profile, opts.seed);
  const player = new Player(cfg);
  const daily: DaySnapshot[] = [];
  const counts = emptyCounts();
  const blocked: Record<string, number> = { materials: 0, coins: 0, research: 0 };
  const reached: Record<number, number | null> = {};
  for (const l of cfg.levels) reached[l.level] = l.level === 1 ? 0 : null;
  let stalledDays = 0;
  let completionDay: number | null = null;
  let lastEntry = 0;

  for (let day = 0; day < opts.days; day++) {
    player.day = day;
    const res = player.sync(feed.deliver(day), day);
    for (const k of Object.keys(counts) as EventStatus[]) counts[k] += res.counts[k];
    player.settleDividends(day);
    const bot = playDay(player);
    if (bot.done && completionDay === null) completionDay = day;
    if (bot.stalled) {
      stalledDays++;
      for (const k of bot.blockedBy) blocked[k]++;
    }
    for (const l of cfg.levels) if (reached[l.level] === null && player.level >= l.level) reached[l.level] = day;

    const income = emptyBundle();
    for (let i = lastEntry; i < player.ledger.entries.length; i++) {
      const e = player.ledger.entries[i];
      if (e.category === 'contribution' || e.category === 'active_day_bonus' || e.category === 'dividend' || e.category === 'level_reward') {
        for (const k of RESOURCE_KEYS) income[k] += e.delta[k];
      }
    }
    lastEntry = player.ledger.entries.length;
    const m = player.metrics();
    daily.push({
      day,
      active: feed.activeDays.has(day),
      level: player.level,
      balance: { ...player.balance },
      income,
      population: m.population,
      happiness: m.happiness,
      productivity: m.productivity,
      prosperity: m.prosperity,
      buildings: m.buildingCount,
      stalled: bot.stalled,
    });
  }

  const totals = player.ledger.totalsByCategory();
  const incomeByCategory: Record<string, Bundle> = {};
  const spendByCategory: Record<string, Bundle> = {};
  for (const [cat, b] of Object.entries(totals)) {
    if (['contribution', 'active_day_bonus', 'dividend', 'level_reward'].includes(cat)) incomeByCategory[cat] = b;
    else spendByCategory[cat] = b;
  }
  const w = cfg.valueWeights;
  const vals = daily.map((d) => bundleValue(d.income, w));
  const activeVals = daily.filter((d) => d.active).map((d) => bundleValue(d.income, w));
  const totalIncomeValue = vals.reduce((a, b) => a + b, 0);
  const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const levelAt: Record<number, number> = {};
  for (const ms of MILESTONES) if (ms <= opts.days) levelAt[ms] = daily[ms - 1].level;
  const m = player.metrics();
  const meanDailyIncome = totalIncomeValue / Math.max(1, opts.days);

  return {
    daily,
    summary: {
      config: cfg.id,
      profile: profile.id,
      seed: opts.seed,
      days: opts.days,
      activeDays: feed.activeDays.size,
      levelReachedOnDay: reached,
      levelAt,
      finalBalance: { ...player.balance },
      incomeByCategory,
      spendByCategory,
      incomeValuePerDay: { overall: round1(avg(vals)), activeDay: round1(avg(activeVals)), peakDay: Math.max(0, ...vals) },
      finalStockInDaysOfIncome: meanDailyIncome > 0 ? round1(bundleValue({ ...player.balance, xp: 0 }, w) / meanDailyIncome) : 0,
      eventCounts: counts,
      consumedKeys: player.contrib.consumed.size,
      cappedKeys: player.contrib.cappedKeys.size,
      stalledDays,
      completionDay,
      blockedBy: blocked as Record<ResourceKey, number>,
      final: {
        population: m.population,
        happiness: m.happiness,
        productivity: m.productivity,
        prosperity: m.prosperity,
        buildings: m.buildingCount,
        upgraded: m.upgradedCount,
        unlocked: player.city.unlocked,
      },
      ledgerReconciles: player.ledger.reconcile().ok,
    },
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

