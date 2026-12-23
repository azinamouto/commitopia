import { BUILDING_IDS, RESOURCE_KEYS } from '../types.ts';
import type { EconomyConfig, PartialBundle } from '../types.ts';

function badBundle(p: PartialBundle): boolean {
  return RESOURCE_KEYS.some((k) => {
    const v = p[k];
    return v !== undefined && (!Number.isInteger(v) || v < 0);
  });
}

/** Returns every problem found; an empty list means the config is usable. */
export function validateConfig(cfg: EconomyConfig): string[] {
  const errs: string[] = [];
  const maxLevel = cfg.levels.length;

  if (badBundle(cfg.initialResources)) errs.push('initialResources must be non-negative integers');

  cfg.levels.forEach((l, i) => {
    if (l.level !== i + 1) errs.push(`levels[${i}].level must be ${i + 1}`);
    if (i === 0 && l.xpRequired !== 0) errs.push('level 1 must require 0 xp');
    if (i > 0 && l.xpRequired <= cfg.levels[i - 1].xpRequired) errs.push(`levels[${i}].xpRequired must increase`);
    if (badBundle(l.reward) || (l.reward.xp ?? 0) > 0) errs.push(`levels[${i}].reward invalid (xp rewards would loop levels)`);
  });

  for (const [type, rule] of Object.entries(cfg.rewards)) {
    if (badBundle(rule.base)) errs.push(`rewards.${type}.base invalid`);
    if (rule.tiers.length === 0) errs.push(`rewards.${type} needs at least one tier`);
    let prevUp = 0;
    let prevPct = 101;
    for (const t of rule.tiers) {
      if (!Number.isInteger(t.upTo) || t.upTo <= prevUp) errs.push(`rewards.${type}.tiers upTo must strictly increase`);
      if (!Number.isInteger(t.pct) || t.pct < 0 || t.pct > 100 || t.pct > prevPct) errs.push(`rewards.${type}.tiers pct must be 0-100 and non-increasing`);
      prevUp = t.upTo;
      prevPct = t.pct;
    }
  }
  if (badBundle(cfg.activeDay.base)) errs.push('activeDay.base invalid');
  if (cfg.activeDay.minDayValue < 0) errs.push('activeDay.minDayValue must be >= 0');
  if (cfg.activeDay.maxScalePct < 100) errs.push('activeDay.maxScalePct must be >= 100');
  if (cfg.dailyValueBudget !== null && cfg.dailyValueBudget <= 0) errs.push('dailyValueBudget must be positive or null');
  if (cfg.ingestion.backfillWindowDays !== null && cfg.ingestion.backfillWindowDays < 0) errs.push('backfillWindowDays must be >= 0');
  if (cfg.ingestion.maxFutureSkewDays < 0) errs.push('maxFutureSkewDays must be >= 0');

  for (const id of BUILDING_IDS) {
    const b = cfg.buildings[id];
    if (!b) {
      errs.push(`building ${id} missing`);
      continue;
    }
    if (b.id !== id) errs.push(`building ${id} has mismatched id`);
    if (badBundle(b.cost) || (b.upgradeBaseCost && badBundle(b.upgradeBaseCost))) errs.push(`building ${id} cost invalid`);
    if (b.w < 1 || b.h < 1) errs.push(`building ${id} footprint invalid`);
    if (b.unlockLevel < 1 || b.unlockLevel > maxLevel) errs.push(`building ${id} unlockLevel outside 1..${maxLevel}`);
    if (b.maxLevel < 1) errs.push(`building ${id} maxLevel < 1`);
    if (b.jobs < 0 || !Number.isInteger(b.jobs)) errs.push(`building ${id} jobs invalid`);
    if (b.upgradeCostMultiplier < 1) errs.push(`building ${id} upgradeCostMultiplier must be >= 1`);
    if (b.xpOnBuild < 0 || b.xpOnUpgrade < 0) errs.push(`building ${id} xp negative`);
    if (b.allowedTerrain.length === 0) errs.push(`building ${id} has no allowed terrain`);
    for (let lvl = 2; lvl <= b.maxLevel; lvl++) {
      const need = (id === 'town_hall' ? cfg.upgrades.townHallRequiredCityLevel[lvl] : undefined) ?? cfg.upgrades.requiredCityLevel[lvl] ?? 1;
      if (need > maxLevel) errs.push(`building ${id} level ${lvl} requires unreachable city level ${need}`);
    }
  }

  if (cfg.refunds.materialsPct > 100 || cfg.refunds.coinsPct > 100 || cfg.refunds.researchPct > 100) errs.push('refund above 100% mints resources');
  if (cfg.upgrades.costScalePct <= 0) errs.push('upgrades.costScalePct must be positive');

  if (cfg.dividends) {
    if (cfg.dividends.capsByLevel.length !== maxLevel) errs.push('dividends.capsByLevel must have one entry per level');
    cfg.dividends.capsByLevel.forEach((c, i) => {
      if (badBundle(c)) errs.push(`dividends.capsByLevel[${i}] invalid`);
      if (i > 0 && RESOURCE_KEYS.some((k) => c[k] < cfg.dividends!.capsByLevel[i - 1][k])) errs.push(`dividends.capsByLevel[${i}] must not decrease`);
    });
    if (cfg.dividends.maxCatchUpDays < 1) errs.push('dividends.maxCatchUpDays must be >= 1');
  }

  let prevSize = 0;
  for (const t of cfg.expansion) {
    if (t.size <= prevSize || t.size > cfg.sim.gridMax) errs.push(`expansion size ${t.size} invalid`);
    if (t.requiredLevel > maxLevel) errs.push(`expansion ${t.size} requires unreachable level`);
    prevSize = t.size;
  }

  if (cfg.team.donationPassThroughPct > 100) errs.push('team.donationPassThroughPct above 100 mints resources');
  if (cfg.team.levelXpScalePct <= 0) errs.push('team.levelXpScalePct must be positive');
  if (cfg.team.shipWeek.minActiveMemberPct < 1 || cfg.team.shipWeek.minActiveMemberPct > 100) errs.push('team.shipWeek.minActiveMemberPct must be 1-100');
  return errs;
}

