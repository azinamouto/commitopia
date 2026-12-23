import { BUILDING_IDS } from '../types.ts';
import type { BuildingDef, BuildingId, EconomyConfig, PartialBundle, Terrain } from '../types.ts';

type Row = [
  id: BuildingId,
  size: [number, number],
  cost: PartialBundle,
  unlockLevel: number,
  maxLevel: number,
  effects: [population: number, happiness: number, productivity: number, prosperity: number, powerDelta: number],
  upgrade: [costMult: number, effectMult: number],
  terrain: Terrain[],
  flags: { path?: boolean; keep?: boolean },
  xp: [build: number, upgrade: number],
];

const G: Terrain[] = ['grass'];
const GS: Terrain[] = ['grass', 'stone'];

/**
 * Snapshot of src/game-rules/definitions.ts at GAME_RULES_VERSION 1.0.0.
 * tests/baseline-drift.test.ts fails if production changes, so the snapshot cannot silently rot.
 */
const ROWS: Row[] = [
  ['town_hall', [2, 2], {}, 1, 3, [6, 10, 10, 15, 4], [1, 0.55], GS, { keep: true }, [0, 75]],
  ['cottage', [1, 1], { materials: 35, coins: 25 }, 1, 3, [6, 3, 2, 4, -1], [1.45, 0.55], G, {}, [18, 25]],
  ['house', [1, 1], { materials: 65, coins: 55 }, 2, 3, [14, 4, 4, 9, -2], [1.5, 0.55], G, {}, [30, 38]],
  ['apartment', [2, 2], { materials: 140, coins: 120 }, 4, 3, [36, 2, 10, 22, -4], [1.55, 0.5], GS, {}, [55, 65]],
  ['workshop', [1, 1], { materials: 45, coins: 40 }, 1, 3, [0, 1, 8, 7, -2], [1.5, 0.6], GS, {}, [24, 32]],
  ['studio', [2, 2], { materials: 110, coins: 105, research: 15 }, 2, 3, [0, 3, 20, 18, -4], [1.55, 0.55], GS, {}, [48, 58]],
  ['research_lab', [2, 2], { materials: 135, coins: 130, research: 40 }, 3, 3, [0, 4, 24, 26, -5], [1.6, 0.6], GS, {}, [65, 78]],
  ['tech_hq', [2, 2], { materials: 210, coins: 220, research: 80 }, 5, 3, [4, 6, 42, 45, -7], [1.65, 0.55], GS, {}, [95, 110]],
  ['road', [1, 1], { materials: 8, coins: 5 }, 1, 1, [0, 0, 1, 1, 0], [1, 0], ['grass', 'sand', 'stone'], { path: true }, [3, 0]],
  ['power_plant', [1, 1], { materials: 55, coins: 45 }, 1, 3, [0, 2, 4, 5, 14], [1.5, 0.5], ['grass', 'stone', 'sand'], {}, [20, 28]],
  ['bridge', [1, 1], { materials: 25, coins: 15 }, 1, 1, [0, 2, 1, 3, 0], [1, 0], ['water'], { path: true }, [12, 0]],
  ['park', [1, 1], { materials: 22, coins: 25 }, 1, 3, [0, 10, 2, 6, 0], [1.4, 0.5], G, {}, [16, 22]],
  ['library', [1, 1], { materials: 70, coins: 65, research: 10 }, 2, 3, [0, 9, 9, 12, -2], [1.5, 0.55], GS, {}, [36, 44]],
  ['community_center', [2, 2], { materials: 125, coins: 115, research: 25 }, 3, 3, [6, 22, 10, 24, -3], [1.55, 0.5], GS, {}, [58, 68]],
];

export function buildBaselineBuildings(): Record<BuildingId, BuildingDef> {
  const out = {} as Record<BuildingId, BuildingDef>;
  for (const [id, size, cost, unlockLevel, maxLevel, fx, up, terrain, flags, xp] of ROWS) {
    out[id] = {
      id,
      w: size[0],
      h: size[1],
      cost,
      unlockLevel,
      maxLevel,
      population: fx[0],
      happiness: fx[1],
      productivity: fx[2],
      prosperity: fx[3],
      powerDelta: fx[4],
      jobs: 0,
      upgradeCostMultiplier: up[0],
      upgradeEffectMultiplier: up[1],
      allowedTerrain: terrain,
      isPath: flags.path === true,
      demolishable: flags.keep !== true,
      xpOnBuild: xp[0],
      xpOnUpgrade: xp[1],
      ...(id === 'town_hall' ? { upgradeBaseCost: { materials: 95, coins: 110, research: 20 } } : {}),
    };
  }
  for (const id of BUILDING_IDS) if (!out[id]) throw new Error(`baseline row missing: ${id}`);
  return out;
}

export const BASELINE_CONFIG: EconomyConfig = {
  id: 'baseline-1.0.0',
  version: '1.0.0',
  initialResources: { materials: 260, coins: 280, research: 45, xp: 0 },
  rewards: {
    commit: { base: { materials: 20 }, tiers: [{ upTo: 6, pct: 100 }, { upTo: 12, pct: 50 }] },
    pr_opened: { base: { xp: 35 }, tiers: [{ upTo: 2, pct: 100 }, { upTo: 4, pct: 60 }] },
    pr_merged: { base: { coins: 55, xp: 45 }, tiers: [{ upTo: 2, pct: 100 }, { upTo: 4, pct: 75 }] },
    issue_resolved: { base: { coins: 40 }, tiers: [{ upTo: 3, pct: 100 }, { upTo: 5, pct: 60 }] },
    pr_review: { base: { research: 25 }, tiers: [{ upTo: 3, pct: 100 }, { upTo: 5, pct: 60 }] },
    release: { base: { research: 45, xp: 65 }, tiers: [{ upTo: 2, pct: 100 }] },
  },
  activeDay: {
    mode: 'event',
    minDayValue: 0,
    base: { materials: 20, coins: 25, research: 10, xp: 20 },
    scalePctPerExtraActiveDay: 0,
    maxScalePct: 100,
  },
  dailyValueBudget: null,
  valueWeights: { materials: 1, coins: 1, research: 1, xp: 1 },
  ingestion: { backfillWindowDays: null, maxFutureSkewDays: 1_000_000 },
  levels: [
    { level: 1, xpRequired: 0, reward: {} },
    { level: 2, xpRequired: 120, reward: { materials: 60, coins: 80 } },
    { level: 3, xpRequired: 300, reward: { materials: 90, coins: 120, research: 25 } },
    { level: 4, xpRequired: 560, reward: { materials: 120, coins: 160, research: 40 } },
    { level: 5, xpRequired: 900, reward: { materials: 160, coins: 220, research: 60 } },
    { level: 6, xpRequired: 1350, reward: { materials: 200, coins: 300, research: 90 } },
    { level: 7, xpRequired: 1900, reward: { materials: 260, coins: 380, research: 120 } },
  ],
  expansion: [
    { size: 12, requiredLevel: 1, cost: {} },
    { size: 14, requiredLevel: 3, cost: { materials: 110, coins: 140 } },
    { size: 16, requiredLevel: 5, cost: { materials: 180, coins: 240, research: 50 } },
  ],
  buildings: buildBaselineBuildings(),
  buildXp: { mode: 'every_build', firstN: 0 },
  upgradeXp: { mode: 'every', firstN: 0 },
  refunds: { materialsPct: 50, coinsPct: 40, researchPct: 0 },
  upgrades: { costScalePct: 75, requiredCityLevel: {}, townHallRequiredCityLevel: {}, researchPctOfCoinsFromLevel: null, researchPctOfCoins: 0 },
  dividends: null,
  civicProjects: null,
  sim: {
    gridMax: 16,
    townHall: { x: 6, y: 6 },
    disconnectedEffectPct: 100,
    radius: { park: 0, library: 0, community: 0 },
    happiness: { base: 42, park: 0, library: 0, community: 0, power: 0, roads: 0, unemploymentMax: 0 },
    occupancyMinPct: 100,
    workforcePct: 60,
    powerFloorPct: 85,
    happinessMultiplierPct: { min: 100, max: 100 },
    metricsModel: 'production_sum',
  },
  team: {
    maxMembers: 8,
    donationPassThroughPct: 100,
    shipWeek: { enabled: false, minActiveDaysPerMember: 3, minActiveMemberPct: 50, reward: { materials: 0, coins: 0, research: 0, xp: 0 } },
    dividendEnabled: false,
    levelXpScalePct: 100,
    donationXp: { per100Value: 0, maxPerMemberPerDay: 0 },
  },
};




