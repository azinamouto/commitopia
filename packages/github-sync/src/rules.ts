import type { RewardRules } from './types';

/**
 * Copy of CONTRIBUTION_REWARD_RULES in src/game-rules/definitions.ts (commit = 20 materials).
 * Callers inject the authoritative rules; this default exists for tests and standalone use.
 * test/rules-parity.test.ts fails if this table drifts from the game rules.
 */
export const DEFAULT_REWARD_RULES: RewardRules = {
  commit: { baseReward: { materials: 20 }, softCapPerDay: 6, hardCapPerDay: 12, diminishedMultiplier: 0.5 },
  pr_opened: { baseReward: { xp: 35 }, softCapPerDay: 2, hardCapPerDay: 4, diminishedMultiplier: 0.6 },
  pr_merged: { baseReward: { coins: 55, xp: 45 }, softCapPerDay: 2, hardCapPerDay: 4, diminishedMultiplier: 0.75 },
  issue_resolved: { baseReward: { coins: 40 }, softCapPerDay: 3, hardCapPerDay: 5, diminishedMultiplier: 0.6 },
  pr_review: { baseReward: { research: 25 }, softCapPerDay: 3, hardCapPerDay: 5, diminishedMultiplier: 0.6 },
  release: { baseReward: { research: 45, xp: 65 }, softCapPerDay: 2, hardCapPerDay: 2, diminishedMultiplier: 1 },
  active_day_bonus: {
    baseReward: { materials: 20, coins: 25, research: 10, xp: 20 },
    softCapPerDay: 1, hardCapPerDay: 1, diminishedMultiplier: 1,
  },
};
