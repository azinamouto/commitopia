import test from 'node:test';
import assert from 'node:assert/strict';
// Read-only imports of production rules. This file is the only place the prototype touches src/.
import {
  BUILDING_DEFINITIONS,
  CONTRIBUTION_REWARD_RULES,
  EXPANSION_TIERS,
  GAME_RULES_VERSION,
  INITIAL_RESOURCES,
  LEVEL_THRESHOLDS,
  createStarterCityState,
  getUpgradeCost,
  ingestContributions,
} from '../../../src/game-rules/index';
import type { ContributionEventInput } from '../../../src/contracts';
import { BASELINE_CONFIG } from '../src/config/baseline.ts';
import { ingest, newContribState } from '../src/contributions.ts';
import type { ContributionEvent } from '../src/contributions.ts';
import { upgradeCost } from '../src/player.ts';
import { Rng } from '../src/rng.ts';
import { BUILDING_IDS, RESOURCE_KEYS, emptyBundle } from '../src/types.ts';
import type { ContributionType } from '../src/types.ts';

test('baseline snapshot matches production rules version and constants', () => {
  assert.equal(BASELINE_CONFIG.version, GAME_RULES_VERSION);
  assert.deepEqual(BASELINE_CONFIG.initialResources, INITIAL_RESOURCES);
  assert.deepEqual(
    BASELINE_CONFIG.levels.map((l) => [l.level, l.xpRequired, l.reward]),
    LEVEL_THRESHOLDS.map((l) => [l.level, l.xpRequired, l.reward]),
  );
  assert.deepEqual(
    BASELINE_CONFIG.expansion.map((t) => [t.size, t.requiredLevel, t.cost]),
    EXPANSION_TIERS.map((t) => [t.size, t.requiredLevel, t.cost]),
  );
});

test('baseline contribution rules match production (base, caps, diminishing)', () => {
  for (const [type, rule] of Object.entries(CONTRIBUTION_REWARD_RULES)) {
    if (type === 'active_day_bonus') {
      assert.deepEqual(BASELINE_CONFIG.activeDay.base, { materials: 20, coins: 25, research: 10, xp: 20 });
      continue;
    }
    const mine = BASELINE_CONFIG.rewards[type as keyof typeof BASELINE_CONFIG.rewards];
    assert.deepEqual(mine.base, rule.baseReward, type);
    const tiers = [{ upTo: rule.softCapPerDay, pct: 100 }];
    if (rule.hardCapPerDay > rule.softCapPerDay) tiers.push({ upTo: rule.hardCapPerDay, pct: Math.round(rule.diminishedMultiplier * 100) });
    assert.deepEqual(mine.tiers, tiers, type);
  }
});

test('baseline building catalog matches production field by field', () => {
  for (const id of BUILDING_IDS) {
    const p = BUILDING_DEFINITIONS[id];
    const b = BASELINE_CONFIG.buildings[id];
    assert.equal(b.w, p.footprint.width, id);
    assert.equal(b.h, p.footprint.height, id);
    assert.deepEqual(b.cost, p.cost, id);
    assert.equal(b.unlockLevel, p.unlockLevel, id);
    assert.equal(b.maxLevel, p.maxLevel, id);
    assert.equal(b.population, p.effects.population, id);
    assert.equal(b.happiness, p.effects.happiness, id);
    assert.equal(b.productivity, p.effects.productivity, id);
    assert.equal(b.prosperity, p.effects.prosperity, id);
    assert.equal(b.powerDelta, p.effects.powerDelta, id);
    assert.equal(b.upgradeCostMultiplier, p.upgradeCostMultiplier, id);
    assert.equal(b.upgradeEffectMultiplier, p.upgradeEffectMultiplier, id);
    assert.deepEqual(b.allowedTerrain, p.allowedTerrain, id);
    assert.equal(b.isPath, p.isPath, id);
    assert.equal(b.demolishable, p.demolishable, id);
    assert.equal(b.xpOnBuild, p.xpOnBuild, id);
    assert.equal(b.xpOnUpgrade, p.xpOnUpgrade, id);
  }
});

test('baseline upgrade cost equals production getUpgradeCost for every building and level', () => {
  for (const id of BUILDING_IDS) {
    for (let level = 1; level < BUILDING_DEFINITIONS[id].maxLevel; level++) {
      assert.deepEqual(upgradeCost(BASELINE_CONFIG, id, level), getUpgradeCost(BUILDING_DEFINITIONS[id], level), `${id} L${level}`);
    }
  }
});

test('baseline ingestion reproduces production ingestContributions on random event streams', () => {
  const types: ContributionType[] = ['commit', 'pr_opened', 'pr_merged', 'issue_resolved', 'pr_review', 'release', 'active_day_bonus'];
  for (const seed of [1, 2, 3, 4, 5]) {
    const rng = new Rng(seed);
    const mine: ContributionEvent[] = [];
    const prod: ContributionEventInput[] = [];
    for (let i = 0; i < 120; i++) {
      const type = types[rng.int(0, types.length - 1)];
      const day = rng.int(0, 2);
      const key = `s${seed}:${rng.int(0, 70)}`; // collisions on purpose: duplicates
      const dayKey = `2026-01-0${day + 1}`;
      // A key always maps to one (type, day), like a real provider id.
      if (mine.some((e) => e.key === key)) {
        const first = mine.find((e) => e.key === key) as ContributionEvent;
        mine.push(first);
        prod.push(prod.find((e) => e.externalKey === key) as ContributionEventInput);
        continue;
      }
      mine.push({ key, type, day });
      prod.push({ externalKey: key, source: 'demo', type, occurredAt: `${dayKey}T10:00:00Z`, dayKey, repository: 'r', summary: 's' });
    }
    const state = createStarterCityState(1000);
    const { summary } = ingestContributions(state, prod, 'parity', 2000);
    const res = ingest(BASELINE_CONFIG, newContribState(), mine, 10);
    const total = emptyBundle();
    for (const g of res.grants) for (const k of RESOURCE_KEYS) total[k] += g.reward[k];
    assert.deepEqual(total, summary.rewarded, `seed ${seed} rewards`);
    assert.equal(res.counts.rewarded, summary.ingested, `seed ${seed} rewarded count`);
    assert.equal(res.counts.capped, summary.capped, `seed ${seed} capped count`);
    // Production reports a replay of a capped event as plain "deduplicated"; the prototype splits the two.
    assert.equal(res.counts.duplicate + res.counts.replay_of_capped, summary.deduplicated, `seed ${seed} duplicate count`);
  }
});
