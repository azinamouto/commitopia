import type { BuildingCategory, Prisma, PrismaClient } from '@prisma/client';
import { ACHIEVEMENTS, BUILDING_DEFINITIONS, GAME_RULES_VERSION } from '../shared/game-rules';
import type { BuildingDefinition, BuildingId } from '../shared/domain-types';

/** Fields of a definition that are not first-class columns. Stored in BuildingDefinition.configJson. */
export interface DefinitionConfig {
  shortRole: string;
  cost: BuildingDefinition['cost'];
  effects: BuildingDefinition['effects'];
  upgradeCostMultiplier: number;
  upgradeEffectMultiplier: number;
  allowedTerrain: BuildingDefinition['allowedTerrain'];
  rotatable: boolean;
  isPath: boolean;
  demolishable: boolean;
  xpOnBuild: number;
  xpOnUpgrade: number;
  assetKey: string;
  unlockResearchCost: number | null;
}

export function toConfig(def: BuildingDefinition): DefinitionConfig {
  return {
    shortRole: def.shortRole,
    cost: def.cost,
    effects: def.effects,
    upgradeCostMultiplier: def.upgradeCostMultiplier,
    upgradeEffectMultiplier: def.upgradeEffectMultiplier,
    allowedTerrain: def.allowedTerrain,
    rotatable: def.rotatable,
    isPath: def.isPath,
    demolishable: def.demolishable,
    xpOnBuild: def.xpOnBuild,
    xpOnUpgrade: def.xpOnUpgrade,
    assetKey: def.assetKey,
    unlockResearchCost: def.unlockResearchCost ?? null,
  };
}

/** Inverse of the seed mapping; used by the seed-equals-rules test and the readiness check. */
export function definitionFromRow(row: {
  id: string;
  name: string;
  category: BuildingCategory;
  width: number;
  height: number;
  maxLevel: number;
  unlockLevel: number;
  buildMillis: number;
  configJson: Prisma.JsonValue;
}): BuildingDefinition {
  const c = row.configJson as unknown as DefinitionConfig;
  const def: BuildingDefinition = {
    id: row.id as BuildingId,
    name: row.name,
    shortRole: c.shortRole,
    category: row.category.toLowerCase() as BuildingDefinition['category'],
    footprint: { width: row.width, height: row.height },
    cost: c.cost,
    buildDurationMs: row.buildMillis,
    unlockLevel: row.unlockLevel,
    maxLevel: row.maxLevel,
    effects: c.effects,
    upgradeCostMultiplier: c.upgradeCostMultiplier,
    upgradeEffectMultiplier: c.upgradeEffectMultiplier,
    allowedTerrain: c.allowedTerrain,
    rotatable: c.rotatable,
    isPath: c.isPath,
    demolishable: c.demolishable,
    xpOnBuild: c.xpOnBuild,
    xpOnUpgrade: c.xpOnUpgrade,
    assetKey: c.assetKey,
  };
  if (c.unlockResearchCost !== null) def.unlockResearchCost = c.unlockResearchCost;
  return def;
}

/** Idempotent upserts. Run after `migrate deploy` on every deploy; running twice changes nothing. */
export async function seedCatalog(db: PrismaClient | Prisma.TransactionClient): Promise<{ buildings: number; achievements: number }> {
  const defs = Object.values(BUILDING_DEFINITIONS);
  for (const def of defs) {
    const data = {
      name: def.name,
      category: def.category.toUpperCase() as BuildingCategory,
      width: def.footprint.width,
      height: def.footprint.height,
      maxLevel: def.maxLevel,
      unlockLevel: def.unlockLevel,
      buildMillis: def.buildDurationMs,
      configJson: toConfig(def) as unknown as Prisma.InputJsonValue,
    };
    await db.buildingDefinition.upsert({
      where: { id_rulesVersion: { id: def.id, rulesVersion: GAME_RULES_VERSION } },
      create: { id: def.id, rulesVersion: GAME_RULES_VERSION, ...data },
      update: data,
    });
  }
  for (const a of ACHIEVEMENTS) {
    const data = { title: a.title, description: a.description, category: a.metric, targetValue: a.target };
    await db.achievement.upsert({ where: { id: a.id }, create: { id: a.id, ...data }, update: data });
  }
  return { buildings: defs.length, achievements: ACHIEVEMENTS.length };
}
