import type {
  AchievementDefinition,
  BuildingDefinition,
  BuildingId,
  ContributionType,
  ResourceBundle,
} from '../contracts';

export const GAME_RULES_VERSION = '1.0.0';
export const MAX_GRID_SIZE = 16;
export const INITIAL_UNLOCKED_GRID_SIZE = 12;

export const EMPTY_RESOURCES: ResourceBundle = {
  materials: 0,
  coins: 0,
  research: 0,
  xp: 0,
};

export const INITIAL_RESOURCES: ResourceBundle = {
  materials: 260,
  coins: 280,
  research: 45,
  xp: 0,
};

export interface LevelThreshold {
  level: number;
  xpRequired: number;
  title: string;
  reward: Partial<ResourceBundle>;
}

export const LEVEL_THRESHOLDS: LevelThreshold[] = [
  { level: 1, xpRequired: 0, title: 'Starter Plot', reward: {} },
  { level: 2, xpRequired: 120, title: 'Commit Hamlet', reward: { materials: 60, coins: 80 } },
  { level: 3, xpRequired: 300, title: 'Branch Village', reward: { materials: 90, coins: 120, research: 25 } },
  { level: 4, xpRequired: 560, title: 'Pipeline Town', reward: { materials: 120, coins: 160, research: 40 } },
  { level: 5, xpRequired: 900, title: 'Release Borough', reward: { materials: 160, coins: 220, research: 60 } },
  { level: 6, xpRequired: 1350, title: 'Open-Source City', reward: { materials: 200, coins: 300, research: 90 } },
  { level: 7, xpRequired: 1900, title: 'Flagship Metropolis', reward: { materials: 260, coins: 380, research: 120 } },
];

export interface ExpansionTier {
  size: number;
  requiredLevel: number;
  cost: Partial<ResourceBundle>;
  label: string;
}

export const EXPANSION_TIERS: ExpansionTier[] = [
  { size: 12, requiredLevel: 1, cost: {}, label: '12 × 12 Starter Charter' },
  { size: 14, requiredLevel: 3, cost: { materials: 110, coins: 140 }, label: '14 × 14 East & Outer Charter' },
  { size: 16, requiredLevel: 5, cost: { materials: 180, coins: 240, research: 50 }, label: '16 × 16 Full Island Charter' },
];

export interface ContributionRewardRule {
  type: ContributionType;
  label: string;
  baseReward: Partial<ResourceBundle>;
  softCapPerDay: number;
  hardCapPerDay: number;
  diminishedMultiplier: number;
}

export const CONTRIBUTION_REWARD_RULES: Record<ContributionType, ContributionRewardRule> = {
  commit: {
    type: 'commit',
    label: 'Eligible commit',
    baseReward: { materials: 20 },
    softCapPerDay: 6,
    hardCapPerDay: 12,
    diminishedMultiplier: 0.5,
  },
  pr_opened: {
    type: 'pr_opened',
    label: 'Opened pull request',
    baseReward: { xp: 35 },
    softCapPerDay: 2,
    hardCapPerDay: 4,
    diminishedMultiplier: 0.6,
  },
  pr_merged: {
    type: 'pr_merged',
    label: 'Merged pull request',
    baseReward: { coins: 55, xp: 45 },
    softCapPerDay: 2,
    hardCapPerDay: 4,
    diminishedMultiplier: 0.75,
  },
  issue_resolved: {
    type: 'issue_resolved',
    label: 'Verified issue resolved',
    baseReward: { coins: 40 },
    softCapPerDay: 3,
    hardCapPerDay: 5,
    diminishedMultiplier: 0.6,
  },
  pr_review: {
    type: 'pr_review',
    label: 'Pull request review',
    baseReward: { research: 25 },
    softCapPerDay: 3,
    hardCapPerDay: 5,
    diminishedMultiplier: 0.6,
  },
  release: {
    type: 'release',
    label: 'Repository release',
    baseReward: { research: 45, xp: 65 },
    softCapPerDay: 2,
    hardCapPerDay: 2,
    diminishedMultiplier: 1,
  },
  active_day_bonus: {
    type: 'active_day_bonus',
    label: 'Active day streak bonus',
    baseReward: { materials: 20, coins: 25, research: 10, xp: 20 },
    softCapPerDay: 1,
    hardCapPerDay: 1,
    diminishedMultiplier: 1,
  },
};

export const BUILDING_DEFINITIONS: Record<BuildingId, BuildingDefinition> = {
  town_hall: {
    id: 'town_hall',
    name: 'Town Hall',
    shortRole: 'City center · Core XP',
    category: 'special',
    footprint: { width: 2, height: 2 },
    cost: {},
    buildDurationMs: 0,
    unlockLevel: 1,
    maxLevel: 3,
    effects: { population: 6, happiness: 10, productivity: 10, prosperity: 15, powerDelta: 4 },
    upgradeCostMultiplier: 1,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass', 'stone'],
    rotatable: false,
    isPath: false,
    demolishable: false,
    xpOnBuild: 0,
    xpOnUpgrade: 75,
    assetKey: 'town_hall',
  },
  cottage: {
    id: 'cottage',
    name: 'Cottage',
    shortRole: '+6 Pop · Cozy home',
    category: 'residential',
    footprint: { width: 1, height: 1 },
    cost: { materials: 35, coins: 25 },
    buildDurationMs: 2400,
    unlockLevel: 1,
    maxLevel: 3,
    effects: { population: 6, happiness: 3, productivity: 2, prosperity: 4, powerDelta: -1 },
    upgradeCostMultiplier: 1.45,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 18,
    xpOnUpgrade: 25,
    assetKey: 'cottage',
  },
  house: {
    id: 'house',
    name: 'House',
    shortRole: '+14 Pop · Family dwelling',
    category: 'residential',
    footprint: { width: 1, height: 1 },
    cost: { materials: 65, coins: 55 },
    buildDurationMs: 3200,
    unlockLevel: 2,
    maxLevel: 3,
    effects: { population: 14, happiness: 4, productivity: 4, prosperity: 9, powerDelta: -2 },
    upgradeCostMultiplier: 1.5,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 30,
    xpOnUpgrade: 38,
    assetKey: 'house',
  },
  apartment: {
    id: 'apartment',
    name: 'Apartment',
    shortRole: '+36 Pop · Urban block',
    category: 'residential',
    footprint: { width: 2, height: 2 },
    cost: { materials: 140, coins: 120 },
    buildDurationMs: 4200,
    unlockLevel: 4,
    maxLevel: 3,
    effects: { population: 36, happiness: 2, productivity: 10, prosperity: 22, powerDelta: -4 },
    upgradeCostMultiplier: 1.55,
    upgradeEffectMultiplier: 0.5,
    allowedTerrain: ['grass', 'stone'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 55,
    xpOnUpgrade: 65,
    assetKey: 'apartment',
  },
  workshop: {
    id: 'workshop',
    name: 'Dev Workshop',
    shortRole: '+8 Prod · Indie studio',
    category: 'technology',
    footprint: { width: 1, height: 1 },
    cost: { materials: 45, coins: 40 },
    buildDurationMs: 2600,
    unlockLevel: 1,
    maxLevel: 3,
    effects: { population: 0, happiness: 1, productivity: 8, prosperity: 7, powerDelta: -2 },
    upgradeCostMultiplier: 1.5,
    upgradeEffectMultiplier: 0.6,
    allowedTerrain: ['grass', 'stone'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 24,
    xpOnUpgrade: 32,
    assetKey: 'workshop',
  },
  studio: {
    id: 'studio',
    name: 'Software Studio',
    shortRole: '+20 Prod · Product team',
    category: 'technology',
    footprint: { width: 2, height: 2 },
    cost: { materials: 110, coins: 105, research: 15 },
    buildDurationMs: 3800,
    unlockLevel: 2,
    maxLevel: 3,
    effects: { population: 0, happiness: 3, productivity: 20, prosperity: 18, powerDelta: -4 },
    upgradeCostMultiplier: 1.55,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass', 'stone'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 48,
    xpOnUpgrade: 58,
    assetKey: 'studio',
  },
  research_lab: {
    id: 'research_lab',
    name: 'Research Lab',
    shortRole: '+24 Prod · R&D campus',
    category: 'technology',
    footprint: { width: 2, height: 2 },
    cost: { materials: 135, coins: 130, research: 40 },
    buildDurationMs: 4200,
    unlockLevel: 3,
    unlockResearchCost: 30,
    maxLevel: 3,
    effects: { population: 0, happiness: 4, productivity: 24, prosperity: 26, powerDelta: -5 },
    upgradeCostMultiplier: 1.6,
    upgradeEffectMultiplier: 0.6,
    allowedTerrain: ['grass', 'stone'],
    rotatable: false,
    isPath: false,
    demolishable: true,
    xpOnBuild: 65,
    xpOnUpgrade: 78,
    assetKey: 'research_lab',
  },
  tech_hq: {
    id: 'tech_hq',
    name: 'Tech HQ',
    shortRole: '+42 Prod · Flagship spire',
    category: 'technology',
    footprint: { width: 2, height: 2 },
    cost: { materials: 210, coins: 220, research: 80 },
    buildDurationMs: 5000,
    unlockLevel: 5,
    maxLevel: 3,
    effects: { population: 4, happiness: 6, productivity: 42, prosperity: 45, powerDelta: -7 },
    upgradeCostMultiplier: 1.65,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass', 'stone'],
    rotatable: false,
    isPath: false,
    demolishable: true,
    xpOnBuild: 95,
    xpOnUpgrade: 110,
    assetKey: 'tech_hq',
  },
  road: {
    id: 'road',
    name: 'Stone Road',
    shortRole: 'Citizen path · Links town',
    category: 'infrastructure',
    footprint: { width: 1, height: 1 },
    cost: { materials: 8, coins: 5 },
    buildDurationMs: 0,
    unlockLevel: 1,
    maxLevel: 1,
    effects: { population: 0, happiness: 0, productivity: 1, prosperity: 1, powerDelta: 0 },
    upgradeCostMultiplier: 1,
    upgradeEffectMultiplier: 0,
    allowedTerrain: ['grass', 'sand', 'stone'],
    rotatable: false,
    isPath: true,
    demolishable: true,
    xpOnBuild: 3,
    xpOnUpgrade: 0,
    assetKey: 'road',
  },
  power_plant: {
    id: 'power_plant',
    name: 'Solar Array',
    shortRole: '+14 Power · Clean energy',
    category: 'infrastructure',
    footprint: { width: 1, height: 1 },
    cost: { materials: 55, coins: 45 },
    buildDurationMs: 2800,
    unlockLevel: 1,
    maxLevel: 3,
    effects: { population: 0, happiness: 2, productivity: 4, prosperity: 5, powerDelta: 14 },
    upgradeCostMultiplier: 1.5,
    upgradeEffectMultiplier: 0.5,
    allowedTerrain: ['grass', 'stone', 'sand'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 20,
    xpOnUpgrade: 28,
    assetKey: 'power_plant',
  },
  bridge: {
    id: 'bridge',
    name: 'River Bridge',
    shortRole: 'Water crossing · Links banks',
    category: 'infrastructure',
    footprint: { width: 1, height: 1 },
    cost: { materials: 25, coins: 15 },
    buildDurationMs: 1800,
    unlockLevel: 1,
    maxLevel: 1,
    effects: { population: 0, happiness: 2, productivity: 1, prosperity: 3, powerDelta: 0 },
    upgradeCostMultiplier: 1,
    upgradeEffectMultiplier: 0,
    allowedTerrain: ['water'],
    rotatable: true,
    isPath: true,
    demolishable: true,
    xpOnBuild: 12,
    xpOnUpgrade: 0,
    assetKey: 'bridge',
  },
  park: {
    id: 'park',
    name: 'Town Park',
    shortRole: '+10 Happy · Green plaza',
    category: 'community',
    footprint: { width: 1, height: 1 },
    cost: { materials: 22, coins: 25 },
    buildDurationMs: 1500,
    unlockLevel: 1,
    maxLevel: 3,
    effects: { population: 0, happiness: 10, productivity: 2, prosperity: 6, powerDelta: 0 },
    upgradeCostMultiplier: 1.4,
    upgradeEffectMultiplier: 0.5,
    allowedTerrain: ['grass'],
    rotatable: false,
    isPath: false,
    demolishable: true,
    xpOnBuild: 16,
    xpOnUpgrade: 22,
    assetKey: 'park',
  },
  library: {
    id: 'library',
    name: 'Library',
    shortRole: '+9 Happy · Docs hub',
    category: 'community',
    footprint: { width: 1, height: 1 },
    cost: { materials: 70, coins: 65, research: 10 },
    buildDurationMs: 3200,
    unlockLevel: 2,
    maxLevel: 3,
    effects: { population: 0, happiness: 9, productivity: 9, prosperity: 12, powerDelta: -2 },
    upgradeCostMultiplier: 1.5,
    upgradeEffectMultiplier: 0.55,
    allowedTerrain: ['grass', 'stone'],
    rotatable: true,
    isPath: false,
    demolishable: true,
    xpOnBuild: 36,
    xpOnUpgrade: 44,
    assetKey: 'library',
  },
  community_center: {
    id: 'community_center',
    name: 'Community Hall',
    shortRole: '+22 Happy · Meetup hub',
    category: 'community',
    footprint: { width: 2, height: 2 },
    cost: { materials: 125, coins: 115, research: 25 },
    buildDurationMs: 4000,
    unlockLevel: 3,
    maxLevel: 3,
    effects: { population: 6, happiness: 22, productivity: 10, prosperity: 24, powerDelta: -3 },
    upgradeCostMultiplier: 1.55,
    upgradeEffectMultiplier: 0.5,
    allowedTerrain: ['grass', 'stone'],
    rotatable: false,
    isPath: false,
    demolishable: true,
    xpOnBuild: 58,
    xpOnUpgrade: 68,
    assetKey: 'community_center',
  },
};

export const BUILD_ORDER: BuildingId[] = [
  'cottage',
  'house',
  'apartment',
  'workshop',
  'studio',
  'research_lab',
  'tech_hq',
  'road',
  'power_plant',
  'bridge',
  'park',
  'library',
  'community_center',
];

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first_blueprint',
    title: 'First Blueprint',
    description: 'Have 6 structures standing in your town.',
    metric: 'buildings_count',
    target: 6,
  },
  {
    id: 'connected_streets',
    title: 'Connected Streets',
    description: 'Lay 12 road or bridge tiles.',
    metric: 'roads_count',
    target: 12,
  },
  {
    id: 'steady_shipper',
    title: 'Steady Shipper',
    description: 'Process 8 unique contribution events.',
    metric: 'synced_events',
    target: 8,
  },
  {
    id: 'growing_hamlet',
    title: 'Growing Hamlet',
    description: 'Reach 40 town population.',
    metric: 'population',
    target: 40,
  },
  {
    id: 'architect',
    title: 'Refactor Complete',
    description: 'Upgrade 2 buildings above Level 1.',
    metric: 'upgraded_buildings',
    target: 2,
  },
  {
    id: 'branch_village',
    title: 'Branch Village',
    description: 'Reach City Level 3.',
    metric: 'city_level',
    target: 3,
  },
  {
    id: 'expanded_charter',
    title: 'Expanded Charter',
    description: 'Expand town territory to 14 × 14.',
    metric: 'unlocked_grid',
    target: 14,
  },
];

export function getUpgradeCost(def: BuildingDefinition, currentLevel: number): Partial<ResourceBundle> {
  const base: Partial<ResourceBundle> =
    def.id === 'town_hall'
      ? { materials: 95, coins: 110, research: 20 }
      : def.cost;
  const factor = Math.pow(def.upgradeCostMultiplier, Math.max(0, currentLevel));
  const out: Partial<ResourceBundle> = {};
  if (base.materials) out.materials = Math.round(base.materials * factor * 0.75);
  if (base.coins) out.coins = Math.round(base.coins * factor * 0.75);
  if (base.research) out.research = Math.round(base.research * factor * 0.75);
  return out;
}

export function getEffectiveBuildingEffects(def: BuildingDefinition, level: number) {
  const scale = 1 + Math.max(0, level - 1) * def.upgradeEffectMultiplier;
  return {
    population: Math.round(def.effects.population * scale),
    happiness: Math.round(def.effects.happiness * scale),
    productivity: Math.round(def.effects.productivity * scale),
    prosperity: Math.round(def.effects.prosperity * scale),
    powerDelta:
      def.effects.powerDelta > 0
        ? Math.round(def.effects.powerDelta * scale)
        : Math.round(def.effects.powerDelta * (1 + Math.max(0, level - 1) * 0.25)),
  };
}

/** Ledger entries kept in a save; older ones are compacted but their keys stay for idempotency. */
export const LEDGER_RETAIN_ENTRIES = 500;

/** Share of build cost returned on demolition, in whole percent (floored per resource). */
export const DEMOLISH_REFUND_PCT = { materials: 50, coins: 40 } as const;

/** City-metric constants that used to live inside computeCityMetrics. */
export const METRIC_RULES = {
  baseHappiness: 42,
  powerShortfallHappinessPerUnit: 2,
  powerShortfallHappinessFloor: -20,
  powerShortfallProductivityPct: 85,
  roadsForHappinessBonus: 8,
  roadsHappinessBonus: 4,
} as const;
