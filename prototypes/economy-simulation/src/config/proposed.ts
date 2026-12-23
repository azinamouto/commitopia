import { BASELINE_CONFIG, buildBaselineBuildings } from './baseline.ts';
import type { BuildingDef, BuildingId, EconomyConfig } from '../types.ts';

/**
 * PROPOSED economy for Sprint 3 (DT-301/302/304/306/308). Not applied to production.
 * Every number here is a tunable; docs/economy/ECONOMY_PROPOSAL.md explains the reasoning.
 */

/** Jobs at level 1. Production has no jobs concept; population without jobs is idle. */
const JOBS: Partial<Record<BuildingId, number>> = {
  town_hall: 6,
  workshop: 6,
  studio: 14,
  research_lab: 16,
  tech_hq: 30,
  library: 3,
  community_center: 4,
  power_plant: 2,
  park: 1,
};

/** Field-level overrides on the baseline catalog. Everything not listed keeps its v1.0.0 value. */
const BUILDING_OVERRIDES: Partial<Record<BuildingId, Partial<BuildingDef>>> = {};
for (const id of ['cottage','house','apartment','workshop','studio','research_lab','tech_hq','power_plant','park','library','community_center'] as BuildingId[]) {
  BUILDING_OVERRIDES[id] = { maxLevel: 5 };
}
BUILDING_OVERRIDES.town_hall = { maxLevel: 5 };
/* Parks were the cheapest source of every flat stat in v1.0.0; make them a pure happiness service. */
BUILDING_OVERRIDES.park = { maxLevel: 5, prosperity: 2, productivity: 0 };
BUILDING_OVERRIDES.library = { maxLevel: 5, prosperity: 8, productivity: 6 };

function buildProposedBuildings(): Record<BuildingId, BuildingDef> {
  const out = buildBaselineBuildings();
  for (const id of Object.keys(out) as BuildingId[]) {
    out[id] = { ...out[id], jobs: JOBS[id] ?? 0, ...(BUILDING_OVERRIDES[id] ?? {}) };
  }
  return out;
}

export const PROPOSED_CONFIG: EconomyConfig = {
  ...BASELINE_CONFIG,
  id: 'proposed-1.1.0-alpha',
  version: '1.1.0-alpha',
  valueWeights: { materials: 1, coins: 1.2, research: 2, xp: 1.5 },
  rewards: {
    commit: { base: { materials: 20, coins: 4, xp: 1 }, tiers: [{ upTo: 3, pct: 100 }, { upTo: 6, pct: 50 }, { upTo: 9, pct: 25 }] },
    pr_opened: { base: { xp: 24, materials: 10 }, tiers: [{ upTo: 2, pct: 100 }, { upTo: 3, pct: 50 }, { upTo: 4, pct: 25 }] },
    pr_merged: { base: { coins: 45, materials: 15, xp: 30 }, tiers: [{ upTo: 2, pct: 100 }, { upTo: 3, pct: 60 }, { upTo: 4, pct: 30 }] },
    issue_resolved: { base: { coins: 30, materials: 12, xp: 8 }, tiers: [{ upTo: 2, pct: 100 }, { upTo: 4, pct: 50 }, { upTo: 5, pct: 25 }] },
    pr_review: { base: { research: 20, xp: 6 }, tiers: [{ upTo: 3, pct: 100 }, { upTo: 5, pct: 50 }] },
    release: { base: { research: 40, xp: 40, coins: 30 }, tiers: [{ upTo: 1, pct: 100 }, { upTo: 2, pct: 50 }] },
  },
  activeDay: {
    mode: 'derived',
    minDayValue: 40,
    base: { materials: 10, coins: 12, research: 4, xp: 15 },
    scalePctPerExtraActiveDay: 10,
    maxScalePct: 130,
  },
  dailyValueBudget: null,
  ingestion: { backfillWindowDays: 14, maxFutureSkewDays: 1 },
  levels: [
    { level: 1, xpRequired: 0, reward: {} },
    { level: 2, xpRequired: 75, reward: { materials: 60, coins: 80 } },
    { level: 3, xpRequired: 250, reward: { materials: 90, coins: 120, research: 25 } },
    { level: 4, xpRequired: 500, reward: { materials: 120, coins: 160, research: 40 } },
    { level: 5, xpRequired: 900, reward: { materials: 160, coins: 220, research: 60 } },
    { level: 6, xpRequired: 1500, reward: { materials: 200, coins: 300, research: 90 } },
    { level: 7, xpRequired: 2300, reward: { materials: 260, coins: 380, research: 120 } },
    { level: 8, xpRequired: 3500, reward: { materials: 320, coins: 450, research: 150 } },
    { level: 9, xpRequired: 5200, reward: { materials: 380, coins: 520, research: 180 } },
    { level: 10, xpRequired: 7500, reward: { materials: 450, coins: 600, research: 220 } },
  ],
  buildings: buildProposedBuildings(),
  buildXp: { mode: 'first_n_per_definition', firstN: 1 },
  upgradeXp: { mode: 'first_n_per_definition_level', firstN: 1 },
  upgrades: {
    costScalePct: 45,
    requiredCityLevel: { 2: 2, 3: 4, 4: 6, 5: 9 },
    townHallRequiredCityLevel: { 2: 3, 3: 5, 4: 7, 5: 10 },
    researchPctOfCoinsFromLevel: 3,
    researchPctOfCoins: 15,
  },
  dividends: {
    coinsPerProsperityPct: 25,
    materialsPerProductivityPct: 35,
    researchPerProductivityPct: 6,
    capsByLevel: [
      { materials: 5, coins: 5, research: 0, xp: 0 },
      { materials: 7, coins: 7, research: 1, xp: 0 },
      { materials: 9, coins: 9, research: 1, xp: 0 },
      { materials: 11, coins: 11, research: 1, xp: 0 },
      { materials: 14, coins: 14, research: 2, xp: 0 },
      { materials: 18, coins: 18, research: 2, xp: 0 },
      { materials: 21, coins: 21, research: 3, xp: 0 },
      { materials: 25, coins: 25, research: 3, xp: 0 },
      { materials: 28, coins: 28, research: 4, xp: 0 },
      { materials: 32, coins: 32, research: 4, xp: 0 },
    ],
    maxCatchUpDays: 14,
  },
  civicProjects: { baseCost: { materials: 600, coins: 600, research: 150 }, growthPct: 135, count: 10, requiredCityLevel: 6 },
  sim: {
    ...BASELINE_CONFIG.sim,
    disconnectedEffectPct: 50,
    radius: { park: 4, library: 5, community: 6 },
    happiness: { base: 30, park: 20, library: 15, community: 20, power: 10, roads: 5, unemploymentMax: 10 },
    occupancyMinPct: 60,
    powerFloorPct: 60,
    happinessMultiplierPct: { min: 80, max: 120 },
    metricsModel: 'coverage',
  },
  team: {
    maxMembers: 8,
    donationPassThroughPct: 100,
    shipWeek: { enabled: true, minActiveDaysPerMember: 3, minActiveMemberPct: 50, reward: { materials: 60, coins: 60, research: 20, xp: 40 } },
    dividendEnabled: true,
    levelXpScalePct: 150,
    donationXp: { per100Value: 10, maxPerMemberPerDay: 30 },
  },
};









