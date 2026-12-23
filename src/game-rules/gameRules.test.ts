import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILDING_DEFINITIONS,
  completeFinishedConstructions,
  computeCityMetrics,
  createStarterCityState,
  demolishBuilding,
  expandTerritory,
  getBuildingAtTile,
  getIsoDepth,
  gridToIso,
  ingestContributions,
  isoToGrid,
  placeBuilding,
  relocateBuilding,
  rotateBuilding,
  upgradeBuilding,
  validateCityState,
} from './index';
import type { ContributionEventInput } from '../contracts';

test('isometric coordinate conversion round-trips cleanly', () => {
  const originX = 500;
  const originY = 120;
  for (let gx = 0; gx < 16; gx++) {
    for (let gy = 0; gy < 16; gy++) {
      const iso = gridToIso(gx, gy, originX, originY);
      // Sample center of diamond tile (half tile down from top vertex)
      const round = isoToGrid(iso.x, iso.y + 16, originX, originY);
      assert.deepEqual(round, { x: gx, y: gy });
    }
  }
  assert.ok(getIsoDepth(4, 4) > getIsoDepth(2, 2));
});

test('placement validates boundaries, locked territory, terrain, and collisions', () => {
  const city = createStarterCityState(1000);

  // Outside grid
  const out = placeBuilding(city, 'cottage', -1, 0, 1000);
  assert.equal(out.ok, false);
  if (!out.ok) assert.equal(out.code, 'INVALID_TILE');

  // Locked outer border (12x12 centered inside 16x16 means 2..13 unlocked)
  const locked = placeBuilding(city, 'cottage', 0, 0, 1000);
  assert.equal(locked.ok, false);
  if (!locked.ok) assert.equal(locked.code, 'LOCKED_TERRITORY');

  // Occupied by Town Hall
  const occ = placeBuilding(city, 'cottage', 6, 6, 1000);
  assert.equal(occ.ok, false);
  if (!occ.ok) assert.equal(occ.code, 'OCCUPIED');

  // Cottage rejected on water tile (10,5)
  const waterReject = placeBuilding(city, 'cottage', 10, 5, 1000);
  assert.equal(waterReject.ok, false);
  if (!waterReject.ok) assert.equal(waterReject.code, 'INVALID_TERRAIN');

  // Bridge accepted on water tile (10,5)
  const bridgeOk = placeBuilding(city, 'bridge', 10, 5, 1000);
  assert.equal(bridgeOk.ok, true);

  // Bridge rejected on grass tile (4,4)
  const bridgeGrass = placeBuilding(city, 'bridge', 4, 4, 1000);
  assert.equal(bridgeGrass.ok, false);
  if (!bridgeGrass.ok) assert.equal(bridgeGrass.code, 'INVALID_TERRAIN');
});

test('building placement debits resources, constructs, and prevents negative balance', () => {
  const city = createStarterCityState(1000);
  const res = placeBuilding(city, 'cottage', 4, 4, 1000, 'test_cot');
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(
    res.state.resources.materials,
    city.resources.materials - (BUILDING_DEFINITIONS.cottage.cost.materials ?? 0),
  );
  const b = res.state.buildings.find((x) => x.id === 'test_cot');
  assert.equal(b?.status, 'constructing');

  const done = completeFinishedConstructions(
    res.state,
    1000 + BUILDING_DEFINITIONS.cottage.buildDurationMs + 10,
  );
  assert.deepEqual(done.completedIds, ['test_cot']);
  assert.equal(done.state.buildings.find((x) => x.id === 'test_cot')?.status, 'active');

  // Drain resources and verify negative balance prevention
  const broke = {
    ...done.state,
    resources: { materials: 5, coins: 5, research: 0, xp: 0 },
  };
  const fail = placeBuilding(broke, 'workshop', 3, 3, 2000);
  assert.equal(fail.ok, false);
  if (!fail.ok) assert.equal(fail.code, 'INSUFFICIENT_RESOURCES');
});

test('upgrade, relocate, rotate, and demolish enforce requirements', () => {
  const city = createStarterCityState(1000);
  const hall = getBuildingAtTile(city, 6, 6);
  assert.ok(hall);
  assert.equal(hall.definitionId, 'town_hall');

  // Town Hall cannot be demolished
  const demoHall = demolishBuilding(city, hall.id, 1000);
  assert.equal(demoHall.ok, false);
  if (!demoHall.ok) assert.equal(demoHall.code, 'NOT_DEMOLISHABLE');

  // Upgrade cottage
  const cot = city.buildings.find((b) => b.definitionId === 'cottage');
  assert.ok(cot);
  const beforeMetrics = computeCityMetrics(city);
  const upg = upgradeBuilding(city, cot.id, 2000);
  assert.equal(upg.ok, true);
  if (!upg.ok) return;
  const afterMetrics = computeCityMetrics(upg.state);
  assert.ok(afterMetrics.population > beforeMetrics.population);

  // Rotate cottage
  const rot = rotateBuilding(upg.state, cot.id, 2500);
  assert.equal(rot.ok, true);
  if (!rot.ok) return;
  assert.equal(rot.state.buildings.find((b) => b.id === cot.id)?.rotation, 1);

  // Relocate cottage to open tile (4,4)
  const mov = relocateBuilding(rot.state, cot.id, 4, 4, 3000);
  assert.equal(mov.ok, true);
  if (!mov.ok) return;
  assert.equal(mov.state.buildings.find((b) => b.id === cot.id)?.x, 4);

  // Demolish cottage grants partial refund
  const dem = demolishBuilding(mov.state, cot.id, 3500);
  assert.equal(dem.ok, true);
  if (!dem.ok) return;
  assert.ok(dem.state.resources.materials > mov.state.resources.materials);
});

test('contribution ingestion deduplicates keys and applies daily caps & diminishing returns', () => {
  const city = createStarterCityState(1000);
  const events: ContributionEventInput[] = Array.from({ length: 14 }, (_, i) => ({
    externalKey: `demo_commit_${i}`,
    source: 'demo',
    type: 'commit',
    occurredAt: '2026-12-23T10:00:00Z',
    dayKey: '2026-12-23',
    repository: 'alza/devtown',
    summary: `Commit ${i}`,
  }));

  const first = ingestContributions(city, events, 'Batch 1', 2000);
  assert.equal(first.summary.ingested, 12); // Hard cap per day = 12
  assert.equal(first.summary.capped, 2);
  // First 6 full (6 * 20 = 120) + next 6 at 50% (6 * 10 = 60) = 180 materials
  assert.equal(first.summary.rewarded.materials, 180);

  // Re-syncing exact same batch yields 0 rewards
  const second = ingestContributions(first.state, events, 'Batch 1 Repeat', 3000);
  assert.equal(second.summary.ingested, 0);
  assert.equal(second.summary.deduplicated, 14);
  assert.equal(second.summary.rewarded.materials, 0);
  assert.equal(second.state.resources.materials, first.state.resources.materials);
});

test('territory expansion requires city level and resources', () => {
  const city = createStarterCityState(1000);
  const tooEarly = expandTerritory(city, 2000);
  assert.equal(tooEarly.ok, false);
  if (!tooEarly.ok) assert.equal(tooEarly.code, 'LEVEL_REQUIRED');

  const leveled = {
    ...city,
    level: 3,
    resources: { materials: 300, coins: 300, research: 100, xp: 320 },
  };
  const exp = expandTerritory(leveled, 2000);
  assert.equal(exp.ok, true);
  if (!exp.ok) return;
  assert.equal(exp.state.unlockedGridSize, 14);
});

test('persistence validation accepts valid snapshot and rejects tampered data', () => {
  const city = createStarterCityState(1000);
  const serialized = JSON.parse(JSON.stringify(city));
  assert.ok(validateCityState(serialized, 1000));

  const negative = {
    ...serialized,
    resources: { materials: -10, coins: 0, research: 0, xp: 0 },
  };
  assert.equal(validateCityState(negative, 1000), null);
  assert.equal(validateCityState({ bad: true }, 1000), null);
});

// DT-004 regression: validateCityState hardening (cases from DT-002 repro R1-R9).
const cloneStarter = (): Record<string, any> => JSON.parse(JSON.stringify(createStarterCityState(1000)));
test('regression DT-004 R1 import rejects NaN/Infinity-like balances (JSON null -> not number is rejected; 1e999 -> Infinity)', () => {
  const s = JSON.parse(JSON.stringify(cloneStarter()).replace(/"materials":\d+/, '"materials":1e999'));
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R2 import rejects building with prototype-key definitionId', () => {
  const s = cloneStarter(); s.buildings = [{ id: 'x', definitionId: 'toString', x: 0, y: 0, level: 1, rotation: 0, status: 'active', buildStartedAt: 0, buildEndsAt: 0 }];
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R3 import rejects building positioned outside the grid', () => {
  const s = cloneStarter(); const b = s.buildings[0]; assert.ok(b, 'starter has a building'); b.x = 999; b.y = -5;
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R4 import rejects building with non-numeric/negative level', () => {
  const s = cloneStarter(); s.buildings[0].level = -3;
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R5 import rejects tiles that are not tile objects', () => {
  const s = cloneStarter(); s.tiles = s.tiles.map(() => null);
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R6 import rejects non-string processedEventKeys / non-object ledger entries', () => {
  const s = cloneStarter(); s.processedEventKeys = [1, null]; s.ledger = [5];
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R7 import rejects unlockedGridSize larger than gridSize', () => {
  const s = cloneStarter(); s.unlockedGridSize = 9999;
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R8 import rejects two buildings on the same tile', () => {
  const s = cloneStarter(); s.buildings.push({ ...s.buildings[0], id: 'dup' });
  assert.equal(validateCityState(s, 1000), null);
});
test('regression DT-004 R9 import rejects a save whose level disagrees with xp', () => {
  const s = cloneStarter(); s.level = 99;
  assert.equal(validateCityState(s, 1000), null);
});

const commitEvent = (i: number, dayKey: string): ContributionEventInput => ({
  externalKey: `r11_commit_${i}`,
  source: 'demo',
  type: 'commit',
  occurredAt: `${dayKey}T10:00:00Z`,
  dayKey,
  repository: 'alza/devtown',
  summary: `Commit ${i}`,
});

test('R11 capped events are consumed: key persisted, forgone value recorded apart from awarded', () => {
  const events = Array.from({ length: 14 }, (_, i) => commitEvent(i, '2026-12-23'));
  const { state, summary } = ingestContributions(createStarterCityState(1000), events, 'b', 2000);
  assert.equal(summary.ingested, 12);
  assert.equal(summary.capped, 2);
  assert.equal(state.processedEventKeys.length, 14);
  assert.ok(state.processedEventKeys.includes('r11_commit_13'));
  assert.equal(summary.rewarded.materials, 180);
  assert.equal(summary.cappedForgone.materials, 20); // 2 events * 10 (diminished)
  assert.equal(state.dailyCappedCounts['2026-12-23']?.commit, 2);
  const cappedDetail = summary.details.filter((d) => d.status === 'capped');
  assert.equal(cappedDetail.length, 2);
  assert.deepEqual(cappedDetail[0]?.reward, {});
  assert.equal(cappedDetail[0]?.forgone?.materials, 10);
});

test('R11 replaying a capped event on a later day never rewards', () => {
  const day1 = Array.from({ length: 13 }, (_, i) => commitEvent(i, '2026-12-23'));
  const first = ingestContributions(createStarterCityState(1000), day1, 'b', 2000);
  const replayed = { ...commitEvent(12, '2026-12-24') };
  const second = ingestContributions(first.state, [replayed], 'b', 3000);
  assert.equal(second.summary.ingested, 0);
  assert.equal(second.summary.deduplicated, 1);
  assert.deepEqual(second.state.resources, first.state.resources);
});

test('R11 consumed capped keys survive a persistence round trip', () => {
  const events = Array.from({ length: 13 }, (_, i) => commitEvent(i, '2026-12-23'));
  const first = ingestContributions(createStarterCityState(1000), events, 'b', 2000);
  const restored = validateCityState(JSON.parse(JSON.stringify(first.state)), 1000);
  assert.ok(restored);
  if (!restored) return;
  const again = ingestContributions(restored, [commitEvent(12, '2026-12-25')], 'b', 4000);
  assert.equal(again.summary.ingested, 0);
  assert.equal(again.state.dailyCappedCounts['2026-12-23']?.commit, 1);
});
