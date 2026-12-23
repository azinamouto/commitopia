// Domain types for GitHub contribution sync. Mirrors the shapes in src/contracts (ContributionType,
// ResourceBundle) without importing them, so the package stays self-contained. A parity test
// (test/rules-parity.test.ts) fails if the reward rules drift from src/game-rules.

export type ContributionType =
  | 'commit'
  | 'pr_opened'
  | 'pr_merged'
  | 'issue_resolved'
  | 'pr_review'
  | 'release'
  | 'active_day_bonus';

export const CONTRIBUTION_TYPES: readonly ContributionType[] = [
  'commit', 'pr_opened', 'pr_merged', 'issue_resolved', 'pr_review', 'release', 'active_day_bonus',
];

export interface ResourceBundle {
  materials: number;
  coins: number;
  research: number;
  xp: number;
}

export const RESOURCE_KEYS = ['materials', 'coins', 'research', 'xp'] as const;

export type ClaimSource = 'github_event' | 'github_calendar';
export type ClaimGranularity = 'item' | 'aggregate_repo_day' | 'aggregate_day';

export interface RewardRule {
  baseReward: Partial<ResourceBundle>;
  softCapPerDay: number;
  hardCapPerDay: number;
  diminishedMultiplier: number;
}
export type RewardRules = Readonly<Record<ContributionType, RewardRule>>;

/** One thing GitHub currently reports, already filtered and keyed. Produced only by normalize.ts. */
export interface Observation {
  claimKey: string;
  type: ContributionType;
  /** UTC day (YYYY-MM-DD) the claim belongs to. */
  dayKey: string;
  /** Total units GitHub reports now (items: 1; commit aggregates: commitCount). */
  observedQuantity: number;
  source: ClaimSource;
  granularity: ClaimGranularity;
  /** Generated, public-only text such as "Merged PR #12 in owner/repo". Never a title or message. */
  summary: string | null;
}

/** Units already consumed (rewarded + capped) per claim key. Monotonic high-water mark. */
export type ConsumedByKey = ReadonlyMap<string, number>;
/** Rewarded units already counted toward each UTC day's caps, by type. */
export type DailyUsage = Readonly<Record<string, Partial<Record<ContributionType, number>>>>;

export interface ClaimDecision {
  claimKey: string;
  type: ContributionType;
  dayKey: string;
  source: ClaimSource;
  granularity: ClaimGranularity;
  summary: string | null;
  observedQuantity: number;
  /** Units newly seen since the last sync. */
  newUnits: number;
  rewardedUnits: number;
  cappedUnits: number;
  reward: Partial<ResourceBundle>;
  /** New high-water mark to persist. Never lower than the stored one. */
  consumedQuantity: number;
  status: 'rewarded' | 'capped' | 'duplicate';
  /** Set when GitHub now reports fewer units than were already consumed. Never claws back. */
  revisedDown: boolean;
}

export interface ClaimPlan {
  decisions: ClaimDecision[];
  usageAfter: Record<string, Partial<Record<ContributionType, number>>>;
  totalReward: ResourceBundle;
}

/** One request to the authoritative ledger. The key makes the grant idempotent. */
export interface LedgerGrantRequest {
  accountId: string;
  idempotencyKey: string;
  claimKey: string;
  type: ContributionType;
  dayKey: string;
  source: ClaimSource;
  units: number;
  reward: Partial<ResourceBundle>;
}

export type FailureCode =
  | 'GITHUB_REAUTH_REQUIRED'
  | 'GITHUB_RATE_LIMITED'
  | 'GITHUB_UNAVAILABLE'
  | 'GITHUB_BAD_RESPONSE'
  | 'GITHUB_NOT_LINKED'
  | 'SYNC_INTERNAL_ERROR';
