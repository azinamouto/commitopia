export const RESOURCE_KEYS = ['materials', 'coins', 'research', 'xp'] as const;
export type ResourceKey = (typeof RESOURCE_KEYS)[number];
export type Bundle = Record<ResourceKey, number>;
export type PartialBundle = Partial<Bundle>;

export const CONTRIBUTION_TYPES = [
  'commit',
  'pr_opened',
  'pr_merged',
  'issue_resolved',
  'pr_review',
  'release',
  'active_day_bonus',
] as const;
export type ContributionType = (typeof CONTRIBUTION_TYPES)[number];
export type RewardedType = Exclude<ContributionType, 'active_day_bonus'>;

export const BUILDING_IDS = [
  'town_hall',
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
] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];
export type Terrain = 'grass' | 'water' | 'sand' | 'stone';

export interface BuildingDef {
  id: BuildingId;
  w: number;
  h: number;
  cost: PartialBundle;
  unlockLevel: number;
  maxLevel: number;
  /** Per-level effect at level 1. powerDelta < 0 is consumption. */
  population: number;
  happiness: number;
  productivity: number;
  prosperity: number;
  powerDelta: number;
  /** Proposed-only: jobs at level 1 (production has no jobs concept). */
  jobs: number;
  upgradeCostMultiplier: number;
  upgradeEffectMultiplier: number;
  allowedTerrain: Terrain[];
  isPath: boolean;
  demolishable: boolean;
  xpOnBuild: number;
  xpOnUpgrade: number;
  /** Production uses cost as the upgrade base, except the Town Hall. */
  upgradeBaseCost?: PartialBundle;
  unlockResearchCost?: number;
}

/** One diminishing-returns step: events with 1-based index <= upTo earn pct of base. */
export interface RewardTier {
  upTo: number;
  pct: number;
}
export interface RewardRule {
  base: PartialBundle;
  /** Strictly ascending upTo; the last upTo is the hard daily cap. Events past it are consumed for 0. */
  tiers: RewardTier[];
}

export interface LevelDef {
  level: number;
  xpRequired: number;
  reward: PartialBundle;
}
export interface ExpansionTier {
  size: number;
  requiredLevel: number;
  cost: PartialBundle;
}

export interface DividendConfig {
  coinsPerProsperityPct: number;
  materialsPerProductivityPct: number;
  researchPerProductivityPct: number;
  /** Index = city level - 1. */
  capsByLevel: Bundle[];
  maxCatchUpDays: number;
}

export interface TeamConfig {
  maxMembers: number;
  /** Fraction (pct) of a donation that reaches the treasury. 100 = no minting, no fee. */
  donationPassThroughPct: number;
  shipWeek: {
    enabled: boolean;
    minActiveDaysPerMember: number;
    minActiveMemberPct: number;
    reward: Bundle;
  };
  dividendEnabled: boolean;
  /** Team city XP thresholds are the personal thresholds scaled by this pct. */
  levelXpScalePct: number;
  donationXp: { per100Value: number; maxPerMemberPerDay: number };
}

export interface EconomyConfig {
  id: string;
  version: string;
  initialResources: Bundle;
  rewards: Record<RewardedType, RewardRule>;
  activeDay: {
    /** 'event' = the provider submits active_day_bonus events (production today). 'derived' = server derives it. */
    mode: 'event' | 'derived';
    base: Bundle;
    /** Derived mode: the day's rewarded contribution value must reach this before the bonus is paid. */
    minDayValue: number;
    /** Production event rule: cap 1/day. */
    scalePctPerExtraActiveDay: number;
    maxScalePct: number;
  };
  /** Max total value (see valueWeights) rewarded per day across all types. null = none. */
  dailyValueBudget: number | null;
  valueWeights: Bundle;
  ingestion: {
    /** Events older than this many days at receipt are rejected as expired. null = unlimited. */
    backfillWindowDays: number | null;
    maxFutureSkewDays: number;
  };
  levels: LevelDef[];
  expansion: ExpansionTier[];
  buildings: Record<BuildingId, BuildingDef>;
  buildXp: { mode: 'every_build' | 'first_n_per_definition'; firstN: number };
  upgradeXp: { mode: 'every' | 'first_n_per_definition_level'; firstN: number };
  refunds: { materialsPct: number; coinsPct: number; researchPct: number };
  upgrades: {
    costScalePct: number;
    /** target building level -> minimum city level. */
    requiredCityLevel: Record<number, number>;
    /** Same, for the Town Hall only (stricter, so the hub gates the city). */
    townHallRequiredCityLevel: Record<number, number>;
    /** Extra research per upgrade as pct of the coin cost, applied from this target level. */
    researchPctOfCoinsFromLevel: number | null;
    researchPctOfCoins: number;
  };
  dividends: DividendConfig | null;
  /** Cosmetic, non-productive late-game resource sinks (monuments). null = none, as in production. */
  civicProjects: { baseCost: PartialBundle; growthPct: number; count: number; requiredCityLevel: number } | null;
  sim: SimTuning;
  team: TeamConfig;
}

export interface SimTuning {
  gridMax: number;
  townHall: { x: number; y: number };
  disconnectedEffectPct: number;
  radius: { park: number; library: number; community: number };
  happiness: {
    base: number;
    park: number;
    library: number;
    community: number;
    power: number;
    roads: number;
    unemploymentMax: number;
  };
  occupancyMinPct: number;
  workforcePct: number;
  powerFloorPct: number;
  happinessMultiplierPct: { min: number; max: number };
  /** Production-style flat model: happiness = 42 + sum of building happiness, productivity = raw sum. */
  metricsModel: 'production_sum' | 'coverage';
}

export function emptyBundle(): Bundle {
  return { materials: 0, coins: 0, research: 0, xp: 0 };
}





