import { bundleValue } from './bundle.ts';
import { tierPct, theoreticalMaxDay } from './contributions.ts';
import { upgradeCost } from './player.ts';
import { BUILDING_IDS } from './types.ts';
import type { BuildingId, EconomyConfig, RewardedType } from './types.ts';

const r1 = (n: number) => Math.round(n * 10) / 10;

export interface BuildingRow {
  id: BuildingId;
  costValue: number;
  unlockLevel: number;
  /** Flat-stat output per 100 cost value, level 1. */
  popPer100: number;
  prodPer100: number;
  prosPer100: number;
  happyPer100: number;
  /** Upgrade L1->L2 cost as % of a new build, and effect gain per cost relative to a new build (1.0 = equal). */
  upgradeCostPct: number;
  upgradeEfficiencyVsNew: number;
}

export function buildingTable(cfg: EconomyConfig): BuildingRow[] {
  const rows: BuildingRow[] = [];
  for (const id of BUILDING_IDS) {
    const b = cfg.buildings[id];
    if (b.isPath || id === 'town_hall') continue;
    const cv = bundleValue(b.cost, { materials: 1, coins: 1, research: 2, xp: 0 });
    const up = upgradeCost(cfg, id, 1);
    const upv = bundleValue(up, { materials: 1, coins: 1, research: 2, xp: 0 });
    const eff = b.upgradeEffectMultiplier; // gain of an upgrade relative to a new building's level-1 output
    rows.push({
      id,
      costValue: cv,
      unlockLevel: b.unlockLevel,
      popPer100: r1((b.population / cv) * 100),
      prodPer100: r1((b.productivity / cv) * 100),
      prosPer100: r1((b.prosperity / cv) * 100),
      happyPer100: r1((b.happiness / cv) * 100),
      upgradeCostPct: Math.round((upv / cv) * 100),
      upgradeEfficiencyVsNew: upv > 0 ? r1(eff / (upv / cv)) : 0,
    });
  }
  return rows;
}

export interface RewardRow {
  type: RewardedType;
  fullCapPerDay: number;
  valueAtCap: number;
  /** Value of the first event / value of the cap-th event. */
  firstEventValue: number;
  lastEventValue: number;
}

export function rewardTable(cfg: EconomyConfig): { rows: RewardRow[]; dayCeilingValue: number } {
  const rows: RewardRow[] = [];
  for (const type of Object.keys(cfg.rewards) as RewardedType[]) {
    const rule = cfg.rewards[type];
    const cap = rule.tiers[rule.tiers.length - 1].upTo;
    let total = 0;
    let first = 0;
    let last = 0;
    for (let n = 1; n <= cap; n++) {
      const pct = tierPct(rule.tiers, n) ?? 0;
      const v = bundleValue(
        {
          materials: Math.floor(((rule.base.materials ?? 0) * pct + 50) / 100),
          coins: Math.floor(((rule.base.coins ?? 0) * pct + 50) / 100),
          research: Math.floor(((rule.base.research ?? 0) * pct + 50) / 100),
          xp: Math.floor(((rule.base.xp ?? 0) * pct + 50) / 100),
        },
        cfg.valueWeights,
      );
      total += v;
      if (n === 1) first = v;
      if (n === cap) last = v;
    }
    rows.push({ type, fullCapPerDay: cap, valueAtCap: r1(total), firstEventValue: r1(first), lastEventValue: r1(last) });
  }
  return { rows, dayCeilingValue: Math.round(bundleValue(theoreticalMaxDay(cfg), cfg.valueWeights)) };
}

export interface LevelRow {
  level: number;
  xpRequired: number;
  xpSpan: number;
  rewardValue: number;
  /** Reward value per XP of the span: how much the level pays for the effort. */
  rewardPerXp: number;
}

export function levelTable(cfg: EconomyConfig): LevelRow[] {
  return cfg.levels.map((l, i) => {
    const span = i === 0 ? 0 : l.xpRequired - cfg.levels[i - 1].xpRequired;
    const rv = bundleValue(l.reward, cfg.valueWeights);
    return { level: l.level, xpRequired: l.xpRequired, xpSpan: span, rewardValue: Math.round(rv), rewardPerXp: span > 0 ? Math.round((rv / span) * 100) / 100 : 0 };
  });
}

/** Cost to take the entire catalog to max level once (per-building, ignoring land). */
export function upgradePathCost(cfg: EconomyConfig, id: BuildingId): { levels: number; totalValue: number; xp: number } {
  const b = cfg.buildings[id];
  let total = bundleValue(b.cost, cfg.valueWeights);
  let xp = b.xpOnBuild;
  for (let l = 1; l < b.maxLevel; l++) {
    total += bundleValue(upgradeCost(cfg, id, l), cfg.valueWeights);
    xp += b.xpOnUpgrade;
  }
  return { levels: b.maxLevel, totalValue: Math.round(total), xp };
}
