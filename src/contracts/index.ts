export type ResourceType = 'materials' | 'coins' | 'research' | 'xp';

export interface ResourceBundle {
  materials: number;
  coins: number;
  research: number;
  xp: number;
}

export type TerrainType = 'grass' | 'water' | 'sand' | 'stone';

export type BuildingCategory =
  | 'special'
  | 'residential'
  | 'technology'
  | 'infrastructure'
  | 'community';

export type BuildingId =
  | 'town_hall'
  | 'cottage'
  | 'house'
  | 'apartment'
  | 'workshop'
  | 'studio'
  | 'research_lab'
  | 'tech_hq'
  | 'road'
  | 'power_plant'
  | 'bridge'
  | 'park'
  | 'library'
  | 'community_center';

export type DecorType = 'tree_oak' | 'tree_pine' | 'bush' | 'flowers' | 'rock' | null;

export interface CityEffects {
  population: number;
  happiness: number;
  productivity: number;
  prosperity: number;
  powerDelta: number;
}

export interface BuildingDefinition {
  id: BuildingId;
  name: string;
  shortRole: string;
  category: BuildingCategory;
  footprint: { width: number; height: number };
  cost: Partial<ResourceBundle>;
  buildDurationMs: number;
  unlockLevel: number;
  unlockResearchCost?: number;
  maxLevel: number;
  effects: CityEffects;
  upgradeCostMultiplier: number;
  upgradeEffectMultiplier: number;
  allowedTerrain: TerrainType[];
  rotatable: boolean;
  isPath: boolean;
  demolishable: boolean;
  xpOnBuild: number;
  xpOnUpgrade: number;
  assetKey: string;
}

export interface CityTile {
  x: number;
  y: number;
  terrain: TerrainType;
  decor: DecorType;
}

export type BuildingStatus = 'constructing' | 'active';

export interface PlacedBuilding {
  id: string;
  definitionId: BuildingId;
  x: number;
  y: number;
  level: number;
  rotation: 0 | 1 | 2 | 3;
  status: BuildingStatus;
  buildStartedAt: number;
  buildEndsAt: number;
}

export type ContributionType =
  | 'commit'
  | 'pr_opened'
  | 'pr_merged'
  | 'issue_resolved'
  | 'pr_review'
  | 'release'
  | 'active_day_bonus';

export type ContributionSource = 'demo' | 'github_event' | 'github_calendar';

export interface ContributionEventInput {
  externalKey: string;
  source: ContributionSource;
  type: ContributionType;
  occurredAt: string;
  dayKey: string;
  repository: string;
  summary: string;
  quantity?: number;
}

export type LedgerCategory =
  | 'grant'
  | 'contribution'
  | 'level_reward'
  | 'build'
  | 'upgrade'
  | 'refund'
  | 'expand';

export interface ResourceTransaction {
  id: string;
  /** Absent on entries written before rules 1.0.1. */
  category?: LedgerCategory;
  idempotencyKey: string;
  timestamp: string;
  source: ContributionSource | 'game_action';
  delta: Partial<ResourceBundle>;
  balanceAfter: ResourceBundle;
  reason: string;
  eventKey?: string;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  metric:
    | 'buildings_count'
    | 'city_level'
    | 'population'
    | 'roads_count'
    | 'synced_events'
    | 'upgraded_buildings'
    | 'unlocked_grid';
  target: number;
}

export type LedgerFailureCode = 'DUPLICATE_KEY' | 'INSUFFICIENT_FUNDS' | 'INVALID_DELTA';

/** One balance change. `delta` is signed: grants positive, spends negative. All values are integers. */
export interface LedgerPosting {
  key: string;
  category: LedgerCategory;
  delta: Partial<ResourceBundle>;
  reason: string;
  source: ResourceTransaction['source'];
  nowMs: number;
  eventKey?: string;
}

export type LedgerResult =
  | { ok: true; state: CityState }
  | { ok: false; code: LedgerFailureCode };

export interface LedgerReconciliation {
  ok: boolean;
  reason?: string;
}

export interface CityMetrics {
  population: number;
  happiness: number;
  productivity: number;
  prosperity: number;
  powerProduced: number;
  powerUsed: number;
  powerBalance: number;
  buildingsCount: number;
  roadsCount: number;
  upgradedCount: number;
}

export interface CityState {
  id: string;
  slug: string;
  name: string;
  ownerName: string;
  rulesVersion: string;
  gridSize: number;
  unlockedGridSize: number;
  tiles: CityTile[];
  buildings: PlacedBuilding[];
  resources: ResourceBundle;
  level: number;
  /** Newest first. Older entries are compacted away; their keys stay in `ledgerKeys`. */
  ledger: ResourceTransaction[];
  /** Every idempotency key ever posted (additive; derived from `ledger` when absent). */
  ledgerKeys?: string[];
  /** Number of entries dropped from `ledger` by compaction. */
  ledgerCompacted?: number;
  processedEventKeys: string[];
  dailyEventCounts: Record<string, Record<string, number>>;
  /** Events consumed without reward because the hard daily cap was reached (R11); never rewarded later. */
  dailyCappedCounts: Record<string, Record<string, number>>;
  calendarClaimedDays: string[];
  unlockedAchievements: string[];
  unlockedTechnologies: string[];
  demoBatchIndex: number;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActionFailure {
  ok: false;
  code:
    | 'INVALID_TILE'
    | 'LOCKED_TERRITORY'
    | 'INVALID_TERRAIN'
    | 'OCCUPIED'
    | 'INSUFFICIENT_RESOURCES'
    | 'LOCKED_BUILDING'
    | 'BUILDING_NOT_FOUND'
    | 'NOT_DEMOLISHABLE'
    | 'MAX_LEVEL'
    | 'STILL_CONSTRUCTING'
    | 'NOT_ROTATABLE'
    | 'MAX_EXPANSION'
    | 'LEVEL_REQUIRED';
  message: string;
}

export interface ActionSuccess<T = CityState> {
  ok: true;
  state: T;
  message: string;
}

export type RuleResult<T = CityState> = ActionSuccess<T> | ActionFailure;

export interface SyncBatchResult {
  batchLabel: string;
  source: ContributionSource;
  events: ContributionEventInput[];
  isDemo: boolean;
  notice: string;
}

export interface SyncSummary {
  batchLabel: string;
  source: ContributionSource;
  ingested: number;
  deduplicated: number;
  capped: number;
  rewarded: ResourceBundle;
  /** Reward value forgone by capped events; kept apart from `rewarded`. */
  cappedForgone: ResourceBundle;
  occurredAt: string;
  details: Array<{
    externalKey: string;
    type: ContributionType;
    summary: string;
    status: 'rewarded' | 'duplicate' | 'capped' | 'calendar_conflict';
    reward: Partial<ResourceBundle>;
    forgone?: Partial<ResourceBundle>;
  }>;
}

export interface ContributionProvider {
  readonly id: string;
  readonly label: string;
  readonly isDemo: boolean;
  fetchBatch(batchIndex: number): Promise<SyncBatchResult>;
  getAvailableBatchCount(): number;
}

export type StorageFailureReason = 'unavailable' | 'quota_exceeded' | 'write_failed';

export type CityLoadResult =
  | { kind: 'empty' }
  | { kind: 'ok'; state: CityState }
  /** `raw` is the untouched stored payload, kept so it can be backed up or exported. */
  | { kind: 'corrupt'; reason: string; raw: string }
  | { kind: 'storage_unavailable'; message: string };

export type CitySaveResult =
  | { ok: true }
  | { ok: false; reason: StorageFailureReason; message: string };

/** Set while a stored save failed to load. Autosave is suspended until the player resolves it. */
export interface SaveRecovery {
  reason: string;
  raw: string;
  backup: 'saved' | 'failed';
  /** True once the raw payload was handed to the player as a download. */
  exported: boolean;
}

export interface CityRepository {
  load(): CityLoadResult;
  save(state: CityState): CitySaveResult;
  /** Copies a corrupt payload to a separate key; never touches the primary save. */
  backupCorrupt(raw: string): CitySaveResult;
  clear(): CitySaveResult;
}

export type ActiveTool =
  | { kind: 'select' }
  | { kind: 'build'; definitionId: BuildingId }
  | { kind: 'relocate'; buildingId: string }
  | { kind: 'demolish' };

export type AppScreen = 'title' | 'playing';
export type ActiveModal = 'none' | 'sync' | 'stats' | 'neighbors' | 'settings';
export type LightingMode = 'day' | 'dusk';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'warning' | 'error' | 'info';
  text: string;
}

export interface NeighborTownPreview {
  slug: string;
  name: string;
  ownerName: string;
  tagline: string;
  level: number;
  state: CityState;
}
