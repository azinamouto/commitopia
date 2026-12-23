import test from 'node:test';
import assert from 'node:assert/strict';
import { addBuilding, canPlace, computeMetrics, dailyDividend, newCity } from '../src/city.ts';
import { BASELINE_CONFIG } from '../src/config/baseline.ts';
import { PROPOSED_CONFIG } from '../src/config/proposed.ts';
import { Player, upgradeCost } from '../src/player.ts';
import { Rng } from '../src/rng.ts';
import { BUILDING_IDS } from '../src/types.ts';
import type { BuildingId } from '../src/types.ts';
import { xpChurn } from '../src/exploits.ts';

const cfg = PROPOSED_CONFIG;
const RICH = { materials: 100000, coins: 100000, research: 10000, xp: 0 };

test('road connectivity: a house next to the Town Hall network works, a disconnected one is halved', () => {
  const linked = newCity(cfg);
  addBuilding(cfg, linked, 'road', 5, 6, 1); // touches the Town Hall (6,6)
  addBuilding(cfg, linked, 'road', 5, 7, 1);
  addBuilding(cfg, linked, 'house', 4, 6, 1); // touches road (5,6)
  const far = newCity(cfg);
  addBuilding(cfg, far, 'house', 3, 3, 1); // no road at all
  const a = computeMetrics(cfg, linked);
  const b = computeMetrics(cfg, far);
  assert.equal(a.connectedPct, 100);
  assert.ok(b.connectedPct < 100);
  assert.ok(a.capacity > b.capacity, 'a connected house adds full capacity');
  assert.equal(b.capacity - computeMetrics(cfg, newCity(cfg)).capacity, 7, 'disconnected house gives 50% of 14');
});

test('removing the only connecting road lowers population capacity (predictable change)', () => {
  const city = newCity(cfg);
  const road = addBuilding(cfg, city, 'road', 5, 6, 1);
  addBuilding(cfg, city, 'house', 4, 6, 1);
  const before = computeMetrics(cfg, city).capacity;
  city.buildings.delete(road.uid);
  city.occ[6 * city.gridMax + 5] = 0;
  assert.ok(computeMetrics(cfg, city).capacity < before);
});

test('service coverage: a park within reach raises happiness, one outside reach does not', () => {
  const mk = (px: number) => {
    const c = newCity(cfg);
    for (const [x, y] of [[5, 6], [5, 7], [4, 6], [4, 5]] as const) addBuilding(cfg, c, 'road', x, y, 1);
    addBuilding(cfg, c, 'house', 3, 6, 1);
    addBuilding(cfg, c, 'road', 3, 5, 1);
    addBuilding(cfg, c, 'park', px, 5, 1);
    return computeMetrics(cfg, c);
  };
  assert.ok(mk(2).coveragePct.park > mk(13).coveragePct.park);
  assert.ok(mk(2).happiness >= mk(13).happiness);
});

test('power deficit lowers productivity and happiness', () => {
  const c = newCity(cfg);
  for (const [x, y] of [[5, 6], [5, 7], [5, 8], [6, 8], [7, 8]] as const) addBuilding(cfg, c, 'road', x, y, 1);
  addBuilding(cfg, c, 'studio', 3, 6, 1);
  addBuilding(cfg, c, 'studio', 6, 9, 1);
  const noPower = computeMetrics(cfg, c);
  addBuilding(cfg, c, 'power_plant', 4, 8, 1);
  addBuilding(cfg, c, 'power_plant', 4, 9, 1);
  const withPower = computeMetrics(cfg, c);
  assert.ok(withPower.powerSatisfactionPct > noPower.powerSatisfactionPct);
  assert.ok(withPower.productivity >= noPower.productivity);
});

test('metrics stay bounded and finite for random layouts (no overflow, no invalid indicators)', () => {
  for (const config of [BASELINE_CONFIG, cfg]) {
    const rng = new Rng(7);
    for (let round = 0; round < 40; round++) {
      const city = newCity(config, rng.chance(0.5) ? 12 : 16);
      for (let i = 0; i < 60; i++) {
        const id = BUILDING_IDS[rng.int(0, BUILDING_IDS.length - 1)] as BuildingId;
        if (id === 'town_hall') continue;
        const def = config.buildings[id];
        const x = rng.int(0, 15);
        const y = rng.int(0, 15);
        if (canPlace(city, def, x, y)) addBuilding(config, city, id, x, y, rng.int(1, def.maxLevel));
      }
      const m = computeMetrics(config, city);
      for (const v of [m.population, m.capacity, m.jobs, m.productivity, m.prosperity]) assert.ok(Number.isFinite(v) && v >= 0 && Number.isInteger(v), `${config.id} ${v}`);
      assert.ok(m.happiness >= 0 && m.happiness <= 100);
      assert.ok(m.population <= m.capacity);
      for (const v of Object.values(m.coveragePct)) assert.ok(v >= 0 && v <= 100);
      assert.ok(m.powerSatisfactionPct >= 0 && m.powerSatisfactionPct <= 100);
    }
  }
});

test('dividends are capped by city level and zero without a config', () => {
  const c = newCity(cfg);
  for (let i = 0; i < 12; i++) addBuilding(cfg, c, 'workshop', 2 + (i % 4), 2 + Math.floor(i / 4) * 2, 1);
  const m = computeMetrics(cfg, c);
  const d1 = dailyDividend(cfg.dividends, { ...m, prosperity: 1e6, productivity: 1e6 }, 1);
  assert.deepEqual(d1, { materials: 5, coins: 5, research: 0, xp: 0 });
  assert.deepEqual(dailyDividend(null, m, 5), { materials: 0, coins: 0, research: 0, xp: 0 });
  assert.equal(dailyDividend(cfg.dividends, { ...m, prosperity: 1e6, productivity: 1e6 }, 99).coins, 32, 'level beyond the table clamps to the top cap');
});

test('build charges exactly once, rejects unaffordable and locked builds without changing balance', () => {
  const p = new Player(cfg);
  const before = { ...p.balance };
  assert.equal(p.build('apartment', 2, 2, 't1').ok, false); // locked at L1
  assert.deepEqual(p.balance, before);
  const p2 = new Player(cfg, 100, { materials: 10, coins: 10, research: 0, xp: 0 });
  assert.deepEqual(p2.build('cottage', 2, 2, 't').ok, false);
  assert.deepEqual(p2.balance, { materials: 10, coins: 10, research: 0, xp: 0 });
  assert.equal(p.build('cottage', 2, 2, 'same').ok, true);
  const afterOnce = { ...p.balance };
  assert.equal(p.build('cottage', 3, 2, 'same').ok, false, 'same idempotency tag cannot charge twice');
  assert.deepEqual(p.balance, afterOnce);
  assert.deepEqual(p.ledger.reconcile(), { ok: true });
});

test('upgrade level gate and max level', () => {
  const p = new Player(cfg, 100, RICH);
  const uid = (p.build('cottage', 2, 2, 'c') as { uid: number }).uid;
  p.grant('xp_to_l4', 'test', { xp: 700 }); // city level 4: L3 allowed, L4 not (needs 6)
  assert.equal(p.level, 4);
  assert.equal(p.upgrade(uid).ok, true);
  assert.equal(p.upgrade(uid).ok, true);
  assert.deepEqual(p.upgrade(uid), { ok: false, code: 'LEVEL_REQUIRED' });
  p.grant('xp_to_l10', 'test', { xp: 20000 });
  assert.equal(p.upgrade(uid).ok, true);
  assert.equal(p.upgrade(uid).ok, true);
  assert.deepEqual(p.upgrade(uid), { ok: false, code: 'MAX_LEVEL' });
});

test('demolish refunds strictly less than the build cost (no resource loop)', () => {
  for (const config of [BASELINE_CONFIG, cfg]) {
    for (const id of BUILDING_IDS) {
      const def = config.buildings[id];
      if (!def.demolishable || def.unlockLevel > 1) continue;
      const p = new Player(config, 100, RICH);
      const before = { ...p.balance };
      const r = p.build(id, 2, 2, 'x');
      if (!r.ok || r.uid === undefined) continue;
      p.demolish(r.uid);
      const lost = before.materials - p.balance.materials + (before.coins - p.balance.coins);
      assert.ok(lost > 0, `${config.id} ${id} must be a net cost`);
    }
  }
});

test('level rewards are granted once even if XP is granted in many small steps', () => {
  const p = new Player(cfg, 100, { materials: 0, coins: 0, research: 0, xp: 0 });
  for (let i = 0; i < 140; i++) p.grant(`xp${i}`, 'test', { xp: 20 });
  assert.equal(p.level, 7);
  const rewards = p.ledger.entries.filter((e) => e.category === 'level_reward');
  assert.equal(new Set(rewards.map((r) => r.key)).size, rewards.length);
  assert.equal(rewards.length, 6);
});

test('dividend settlement is idempotent per day and catch-up is bounded', () => {
  const p = new Player(cfg);
  p.settleDividends(0);
  const n = p.ledger.entries.length;
  p.settleDividends(0);
  assert.equal(p.ledger.entries.length, n, 'same day twice does not pay twice');
  p.settleDividends(100);
  const paid = p.ledger.entries.filter((e) => e.category === 'dividend').length;
  assert.ok(paid <= 1 + (cfg.dividends?.maxCatchUpDays ?? 0));
});

test('build/demolish XP farming works in the baseline and is shut in the proposal', () => {
  const base = Math.max(...(['cottage', 'workshop', 'park', 'power_plant', 'road'] as const).map((id) => xpChurn(BASELINE_CONFIG, id, 300).xp));
  const prop = Math.max(...(['cottage', 'workshop', 'park', 'power_plant', 'road'] as const).map((id) => xpChurn(cfg, id, 300).xp));
  assert.ok(base > 1900, `baseline churn reaches level 7 XP (${base})`);
  assert.ok(prop <= 30, `proposed pays only the first build (${prop})`);
});

test('upgrade cost is monotonic and the proposal charges extra research from level 3', () => {
  for (const id of BUILDING_IDS) {
    const def = cfg.buildings[id];
    let prev = -1;
    for (let l = 1; l < def.maxLevel; l++) {
      const c = upgradeCost(cfg, id, l);
      const v = (c.materials ?? 0) + (c.coins ?? 0) + (c.research ?? 0);
      assert.ok(v >= prev, `${id} L${l}`);
      prev = v;
    }
  }
  assert.ok((upgradeCost(cfg, 'cottage', 2).research ?? 0) > 0);
  assert.equal(upgradeCost(cfg, 'cottage', 1).research ?? 0, 0);
});



