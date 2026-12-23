// PROPOSED (Sprint 4/5). Request/response contracts for /api/v1.
// Domain types are reused from the existing shared contracts; nothing here redefines game rules.

import type {
  BuildingId,
  CityEffects,
  ContributionType,
  ResourceBundle,
  ResourceType,
  TerrainType,
  DecorType,
  BuildingStatus,
} from '../shared/domain-types';

export const API_VERSION = 'v1' as const;

// ---------- Common ----------

/** Mutating city endpoints require these two request inputs. */
export interface CommandHeaders {
  /** Header `Idempotency-Key`: client-generated UUIDv4, unique per intended command. */
  idempotencyKey: string;
}

export interface CommandBase {
  /** City revision the client based its intent on. Mismatch -> 409 REVISION_CONFLICT. */
  expectedRevision: number;
}

export interface LedgerLineDto {
  resource: ResourceType;
  delta: number;
  balanceAfter: number;
}

export interface LedgerEntryDto {
  id: string;
  createdAt: string;
  kind: LedgerEntryKind;
  reason: string;
  lines: LedgerLineDto[];
  /** Set for contribution rewards so the player can see why they were paid. */
  contribution?: { type: ContributionType; dayKey: string; units: number };
}

export type LedgerEntryKind =
  | 'BUILD'
  | 'UPGRADE'
  | 'DEMOLISH_REFUND'
  | 'EXPAND'
  | 'CONTRIBUTION_REWARD'
  | 'LEVEL_REWARD'
  | 'STARTER_GRANT'
  | 'TREASURY_TRANSFER_OUT'
  | 'TREASURY_TRANSFER_IN';

// ---------- City ----------

export interface BuildingDto {
  id: string;
  definitionId: BuildingId;
  x: number;
  y: number;
  level: number;
  rotation: 0 | 1 | 2 | 3;
  status: BuildingStatus;
  /** ISO timestamps; the server finalizes `constructing -> active` lazily when now >= buildEndsAt. */
  buildStartedAt: string;
  buildEndsAt: string | null;
}

export interface TileDto {
  x: number;
  y: number;
  terrain: TerrainType;
  decor: DecorType;
}

export interface CitySnapshotDto {
  id: string;
  slug: string;
  name: string;
  level: number;
  xp: number;
  rulesVersion: string;
  /** Monotonic; incremented by every committed city mutation. */
  revision: number;
  gridSize: number;
  unlockedGridSize: number;
  isPublic: boolean;
  tiles: TileDto[];
  buildings: BuildingDto[];
  balances: ResourceBundle;
  unlockedAchievements: string[];
  serverTime: string;
}

/** Returned by PATCH /city/settings. */
export interface CityDto {
  name: string;
  isPublic: boolean;
  slug: string;
}

export interface CommandResultDto {
  /** New revision after commit. Clients must adopt it before sending the next command. */
  revision: number;
  balances: ResourceBundle;
  level: number;
  xp: number;
  /** Buildings created or changed by this command. */
  upsertedBuildings: BuildingDto[];
  removedBuildingIds: string[];
  unlockedGridSize?: number;
  ledgerEntry: LedgerEntryDto | null;
  unlockedAchievements: string[];
}

export interface PlaceBuildingRequest extends CommandBase {
  definitionId: BuildingId;
  x: number;
  y: number;
  rotation?: 0 | 1 | 2 | 3;
}

export interface MoveBuildingRequest extends CommandBase {
  x: number;
  y: number;
}

export interface RotateBuildingRequest extends CommandBase {
  rotation: 0 | 1 | 2 | 3;
}

export type UpgradeBuildingRequest = CommandBase;
export type DemolishBuildingRequest = CommandBase;
export type ExpandCityRequest = CommandBase;

/** Layout-only import from a local/demo save. Balances, XP, ledger and event keys are never accepted. */
export interface ImportLayoutRequest extends CommandBase {
  placements: Array<{ definitionId: BuildingId; x: number; y: number; rotation?: 0 | 1 | 2 | 3 }>;
}

export interface ImportLayoutResultDto extends CommandResultDto {
  /** Each requested placement is reported; unaffordable or invalid ones are skipped, never free. */
  outcomes: Array<{ index: number; placed: boolean; errorCode?: string }>;
}

// ---------- Catalog ----------

export interface CatalogDto {
  rulesVersion: string;
  /** Mirrors BUILDING_DEFINITIONS for this rulesVersion. Cacheable by ETag. */
  buildings: Array<{
    id: BuildingId;
    name: string;
    width: number;
    height: number;
    maxLevel: number;
    unlockLevel: number;
    cost: Partial<ResourceBundle>;
    buildDurationMs: number;
    effects: CityEffects;
  }>;
}

// ---------- Auth / session ----------

export type SessionDto =
  | { authenticated: false }
  | {
      authenticated: true;
      csrfToken: string;
      user: { id: string; displayName: string; avatarUrl: string | null };
      github:
        | { linked: false }
        | {
            linked: true;
            login: string;
            status: 'OK' | 'REAUTH_REQUIRED';
            /** True only when GitHub actually granted read:user (private contribution counts). */
            privateCounts: boolean;
            /** Plain-language permission summary shown before sign-in and in settings. */
            permissionSummary: GitHubPermissionSummary;
            lastSyncedAt: string | null;
          };
      /** Always false in production builds. Test identities are a separate, isolated config. */
      testIdentity: boolean;
    };

export interface GitHubPermissionSummary {
  repositoryAccess: 'none';
  reads: string[];
  neverReads: string[];
}

// ---------- Contributions ----------

export type SyncStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'PARTIAL' | 'FAILED';

export interface SyncDto {
  id: string;
  status: SyncStatus;
  trigger: 'MANUAL' | 'SCHEDULED';
  windowFrom: string;
  windowTo: string;
  createdAt: string;
  completedAt: string | null;
  counts: { observed: number; rewarded: number; duplicate: number; capped: number };
  rewarded: ResourceBundle;
  /** Present when status is FAILED or PARTIAL. */
  failure?: { code: string; message: string; retryAfterSeconds?: number };
}

export type ContributionGranularity = 'ITEM' | 'AGGREGATE_REPO_DAY' | 'AGGREGATE_DAY';

export interface ContributionEventDto {
  id: string;
  type: ContributionType;
  granularity: ContributionGranularity;
  dayKey: string;
  /** Public repository full name only. Null for private activity, which is never itemized. */
  repository: string | null;
  summary: string;
  observedQuantity: number;
  rewardedUnits: number;
  cappedUnits: number;
}

export interface Page<T> {
  items: T[];
  /** Opaque; pass back as `cursor`. Null on the last page. */
  nextCursor: string | null;
}

// ---------- Public towns ----------

/** Whitelisted public projection. Contains no GitHub identifiers, repositories, balances or ledger. */
export interface PublicTownDto {
  slug: string;
  name: string;
  ownerDisplayName: string;
  level: number;
  gridSize: number;
  unlockedGridSize: number;
  tiles: TileDto[];
  buildings: Array<Pick<BuildingDto, 'definitionId' | 'x' | 'y' | 'level' | 'rotation' | 'status'>>;
  isDemo: boolean;
}

// ---------- Account ----------

export interface DeleteAccountRequest {
  /** Must equal the user's current displayName, typed by the user. */
  confirmation: string;
}

// ---------- Route table ----------

export interface RouteSpec {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  auth: 'none' | 'session';
  /** Needs `Idempotency-Key` + `expectedRevision`. */
  command: boolean;
  success: number;
}

export const ROUTES = {
  health: { method: 'GET', path: '/health/ready', auth: 'none', command: false, success: 200 },
  catalog: { method: 'GET', path: '/api/v1/catalog', auth: 'none', command: false, success: 200 },
  session: { method: 'GET', path: '/api/v1/auth/session', auth: 'none', command: false, success: 200 },
  githubStart: { method: 'GET', path: '/api/v1/auth/github/start', auth: 'none', command: false, success: 302 },
  githubCallback: { method: 'GET', path: '/api/v1/auth/github/callback', auth: 'none', command: false, success: 302 },
  logout: { method: 'POST', path: '/api/v1/auth/logout', auth: 'session', command: false, success: 204 },
  githubUnlink: { method: 'DELETE', path: '/api/v1/auth/github/link', auth: 'session', command: false, success: 204 },
  deleteAccount: { method: 'DELETE', path: '/api/v1/account', auth: 'session', command: false, success: 204 },
  getCity: { method: 'GET', path: '/api/v1/city', auth: 'session', command: false, success: 200 },
  placeBuilding: { method: 'POST', path: '/api/v1/city/buildings', auth: 'session', command: true, success: 201 },
  moveBuilding: { method: 'PATCH', path: '/api/v1/city/buildings/:id/move', auth: 'session', command: true, success: 200 },
  rotateBuilding: { method: 'PATCH', path: '/api/v1/city/buildings/:id/rotate', auth: 'session', command: true, success: 200 },
  upgradeBuilding: { method: 'POST', path: '/api/v1/city/buildings/:id/upgrade', auth: 'session', command: true, success: 200 },
  demolishBuilding: { method: 'DELETE', path: '/api/v1/city/buildings/:id', auth: 'session', command: true, success: 200 },
  expandCity: { method: 'POST', path: '/api/v1/city/expand', auth: 'session', command: true, success: 200 },
  importLayout: { method: 'POST', path: '/api/v1/city/import-layout', auth: 'session', command: true, success: 200 },
  updateCitySettings: { method: 'PATCH', path: '/api/v1/city/settings', auth: 'session', command: false, success: 200 },
  startSync: { method: 'POST', path: '/api/v1/contributions/sync', auth: 'session', command: false, success: 202 },
  latestSync: { method: 'GET', path: '/api/v1/contributions/sync/latest', auth: 'session', command: false, success: 200 },
  listContributions: { method: 'GET', path: '/api/v1/contributions/events', auth: 'session', command: false, success: 200 },
  ledger: { method: 'GET', path: '/api/v1/ledger', auth: 'session', command: false, success: 200 },
  publicTown: { method: 'GET', path: '/api/v1/towns/:slug', auth: 'none', command: false, success: 200 },
} as const satisfies Record<string, RouteSpec>;
