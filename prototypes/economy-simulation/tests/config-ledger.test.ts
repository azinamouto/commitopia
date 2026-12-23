import test from 'node:test';
import assert from 'node:assert/strict';
import { BASELINE_CONFIG } from '../src/config/baseline.ts';
import { PROPOSED_CONFIG } from '../src/config/proposed.ts';
import { validateConfig } from '../src/config/validate.ts';
import { Ledger } from '../src/ledger.ts';
import { Rng } from '../src/rng.ts';
import type { EconomyConfig } from '../src/types.ts';

const clone = (c: EconomyConfig): EconomyConfig => structuredClone(c);

test('both shipped configs validate', () => {
  assert.deepEqual(validateConfig(BASELINE_CONFIG), []);
  assert.deepEqual(validateConfig(PROPOSED_CONFIG), []);
});

test('validator rejects bad entries', () => {
  const cases: Array<[string, (c: EconomyConfig) => void]> = [
    ['negative cost', (c) => (c.buildings.cottage.cost = { materials: -1 })],
    ['fractional cost', (c) => (c.buildings.cottage.cost = { materials: 1.5 })],
    ['non-ascending levels', (c) => (c.levels[2].xpRequired = c.levels[1].xpRequired)],
    ['level 1 not at zero xp', (c) => (c.levels[0].xpRequired = 5)],
    ['xp level reward (loop)', (c) => (c.levels[1].reward = { xp: 10 })],
    ['unlock level beyond max', (c) => (c.buildings.tech_hq.unlockLevel = 99)],
    ['tiers not increasing', (c) => (c.rewards.commit.tiers = [{ upTo: 5, pct: 100 }, { upTo: 5, pct: 50 }])],
    ['tier pct rising', (c) => (c.rewards.commit.tiers = [{ upTo: 3, pct: 50 }, { upTo: 6, pct: 100 }])],
    ['empty tiers', (c) => (c.rewards.commit.tiers = [])],
    ['refund above 100', (c) => (c.refunds.coinsPct = 120)],
    ['team mints on donation', (c) => (c.team.donationPassThroughPct = 150)],
    ['dividend caps wrong length', (c) => c.dividends && (c.dividends.capsByLevel = c.dividends.capsByLevel.slice(1))],
    ['dividend caps decrease', (c) => c.dividends && (c.dividends.capsByLevel[5].coins = 0)],
    ['upgrade needs unreachable level', (c) => (c.upgrades.requiredCityLevel[3] = 99)],
    ['expansion bigger than map', (c) => (c.expansion[1].size = 99)],
    ['non-positive budget', (c) => (c.dailyValueBudget = 0)],
  ];
  for (const [name, mutate] of cases) {
    const c = clone(PROPOSED_CONFIG);
    mutate(c);
    assert.ok(validateConfig(c).length > 0, `expected an error for: ${name}`);
  }
});

test('ledger: replayed key is a no-op', () => {
  const l = new Ledger({ materials: 10, coins: 10, research: 0, xp: 0 });
  assert.deepEqual(l.apply('a', 'grant', { coins: 5 }), { ok: true });
  assert.deepEqual(l.apply('a', 'grant', { coins: 5 }), { ok: false, code: 'DUPLICATE_KEY' });
  assert.equal(l.balance.coins, 15);
  assert.equal(l.entries.length, 1);
});

test('ledger: failed spend leaves balance and entries untouched', () => {
  const l = new Ledger({ materials: 10, coins: 10, research: 0, xp: 0 });
  const before = JSON.stringify(l);
  assert.deepEqual(l.apply('s', 'spend', { materials: -5, coins: -11 }), { ok: false, code: 'INSUFFICIENT_FUNDS' });
  assert.equal(JSON.stringify(l), before);
  // The same key may be retried once funds exist: a failed spend does not burn its key.
  assert.deepEqual(l.apply('s', 'spend', { materials: -5, coins: -10 }), { ok: true });
});

test('ledger: boundary spend to exactly zero is allowed, one more is not', () => {
  const l = new Ledger({ materials: 3, coins: 0, research: 0, xp: 0 });
  assert.equal(l.apply('a', 'spend', { materials: -3 }).ok, true);
  assert.equal(l.apply('b', 'spend', { materials: -1 }).ok, false);
  assert.equal(l.balance.materials, 0);
});

test('ledger: random operations never go negative and always reconcile', () => {
  const rng = new Rng(99);
  const l = new Ledger({ materials: 100, coins: 100, research: 10, xp: 0 });
  for (let i = 0; i < 5000; i++) {
    const sign = rng.chance(0.5) ? 1 : -1;
    l.apply(`k${rng.int(0, 3000)}`, 'fuzz', { materials: sign * rng.int(0, 60), coins: sign * rng.int(0, 60), research: sign * rng.int(0, 5) });
    for (const v of Object.values(l.balance)) assert.ok(Number.isInteger(v) && v >= 0);
  }
  assert.deepEqual(l.reconcile(), { ok: true });
});
