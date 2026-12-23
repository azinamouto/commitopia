import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleValue } from '../src/bundle.ts';
import { BASELINE_CONFIG } from '../src/config/baseline.ts';
import { PROPOSED_CONFIG } from '../src/config/proposed.ts';
import { theoreticalMaxDay } from '../src/contributions.ts';
import { runExploits } from '../src/exploits.ts';
import { runSim } from '../src/simulate.ts';
import type { SimResult } from '../src/simulate.ts';
import { runTeamSim } from '../src/team.ts';
import { RESOURCE_KEYS } from '../src/types.ts';
import type { EconomyConfig } from '../src/types.ts';

const cache = new Map<string, SimResult>();
function sim(cfg: EconomyConfig, profile: string, seed = 1, days = 365): SimResult {
  const k = `${cfg.id}/${profile}/${seed}/${days}`;
  let r = cache.get(k);
  if (!r) {
    r = runSim(cfg, profile, { days, seed });
    cache.set(k, r);
  }
  return r;
}
const P = PROPOSED_CONFIG;
const B = BASELINE_CONFIG;
const reach = (r: SimResult, level: number) => r.summary.levelReachedOnDay[level];

test('simulation is deterministic: same config, profile and seed give identical output', () => {
  const a = JSON.stringify(runSim(P, 'regular', { days: 120, seed: 4 }));
  const b = JSON.stringify(runSim(P, 'regular', { days: 120, seed: 4 }));
  assert.equal(a, b);
  assert.notEqual(a, JSON.stringify(runSim(P, 'regular', { days: 120, seed: 5 })));
});

test('every profile keeps ledger invariants: reconciles, never negative, level never drops', () => {
  for (const cfg of [B, P]) {
    for (const p of ['zero', 'casual', 'regular', 'high', 'spammer', 'replayer', 'forger', 'alt']) {
      const r = sim(cfg, p, 1, 200);
      assert.equal(r.summary.ledgerReconciles, true, `${cfg.id}/${p}`);
      let lvl = 1;
      for (const d of r.daily) {
        for (const k of RESOURCE_KEYS) assert.ok(d.balance[k] >= 0 && Number.isInteger(d.balance[k]), `${cfg.id}/${p} day ${d.day} ${k}`);
        assert.ok(d.level >= lvl);
        lvl = d.level;
      }
    }
  }
});

test('zero-activity days earn no contribution reward and never reduce level or buildings', () => {
  const r = sim(P, 'casual', 1, 120); // casual has a scripted 21-day vacation on days 40-60
  for (let d = 40; d <= 60; d++) {
    const day = r.daily[d];
    assert.equal(day.active, false);
  }
  const before = r.daily[39];
  const after = r.daily[61];
  assert.ok(after.level >= before.level);
  assert.ok(after.buildings >= before.buildings);
  const zero = sim(P, 'zero');
  assert.equal(zero.summary.eventCounts.rewarded, 0);
  assert.equal(zero.summary.incomeByCategory.contribution, undefined);
  assert.equal(zero.summary.incomeByCategory.active_day_bonus, undefined);
});

test('a zero-activity player is not dead-ended: guided first builds reach level 2 and the city is playable', () => {
  const z = sim(P, 'zero');
  assert.ok((reach(z, 2) ?? 999) <= 5, 'level 2 reachable from first-build XP alone');
  assert.ok(z.summary.final.buildings >= 10);
  assert.equal(reach(z, 3), null, 'levels past onboarding need contributions');
});

test('baseline dead end: a commit-only style casual developer is starved of coins', () => {
  const r = sim(B, 'casual');
  assert.ok(r.summary.blockedBy.coins > 200, `coin-blocked days: ${r.summary.blockedBy.coins}`);
});

test('proposed pacing targets (days to level, 365-day horizon)', () => {
  const casual = sim(P, 'casual');
  const regular = sim(P, 'regular');
  const high = sim(P, 'high');
  assert.ok((reach(casual, 5) ?? 999) <= 180, `casual L5 ${reach(casual, 5)}`);
  assert.ok((reach(casual, 7) ?? 999) <= 365, `casual L7 ${reach(casual, 7)}`);
  assert.ok((reach(regular, 7) ?? 999) <= 90, `regular L7 ${reach(regular, 7)}`);
  assert.ok((reach(regular, 10) ?? 999) <= 250, `regular L10 ${reach(regular, 10)}`);
  assert.ok((reach(high, 10) ?? 999) <= 90, `high L10 ${reach(high, 10)}`);
  assert.ok((reach(high, 10) ?? 0) >= 30, `high L10 not instant: ${reach(high, 10)}`);
  assert.ok((reach(high, 7) ?? 0) >= 10, `high L7 not instant: ${reach(high, 7)}`);
});

test('proposed income spread between profiles stays bounded', () => {
  const c = sim(P, 'casual').summary.incomeValuePerDay.overall;
  const r = sim(P, 'regular').summary.incomeValuePerDay.overall;
  const h = sim(P, 'high').summary.incomeValuePerDay.overall;
  assert.ok(c > 0 && r > c && h > r);
  assert.ok(h / c <= 12, `high:casual ${(h / c).toFixed(1)}`);
  assert.ok(h / r <= 3, `high:regular ${(h / r).toFixed(1)}`);
});

test('baseline income spread is larger than the proposal (fairness regression check)', () => {
  const ratio = (cfg: EconomyConfig) => sim(cfg, 'high').summary.incomeValuePerDay.overall / sim(cfg, 'casual').summary.incomeValuePerDay.overall;
  assert.ok(ratio(P) < ratio(B));
});

test('no unbounded inflation: unspent stock stays within a bounded number of days of income', () => {
  for (const [p, limit] of [['casual', 60], ['regular', 90], ['high', 140]] as const) {
    const r = sim(P, p);
    assert.ok(r.summary.finalStockInDaysOfIncome <= limit, `${p}: ${r.summary.finalStockInDaysOfIncome} days`);
  }
});

test('passive dividends never dominate: at most half of a casual developer income, a minority for active ones', () => {
  const share = (p: string) => {
    const s = sim(P, p).summary;
    const val = (c: string) => (s.incomeByCategory[c] ? bundleValue(s.incomeByCategory[c], P.valueWeights) : 0);
    const total = val('contribution') + val('active_day_bonus') + val('dividend') + val('level_reward');
    return val('dividend') / total;
  };
  assert.ok(share('casual') <= 0.5, `casual ${share('casual')}`);
  assert.ok(share('regular') <= 0.3, `regular ${share('regular')}`);
  assert.ok(share('high') <= 0.15, `high ${share('high')}`);
});

test('spam never exceeds the cap ceiling and capped replays are never rewarded', () => {
  const r = sim(P, 'spammer');
  const s = r.summary;
  const val = (c: string) => (s.incomeByCategory[c] ? bundleValue(s.incomeByCategory[c], P.valueWeights) : 0);
  const perDay = (val('contribution') + val('active_day_bonus')) / s.days;
  assert.ok(perDay <= bundleValue(theoreticalMaxDay(P), P.valueWeights));
  assert.ok(s.eventCounts.capped > 10000, 'spam is mostly consumed');
  assert.ok(s.eventCounts.replay_of_capped > 0, 'replayed capped events are recognised');
});

test('re-syncing all history every day earns exactly what normal syncing earns', () => {
  for (const cfg of [B, P]) {
    const normal = sim(cfg, 'regular', 1);
    const replay = sim(cfg, 'replayer', 1);
    const v = (r: SimResult) => RESOURCE_KEYS.map((k) => (r.summary.incomeByCategory.contribution ?? { [k]: 0 })[k]);
    assert.deepEqual(v(replay), v(normal), cfg.id);
  }
});

test('forged bonus events earn nothing beyond a zero-activity account in the proposal', () => {
  const f = sim(P, 'forger').summary.incomeValuePerDay.overall;
  const z = sim(P, 'zero').summary.incomeValuePerDay.overall;
  assert.equal(f, z);
  assert.ok(sim(B, 'forger').summary.incomeValuePerDay.overall > 50, 'baseline accepts forged bonus events');
});

test('exploit scorecard: each baseline hole is closed or bounded in the proposal', () => {
  const rows = Object.fromEntries(runExploits(B, P).map((r) => [r.id, r]));
  assert.ok(rows.X1.baseline > 5000 && rows.X1.proposed <= 100);
  assert.ok(rows.X3.baseline <= 1.01 && rows.X3.proposed <= 1.01);
  assert.equal(rows.X4.baseline, 0);
  assert.equal(rows.X4.proposed, 0);
  assert.ok(rows.X5.baseline > 10000 && rows.X5.proposed === 0);
  assert.ok(rows.X6.baseline >= 10 * rows.X6.proposed);
  assert.ok(rows.X7.baseline >= 100 * rows.X7.proposed);
});

test('team economy: donations are conserved, nothing is minted by donating, free riders stay bounded', () => {
  const t = runTeamSim(P, ['high', 'regular', 'casual', 'casual'], { days: 120, seed: 1, donatePct: 20 });
  assert.equal(t.conserved, true);
  assert.equal(t.receivedValue, t.donatedValue, '100% pass-through: no fee, no bonus');
  const none = runTeamSim(P, ['high', 'regular'], { days: 60, seed: 1, donatePct: 0 });
  assert.equal(none.donatedValue, 0);
  assert.equal(none.receivedValue, 0);
  const riders = runTeamSim(P, ['high', 'zero', 'zero', 'zero'], { days: 120, seed: 1, donatePct: 20 });
  assert.equal(riders.topDonorShare, 1);
  assert.equal(riders.shipWeeksPaid, 0, 'ship-week bonus needs half the members active');
});

test('team ship-week bonus is bounded per week regardless of team size', () => {
  const days = 140;
  const small = runTeamSim(P, ['regular', 'regular'], { days, seed: 1, donatePct: 20 });
  const big = runTeamSim(P, ['regular', 'regular', 'regular', 'regular', 'regular', 'regular', 'regular', 'regular'], { days, seed: 1, donatePct: 20 });
  assert.ok(small.shipWeeksPaid <= days / 7);
  assert.ok(big.shipWeeksPaid <= days / 7);
  assert.ok(big.shipWeeksPaid === small.shipWeeksPaid || Math.abs(big.shipWeeksPaid - small.shipWeeksPaid) <= 3);
});
