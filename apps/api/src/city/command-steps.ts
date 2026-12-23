import type { ResourceBundle, CityState, RuleResult, ActionFailure } from '../shared/domain-types';
import { applyResourceDelta, evaluateAchievements } from '../shared/game-rules';
import type { LedgerEntryKind } from '../contracts';

/**
 * Pure glue between the shared rule engine (src/game-rules) and the server's ledger. The rules stay the
 * single source of truth for costs, refunds, XP and level thresholds; this file only
 *   1. turns the rule engine's in-state ledger lines into planned ledger entries, and
 *   2. enforces "no XP farming": build XP is paid once per building type and upgrade XP once per
 *      (type, level) per city (approved decision D-23; docs/economy/INTEGRATION_PLAN.md DT-303).
 *      When the award was already paid, the XP and every level reward it would have caused are removed
 *      from the result, and the level is kept.
 */

export interface PlannedEntry {
  kind: LedgerEntryKind;
  delta: Partial<ResourceBundle>;
  reason: string;
  /** Set for LEVEL_REWARD entries. */
  level?: number;
  /** Position of the rule step inside the command (import-layout runs many). */
  step: number;
}

export interface StepContext {
  state: CityState;
  /** Award keys already paid in the database plus those paid earlier in this command. */
  claimedAwards: Set<string>;
  /** Award keys first paid by this command; persisted with it. */
  newAwards: string[];
  entries: PlannedEntry[];
  step: number;
}

export function newStepContext(state: CityState, claimedAwards: Iterable<string>): StepContext {
  return { state: { ...state, ledger: [] }, claimedAwards: new Set(claimedAwards), newAwards: [], entries: [], step: 0 };
}

function kindOf(ruleKey: string): LedgerEntryKind | 'LEVEL' | null {
  if (ruleKey.startsWith('build_')) return 'BUILD';
  if (ruleKey.startsWith('upgrade_')) return 'UPGRADE';
  if (ruleKey.startsWith('demolish_')) return 'DEMOLISH_REFUND';
  if (ruleKey.startsWith('expand_')) return 'EXPAND';
  if (ruleKey.startsWith('level_up_')) return 'LEVEL';
  return null;
}

export const awardKey = {
  build: (definitionId: string) => `build:${definitionId}`,
  upgrade: (definitionId: string, newLevel: number) => `upgrade:${definitionId}:${newLevel}`,
};

/** Applies one rule to the working state. Returns the rule's failure, or null after recording its entries. */
export function runRule(ctx: StepContext, rule: (s: CityState) => RuleResult, award: string | null): ActionFailure | null {
  const result = rule(ctx.state);
  if (!result.ok) return result;

  // The rule engine prepends new ledger lines; oldest first reads naturally (primary entry, then level rewards).
  const raw = [...result.state.ledger].reverse();
  let entries: PlannedEntry[] = [];
  for (const t of raw) {
    const k = kindOf(t.idempotencyKey);
    if (k === null) continue;
    if (k === 'LEVEL') {
      const level = Number(t.idempotencyKey.slice(t.idempotencyKey.lastIndexOf('_') + 1));
      entries.push({ kind: 'LEVEL_REWARD', delta: { ...t.delta }, reason: t.reason, level, step: ctx.step });
    } else {
      entries.push({ kind: k, delta: { ...t.delta }, reason: t.reason, step: ctx.step });
    }
  }

  let next: CityState = { ...result.state, ledger: [] };
  const primary = entries.find((e) => e.kind !== 'LEVEL_REWARD');
  const xpPaid = primary?.delta.xp ?? 0;

  if (award !== null && xpPaid > 0) {
    if (ctx.claimedAwards.has(award)) {
      entries = entries.filter((e) => e.kind !== 'LEVEL_REWARD').map((e) => {
        const { xp: _xp, ...rest } = e.delta;
        return { ...e, delta: rest };
      });
      const sum: Partial<ResourceBundle> = {};
      for (const e of entries) for (const r of ['materials', 'coins', 'research', 'xp'] as const) if (e.delta[r]) sum[r] = (sum[r] ?? 0) + e.delta[r]!;
      const resources = applyResourceDelta(ctx.state.resources, sum) ?? ctx.state.resources;
      next = { ...next, resources, level: ctx.state.level };
      next.unlockedAchievements = evaluateAchievements({ ...next, unlockedAchievements: ctx.state.unlockedAchievements });
    } else {
      ctx.claimedAwards.add(award);
      ctx.newAwards.push(award);
    }
  }

  ctx.entries.push(...entries.filter((e) => Object.values(e.delta).some((v) => v !== undefined && v !== 0)));
  ctx.state = next;
  ctx.step += 1;
  return null;
}
