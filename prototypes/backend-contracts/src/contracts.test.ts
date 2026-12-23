import test from 'node:test';
import assert from 'node:assert/strict';
import { CONTRIBUTION_REWARD_RULES } from '../../../src/game-rules/definitions';
import { claimKey, namespaceOf, planClaims, utcDayKey, type ConsumedByKey, type Observation } from './claims';
import { MAX_BALANCE, planLedger, reconcile } from './ledger';
import { parseImportLayout, parsePlaceBuilding, parseRevisionOnly, isIdempotencyKey } from './validators';

const rules = CONTRIBUTION_REWARD_RULES;
const DAY = '2026-12-01';
const none: ConsumedByKey = new Map();

function commitObs(repo: number, qty: number, day = DAY): Observation {
  return { claimKey: claimKey.commitsRepoDay(repo, day), type: 'commit', dayKey: day, observedQuantity: qty };
}

function applyPlan(prev: Map<string, number>, plan: ReturnType<typeof planClaims>): Map<string, number> {
  const next = new Map(prev);
  for (const d of plan.decisions) next.set(d.claimKey, d.consumedQuantity);
  return next;
}

test('commit units follow soft cap then hard cap', () => {
  const plan = planClaims([commitObs(1, 14)], none, {}, rules);
  const d = plan.decisions[0]!;
  assert.equal(d.rewardedUnits, rules.commit.hardCapPerDay);
  assert.equal(d.cappedUnits, 14 - rules.commit.hardCapPerDay);
  const full = rules.commit.baseReward.materials ?? 0;
  const soft = rules.commit.softCapPerDay;
  const hard = rules.commit.hardCapPerDay;
  const expected = soft * full + (hard - soft) * Math.round(full * rules.commit.diminishedMultiplier);
  assert.equal(d.reward.materials, expected);
});

test('replaying the same observation pays nothing', () => {
  const obs = [commitObs(1, 5)];
  const first = planClaims(obs, none, {}, rules);
  const consumed = applyPlan(new Map(), first);
  const second = planClaims(obs, consumed, first.usageAfter, rules);
  assert.equal(second.decisions[0]!.status, 'duplicate');
  assert.equal(second.totalReward.materials, 0);
});

test('upward revision pays only the new units', () => {
  const first = planClaims([commitObs(1, 3)], none, {}, rules);
  const consumed = applyPlan(new Map(), first);
  const second = planClaims([commitObs(1, 5)], consumed, first.usageAfter, rules);
  assert.equal(second.decisions[0]!.newUnits, 2);
  assert.equal(second.decisions[0]!.consumedQuantity, 5);
});

test('downward revision never claws back or re-pays', () => {
  const first = planClaims([commitObs(1, 5)], none, {}, rules);
  const consumed = applyPlan(new Map(), first);
  const down = planClaims([commitObs(1, 2)], consumed, first.usageAfter, rules);
  assert.equal(down.decisions[0]!.consumedQuantity, 5);
  assert.equal(down.totalReward.materials, 0);
  const up = planClaims([commitObs(1, 5)], applyPlan(consumed, down), down.usageAfter, rules);
  assert.equal(up.totalReward.materials, 0);
});

test('daily caps are shared across repositories', () => {
  const plan = planClaims([commitObs(1, 8), commitObs(2, 8)], none, {}, rules);
  const rewarded = plan.decisions.reduce((n, d) => n + d.rewardedUnits, 0);
  assert.equal(rewarded, rules.commit.hardCapPerDay);
});

test('plan is order-independent', () => {
  const a = [commitObs(1, 8), commitObs(2, 8), commitObs(3, 1, '2026-12-02')];
  const b = [...a].reverse();
  const pa = planClaims(a, none, {}, rules);
  const pb = planClaims(b, none, {}, rules);
  assert.deepEqual(pa.decisions, pb.decisions);
  assert.deepEqual(pa.totalReward, pb.totalReward);
});

test('duplicates inside one batch collapse to the highest quantity', () => {
  const plan = planClaims([commitObs(1, 2), commitObs(1, 4)], none, {}, rules);
  assert.equal(plan.decisions.length, 1);
  assert.equal(plan.decisions[0]!.newUnits, 4);
});

test('negative or fractional quantities are rejected', () => {
  assert.throws(() => planClaims([commitObs(1, -1)], none, {}, rules), RangeError);
  assert.throws(() => planClaims([commitObs(1, 1.5)], none, {}, rules), RangeError);
});

test('calendar namespace mints only the active-day bonus', () => {
  const key = claimKey.activeDay(DAY);
  assert.equal(namespaceOf(key), 'aggregate_day');
  const plan = planClaims([{ claimKey: key, type: 'active_day_bonus', dayKey: DAY, observedQuantity: 1 }], none, {}, rules);
  assert.equal(plan.decisions[0]!.rewardedUnits, 1);
  const again = planClaims(
    [{ claimKey: key, type: 'active_day_bonus', dayKey: DAY, observedQuantity: 9 }],
    applyPlan(new Map(), plan), plan.usageAfter, rules,
  );
  // 8 extra "units" on a hard-capped-to-1 type are capped, not paid.
  assert.equal(again.totalReward.coins, 0);
});

test('claim keys are strict', () => {
  assert.equal(claimKey.item('pr_review', 'PR_kwDOABC123'), 'gh:item:pr_review:PR_kwDOABC123');
  assert.throws(() => claimKey.item('pr_merged', "x'; DROP TABLE"), RangeError);
  assert.throws(() => claimKey.commitsRepoDay(0, DAY), RangeError);
  assert.throws(() => claimKey.activeDay('2026-02-30'), RangeError);
  assert.equal(utcDayKey('2026-12-01T23:59:59-08:00'), '2026-12-02');
});

test('ledger plan is all-or-nothing and integer-safe', () => {
  const before = { materials: 10, coins: 100, research: 0, xp: 0 };
  const bad = planLedger(before, { coins: -50, materials: -11 });
  assert.deepEqual(bad, { ok: false, code: 'INSUFFICIENT_RESOURCES', resource: 'materials' });
  const over = planLedger(before, { coins: MAX_BALANCE });
  assert.equal(over.ok, false);
  assert.equal(planLedger(before, { coins: 0.5 }).ok, false);
  const good = planLedger(before, { coins: -40, xp: 7 });
  assert.ok(good.ok);
  if (good.ok) {
    assert.deepEqual(good.after, { materials: 10, coins: 60, research: 0, xp: 7 });
    assert.deepEqual(reconcile(good.after, [
      { resource: 'materials', delta: 10 }, { resource: 'coins', delta: 100 },
      ...good.lines.map(({ resource, delta }) => ({ resource, delta })),
    ]), { ok: true });
  }
});

test('validators reject unknown fields and trusted-state smuggling', () => {
  const known = new Set(['road', 'cottage']);
  assert.equal(parsePlaceBuilding({ expectedRevision: 3, definitionId: 'road', x: 1, y: 2 }, known).ok, true);
  assert.equal(parsePlaceBuilding({ expectedRevision: 3, definitionId: 'castle', x: 1, y: 2 }, known).ok, false);
  assert.equal(parsePlaceBuilding({ expectedRevision: 3, definitionId: 'road', x: 1, y: 2, cost: {} }, known).ok, false);
  assert.equal(parseRevisionOnly({}).ok, false);
  const smuggle = parseImportLayout({ expectedRevision: 0, placements: [], resources: { coins: 99999 } }, known);
  assert.equal(smuggle.ok, false);
  assert.equal(isIdempotencyKey('not-a-uuid'), false);
  assert.equal(isIdempotencyKey('3b241101-e2bb-4255-8caf-4136c566a962'), true);
});
