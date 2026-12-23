import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILDING_DEFINITIONS, createStarterCityState, demolishBuilding, placeBuilding, upgradeBuilding } from '../shared/game-rules';
import { awardKey, newStepContext, runRule } from './command-steps';

const NOW = 1_800_000_000_000;

function freeTile(state: ReturnType<typeof createStarterCityState>): { x: number; y: number } {
  const taken = new Set(state.buildings.map((b) => `${b.x},${b.y}`));
  for (let y = 3; y < 12; y += 1) for (let x = 3; x < 12; x += 1) if (!taken.has(`${x},${y}`) && state.tiles[y * state.gridSize + x]!.terrain === 'grass') return { x, y };
  throw new Error('no free tile');
}

test('first build pays its XP, a repeat of the same type does not, and the primary entry keeps its cost', () => {
  const state = createStarterCityState(NOW);
  const ctx = newStepContext(state, []);
  const a = freeTile(state);
  assert.equal(runRule(ctx, (s) => placeBuilding(s, 'cottage', a.x, a.y, NOW, 'b1'), awardKey.build('cottage')), null);
  assert.deepEqual(ctx.entries[0]!.delta, { materials: -35, coins: -25, xp: 18 });
  assert.deepEqual(ctx.newAwards, ['build:cottage']);

  const b = { x: a.x + 1, y: a.y };
  assert.equal(runRule(ctx, (s) => placeBuilding(s, 'cottage', b.x, b.y, NOW, 'b2'), awardKey.build('cottage')), null);
  assert.deepEqual(ctx.entries[1]!.delta, { materials: -35, coins: -25 });
  assert.equal(ctx.state.resources.xp, 18);
  assert.deepEqual(ctx.newAwards, ['build:cottage']);
});

test('an already claimed award strips XP and the level reward it would have triggered, and keeps the level', () => {
  const state = { ...createStarterCityState(NOW), resources: { materials: 500, coins: 500, research: 50, xp: 110 } };
  const a = freeTile(state);
  // 110 + 18 crosses level 2 at 120 XP.
  const paid = newStepContext(state, []);
  assert.equal(runRule(paid, (s) => placeBuilding(s, 'cottage', a.x, a.y, NOW, 'b1'), awardKey.build('cottage')), null);
  assert.equal(paid.state.level, 2);
  assert.equal(paid.entries.filter((e) => e.kind === 'LEVEL_REWARD').length, 1);

  const farmed = newStepContext(state, ['build:cottage']);
  assert.equal(runRule(farmed, (s) => placeBuilding(s, 'cottage', a.x, a.y, NOW, 'b1'), awardKey.build('cottage')), null);
  assert.equal(farmed.state.level, 1);
  assert.equal(farmed.state.resources.xp, 110);
  assert.equal(farmed.entries.filter((e) => e.kind === 'LEVEL_REWARD').length, 0);
  assert.equal(farmed.state.resources.materials, 500 - 35);
});

test('upgrade XP is once per (type, level); demolish pays no XP and refunds less than the cost', () => {
  const state = createStarterCityState(NOW);
  const cottage = state.buildings.find((b) => b.definitionId === 'cottage')!;
  const ctx = newStepContext(state, []);
  assert.equal(runRule(ctx, (s) => upgradeBuilding(s, cottage.id, NOW), awardKey.upgrade('cottage', 2)), null);
  assert.equal(ctx.entries[0]!.kind, 'UPGRADE');
  assert.equal(ctx.entries[0]!.delta.xp, 25);
  assert.deepEqual(ctx.newAwards, ['upgrade:cottage:2']);

  const dem = runRule(ctx, (s) => demolishBuilding(s, cottage.id, NOW), null);
  assert.equal(dem, null);
  const refund = ctx.entries[1]!;
  assert.equal(refund.kind, 'DEMOLISH_REFUND');
  assert.equal(refund.delta.xp, undefined);
  assert.ok((refund.delta.materials ?? 0) < BUILDING_DEFINITIONS.cottage.cost.materials!);
});

test('a rule failure records nothing', () => {
  const state = createStarterCityState(NOW);
  const ctx = newStepContext(state, []);
  const hall = state.buildings.find((b) => b.definitionId === 'town_hall')!;
  const failure = runRule(ctx, (s) => placeBuilding(s, 'cottage', hall.x, hall.y, NOW, 'x'), awardKey.build('cottage'));
  assert.equal(failure?.code, 'OCCUPIED');
  assert.equal(ctx.entries.length, 0);
  assert.deepEqual(ctx.newAwards, []);
  assert.equal(ctx.step, 0);
});
