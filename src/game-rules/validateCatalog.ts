import type { BuildingDefinition, BuildingId, ContributionType, ResourceBundle } from '../contracts';
import {
  BUILDING_DEFINITIONS,
  CONTRIBUTION_REWARD_RULES,
  DEMOLISH_REFUND_PCT,
  EXPANSION_TIERS,
  INITIAL_RESOURCES,
  INITIAL_UNLOCKED_GRID_SIZE,
  LEVEL_THRESHOLDS,
  MAX_GRID_SIZE,
} from './definitions';
import type { ContributionRewardRule, ExpansionTier, LevelThreshold } from './definitions';

export interface Catalog {
  buildings: Record<BuildingId, BuildingDefinition>;
  levels: readonly LevelThreshold[];
  rewards: Record<ContributionType, ContributionRewardRule>;
  expansion: readonly ExpansionTier[];
  initialResources: ResourceBundle;
  refundPct: { materials: number; coins: number };
}

export const CURRENT_CATALOG: Catalog = {
  buildings: BUILDING_DEFINITIONS,
  levels: LEVEL_THRESHOLDS,
  rewards: CONTRIBUTION_REWARD_RULES,
  expansion: EXPANSION_TIERS,
  initialResources: INITIAL_RESOURCES,
  refundPct: DEMOLISH_REFUND_PCT,
};

const KEYS = ['materials', 'coins', 'research', 'xp'] as const;
const TERRAINS = ['grass', 'water', 'sand', 'stone'];

function badBundle(b: Partial<ResourceBundle>): boolean {
  return KEYS.some((k) => {
    const v = b[k];
    return v !== undefined && (!Number.isSafeInteger(v) || v < 0);
  });
}

/** Returns every problem found; an empty list means the catalog is usable. */
export function validateCatalog(c: Catalog = CURRENT_CATALOG): string[] {
  const errs: string[] = [];
  const maxCityLevel = c.levels.length;

  if (badBundle(c.initialResources)) errs.push('initialResources must be non-negative integers');

  c.levels.forEach((l, i) => {
    if (l.level !== i + 1) errs.push(`levels[${i}].level must be ${i + 1}`);
    if (i === 0 && l.xpRequired !== 0) errs.push('level 1 must require 0 xp');
    if (i > 0 && l.xpRequired <= c.levels[i - 1].xpRequired) errs.push(`levels[${i}].xpRequired must increase`);
    // An xp reward could chain level-ups without any activity.
    if (badBundle(l.reward) || (l.reward.xp ?? 0) > 0) errs.push(`levels[${i}].reward invalid`);
  });

  for (const [type, rule] of Object.entries(c.rewards)) {
    if (rule.type !== type) errs.push(`rewards.${type}.type mismatch`);
    if (badBundle(rule.baseReward)) errs.push(`rewards.${type}.baseReward invalid`);
    if (!Number.isInteger(rule.softCapPerDay) || rule.softCapPerDay < 0) errs.push(`rewards.${type}.softCapPerDay invalid`);
    if (!Number.isInteger(rule.hardCapPerDay) || rule.hardCapPerDay < rule.softCapPerDay) {
      errs.push(`rewards.${type}.hardCapPerDay must be >= softCapPerDay`);
    }
    if (!(rule.diminishedMultiplier >= 0 && rule.diminishedMultiplier <= 1)) {
      errs.push(`rewards.${type}.diminishedMultiplier must be 0-1`);
    }
  }

  for (const [key, b] of Object.entries(c.buildings)) {
    if (b.id !== key) errs.push(`building ${key} has mismatched id`);
    if (badBundle(b.cost)) errs.push(`building ${key} cost invalid`);
    if (!Number.isInteger(b.footprint.width) || !Number.isInteger(b.footprint.height) || b.footprint.width < 1 || b.footprint.height < 1) {
      errs.push(`building ${key} footprint invalid`);
    }
    if (!Number.isInteger(b.unlockLevel) || b.unlockLevel < 1 || b.unlockLevel > maxCityLevel) {
      errs.push(`building ${key} unlockLevel outside 1..${maxCityLevel}`);
    }
    if (!Number.isInteger(b.maxLevel) || b.maxLevel < 1) errs.push(`building ${key} maxLevel < 1`);
    if (!(b.upgradeCostMultiplier >= 1)) errs.push(`building ${key} upgradeCostMultiplier must be >= 1`);
    if (!(b.upgradeEffectMultiplier >= 0)) errs.push(`building ${key} upgradeEffectMultiplier negative`);
    if (!Number.isInteger(b.buildDurationMs) || b.buildDurationMs < 0) errs.push(`building ${key} buildDurationMs invalid`);
    if (!Number.isInteger(b.xpOnBuild) || b.xpOnBuild < 0 || !Number.isInteger(b.xpOnUpgrade) || b.xpOnUpgrade < 0) {
      errs.push(`building ${key} xp invalid`);
    }
    if (b.allowedTerrain.length === 0 || b.allowedTerrain.some((t) => !TERRAINS.includes(t))) {
      errs.push(`building ${key} allowedTerrain invalid`);
    }
    if (b.isPath && b.maxLevel !== 1) errs.push(`building ${key} is a path but upgradeable`);
  }

  if (c.refundPct.materials > 100 || c.refundPct.coins > 100 || c.refundPct.materials < 0 || c.refundPct.coins < 0) {
    errs.push('refund percent must be 0-100 (above 100 mints resources)');
  }

  let prevSize = 0;
  for (const t of c.expansion) {
    if (t.size <= prevSize || t.size > MAX_GRID_SIZE) errs.push(`expansion size ${t.size} invalid`);
    if (t.requiredLevel < 1 || t.requiredLevel > maxCityLevel) errs.push(`expansion ${t.size} requires unreachable level`);
    if (badBundle(t.cost)) errs.push(`expansion ${t.size} cost invalid`);
    prevSize = t.size;
  }
  if (c.expansion[0]?.size !== INITIAL_UNLOCKED_GRID_SIZE) errs.push('first expansion tier must be the initial unlocked size');
  return errs;
}

/** Fails fast at startup so a bad catalog never reaches a player. */
export function assertCatalogValid(c: Catalog = CURRENT_CATALOG): void {
  const errs = validateCatalog(c);
  if (errs.length > 0) throw new Error(`Invalid game catalog:\n${errs.join('\n')}`);
}
