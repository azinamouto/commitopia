import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_CATALOG,
  LEDGER_RETAIN_ENTRIES,
  createStarterCityState,
  demolishBuilding,
  ingestContributions,
  placeBuilding,
  postToLedger,
  reconcileLedger,
  upgradeBuilding,
  validateCatalog,
} from './index';
import type { Catalog } from './index';
import type { CityState, ContributionEventInput } from '../contracts';

const grant = (key: string, materials = 1) => ({
  key,
  category: 'grant' as const,
  delta: { materials },
  reason: 'test',
  source: 'game_action' as const,
  nowMs: 1000,
});

test('ledger: a replayed key is rejected and leaves the state untouched', () => {
  const city = createStarterCityState(1000);
  const first = postToLedger(city, grant('k1', 10));
  assert.ok(first.ok);
  if (!first.ok) return;
  const again = postToLedger(first.state, grant('k1', 10));
  assert.deepEqual(again, { ok: false, code: 'DUPLICATE_KEY' });
  assert.equal(first.state.resources.materials, city.resources.materials + 10);
});

test('ledger: overspend and non-integer deltas are rejected without partial application', () => {
  const city = createStarterCityState(1000);
  const over = postToLedger(city, { ...grant('k2'), delta: { materials: -1, coins: -(city.resources.coins + 1) } });
  assert.deepEqual(over, { ok: false, code: 'INSUFFICIENT_FUNDS' });
  for (const bad of [0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 2]) {
    const r = postToLedger(city, { ...grant('k3'), delta: { coins: bad } });
    assert.deepEqual(r, { ok: false, code: 'INVALID_DELTA' });
  }
  // Rejected postings must not consume the key.
  assert.ok(postToLedger(city, grant('k3')).ok);
});

test('ledger: 3000 random operations never go negative and always reconcile', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  let city: CityState = createStarterCityState(1000);
  let accepted = 0;
  for (let i = 0; i < 3000; i++) {
    const key = `fuzz_${Math.floor(rnd() * 2000)}`;
    const delta = {
      materials: Math.floor(rnd() * 80) - 40,
      coins: Math.floor(rnd() * 80) - 40,
      xp: Math.floor(rnd() * 5),
    };
    const r = postToLedger(city, { ...grant(key), delta });
    if (r.ok) {
      city = r.state;
      accepted++;
    }
    for (const v of Object.values(city.resources)) assert.ok(v >= 0 && Number.isInteger(v));
  }
  assert.ok(accepted > 100);
  assert.deepEqual(reconcileLedger(city), { ok: true });
});

test('ledger: compaction bounds the entries but keeps every key for idempotency', () => {
  let city: CityState = createStarterCityState(1000);
  const total = LEDGER_RETAIN_ENTRIES + 25;
  for (let i = 0; i < total; i++) {
    const r = postToLedger(city, grant(`bulk_${i}`));
    assert.ok(r.ok);
    if (r.ok) city = r.state;
  }
  assert.equal(city.ledger.length, LEDGER_RETAIN_ENTRIES);
  assert.equal(city.ledgerCompacted, total + 1 - LEDGER_RETAIN_ENTRIES);
  assert.deepEqual(postToLedger(city, grant('bulk_0')), { ok: false, code: 'DUPLICATE_KEY' });
  assert.deepEqual(reconcileLedger(city), { ok: true });
});

test('ledger: reconcile detects a tampered balance and a broken chain', () => {
  const city = createStarterCityState(1000);
  const r = postToLedger(city, grant('k4', 5));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(reconcileLedger({ ...r.state, resources: { ...r.state.resources, coins: r.state.resources.coins + 1 } }).ok, false);
  const forged = { ...r.state, ledger: [{ ...r.state.ledger[0], delta: { materials: 6 } }, ...r.state.ledger.slice(1)] };
  assert.equal(reconcileLedger(forged).ok, false);
});

test('actions: build, demolish and ingest keep the ledger reconciled', () => {
  let city = createStarterCityState(1000);
  const built = placeBuilding(city, 'cottage', 4, 4, 2000, 'cot_a');
  assert.ok(built.ok);
  if (!built.ok) return;
  // Still constructing: upgrade is rejected.
  assert.equal(upgradeBuilding(built.state, 'cot_a', 3000).ok, false);
  const gone = demolishBuilding(built.state, 'cot_a', 3500);
  assert.ok(gone.ok);
  if (!gone.ok) return;
  city = gone.state;
  const ev: ContributionEventInput = {
    externalKey: 'led_commit_1',
    source: 'demo',
    type: 'commit',
    occurredAt: '2026-12-23T10:00:00Z',
    dayKey: '2026-12-23',
    repository: 'alza/devtown-web',
    summary: 'x',
  };
  city = ingestContributions(city, [ev], 'b', 4000).state;
  assert.deepEqual(reconcileLedger(city), { ok: true });
});

test('actions: demolish idempotency key does not depend on time', () => {
  const built = placeBuilding(createStarterCityState(1000), 'park', 4, 4, 2000, 'park_a');
  assert.ok(built.ok);
  if (!built.ok) return;
  const a = demolishBuilding(built.state, 'park_a', 5000);
  const b = demolishBuilding(built.state, 'park_a', 9000);
  assert.ok(a.ok && b.ok);
  if (!a.ok || !b.ok) return;
  assert.equal(a.state.ledger[0].idempotencyKey, 'demolish_park_a');
  assert.equal(b.state.ledger[0].idempotencyKey, 'demolish_park_a');
  // A replay on the already-demolished state is refused, never refunded twice.
  assert.equal(demolishBuilding(a.state, 'park_a', 6000).ok, false);
});

test('catalog: the shipped catalog validates', () => {
  assert.deepEqual(validateCatalog(), []);
});

test('catalog: validator rejects bad entries', () => {
  const cases: Array<[string, (c: Catalog) => void]> = [
    ['negative cost', (c) => { c.buildings.cottage.cost = { materials: -1 }; }],
    ['fractional cost', (c) => { c.buildings.cottage.cost = { coins: 1.5 }; }],
    ['zero footprint', (c) => { c.buildings.cottage.footprint = { width: 0, height: 1 }; }],
    ['unlock beyond max city level', (c) => { c.buildings.house.unlockLevel = 99; }],
    ['maxLevel 0', (c) => { c.buildings.house.maxLevel = 0; }],
    ['upgrade multiplier below 1', (c) => { c.buildings.house.upgradeCostMultiplier = 0.5; }],
    ['negative build xp', (c) => { c.buildings.house.xpOnBuild = -1; }],
    ['no terrain', (c) => { c.buildings.house.allowedTerrain = []; }],
    ['upgradeable road', (c) => { c.buildings.road.maxLevel = 3; }],
    ['mismatched id', (c) => { c.buildings.house.id = 'cottage'; }],
    ['non-increasing levels', (c) => { c.levels = c.levels.map((l, i) => (i === 2 ? { ...l, xpRequired: 1 } : l)); }],
    ['xp level reward', (c) => { c.levels = c.levels.map((l, i) => (i === 1 ? { ...l, reward: { xp: 5 } } : l)); }],
    ['hard cap below soft cap', (c) => { c.rewards.commit = { ...c.rewards.commit, hardCapPerDay: 1 }; }],
    ['multiplier above 1', (c) => { c.rewards.commit = { ...c.rewards.commit, diminishedMultiplier: 2 }; }],
    ['refund above 100', (c) => { c.refundPct = { materials: 150, coins: 40 }; }],
    ['unreachable expansion level', (c) => { c.expansion = c.expansion.map((t, i) => (i === 1 ? { ...t, requiredLevel: 99 } : t)); }],
    ['negative initial resources', (c) => { c.initialResources = { ...c.initialResources, coins: -5 }; }],
  ];
  for (const [name, mutate] of cases) {
    const c: Catalog = structuredClone(CURRENT_CATALOG);
    mutate(c);
    assert.ok(validateCatalog(c).length > 0, `validator accepted: ${name}`);
  }
});
