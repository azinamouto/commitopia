import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleValue } from '../src/bundle.ts';
import { PROPOSED_CONFIG } from '../src/config/proposed.ts';
import { BASELINE_CONFIG } from '../src/config/baseline.ts';
import { hardCap, ingest, newContribState, theoreticalMaxDay } from '../src/contributions.ts';
import type { ContributionEvent } from '../src/contributions.ts';
import type { EconomyConfig, RewardedType } from '../src/types.ts';

const cfg = PROPOSED_CONFIG;
const commits = (n: number, day: number, tag = 'c'): ContributionEvent[] =>
  Array.from({ length: n }, (_, i) => ({ key: `${tag}:${day}:${i}`, type: 'commit', day }));
const sum = (c: EconomyConfig, grants: { reward: Parameters<typeof bundleValue>[0] }[]) => grants.reduce((a, g) => a + bundleValue(g.reward, c.valueWeights), 0);

test('diminishing tiers: n-th commit of a day pays the configured pct, then 0', () => {
  const st = newContribState();
  const res = ingest(cfg, st, commits(12, 0), 0);
  const mats = res.grants.filter((g) => g.category === 'contribution').map((g) => g.reward.materials);
  assert.deepEqual(mats, [20, 20, 20, 10, 10, 10, 5, 5, 5]);
  assert.equal(res.counts.rewarded, 9);
  assert.equal(res.counts.capped, 3);
  assert.equal(hardCap(cfg, 'commit'), 9);
});

test('capped events are consumed: replaying them on the same day, later days, or in new batches earns nothing', () => {
  const st = newContribState();
  const batch = commits(12, 0);
  const first = ingest(cfg, st, batch, 0);
  const firstValue = sum(cfg, first.grants);
  let later = 0;
  const replayCounts = { replay_of_capped: 0, duplicate: 0 };
  for (const receivedDay of [0, 1, 2, 5, 9]) {
    const r = ingest(cfg, st, batch, receivedDay);
    later += sum(cfg, r.grants);
    replayCounts.replay_of_capped += r.counts.replay_of_capped;
    replayCounts.duplicate += r.counts.duplicate;
  }
  assert.ok(firstValue > 0);
  assert.equal(later, 0);
  assert.equal(replayCounts.replay_of_capped, 3 * 5, 'the 3 capped events are recognised as consumed each time');
  assert.equal(replayCounts.duplicate, 9 * 5);
});

test('a capped event does not spill into the next day, even when sent on the next day', () => {
  const st = newContribState();
  ingest(cfg, st, commits(9, 0), 0); // day 0 caps filled
  const spill = ingest(cfg, st, commits(1, 0, 'late'), 1); // belongs to day 0, arrives on day 1
  assert.equal(spill.counts.capped, 1);
  assert.equal(spill.grants.length, 0);
  const fresh = ingest(cfg, st, commits(1, 1, 'new'), 1);
  assert.equal(fresh.counts.rewarded, 1);
});

test('consumed capped event stays consumed even after the cap window of its day moves on', () => {
  const st = newContribState();
  const evs = commits(10, 0);
  ingest(cfg, st, evs, 0);
  const lastKey = evs[9].key;
  assert.ok(st.consumed.has(lastKey) && st.cappedKeys.has(lastKey));
  const again = ingest(cfg, st, [evs[9]], 3);
  assert.equal(again.counts.replay_of_capped, 1);
  assert.equal(again.grants.length, 0);
});

test('one day never pays more than the theoretical ceiling, however many events arrive', () => {
  for (const c of [BASELINE_CONFIG, cfg]) {
    const st = newContribState();
    const events: ContributionEvent[] = [];
    for (const type of Object.keys(c.rewards) as RewardedType[]) for (let i = 0; i < 500; i++) events.push({ key: `${type}:${i}`, type, day: 0 });
    events.push({ key: 'bonus', type: 'active_day_bonus', day: 0 });
    const res = ingest(c, st, events, 0);
    const total = sum(c, res.grants);
    assert.ok(total <= bundleValue(theoreticalMaxDay(c), c.valueWeights) + 1e-9, c.id);
  }
});

test('derived active-day bonus: not claimable by clients, paid once per day, needs a meaningful day', () => {
  const st = newContribState();
  const forged = ingest(cfg, st, [{ key: 'f', type: 'active_day_bonus', day: 0 }], 0);
  assert.equal(forged.counts.rejected_type, 1);
  assert.equal(forged.grants.length, 0);

  const one = ingest(cfg, st, commits(1, 1), 1); // 1 commit is below minDayValue
  assert.equal(one.grants.filter((g) => g.category === 'active_day_bonus').length, 0);
  const more = ingest(cfg, st, commits(3, 1, 'm'), 1);
  assert.equal(more.grants.filter((g) => g.category === 'active_day_bonus').length, 1);
  const again = ingest(cfg, st, commits(2, 1, 'z'), 1);
  assert.equal(again.grants.filter((g) => g.category === 'active_day_bonus').length, 0);
});

test('weekly-consistency scaling is bounded by maxScalePct and a gap day removes nothing', () => {
  const st = newContribState();
  const bonuses: number[] = [];
  for (let d = 0; d < 12; d++) {
    if (d === 6) continue; // zero-activity day
    const r = ingest(cfg, st, commits(4, d, `d${d}`), d);
    bonuses.push(r.grants.find((g) => g.category === 'active_day_bonus')?.reward.coins ?? 0);
  }
  const base = cfg.activeDay.base.coins;
  const max = Math.round((base * cfg.activeDay.maxScalePct) / 100);
  assert.ok(bonuses.every((b) => b >= base && b <= max));
  assert.equal(Math.max(...bonuses), max);
});

test('ingestion window: stale history is expired, near-future is held, far-future is rejected', () => {
  const st = newContribState();
  const old = ingest(cfg, st, commits(3, 0, 'old'), 100);
  assert.equal(old.counts.expired, 3);
  assert.equal(old.grants.length, 0);
  assert.ok(!st.consumed.has('old:0:0'), 'expired events are rejected, not consumed');
  const far = ingest(cfg, st, commits(3, 105, 'far'), 100);
  assert.equal(far.counts.future, 3);
  const near = ingest(cfg, st, commits(1, 101, 'near'), 100);
  assert.equal(near.counts.rewarded, 1);
});

test('daily value budget caps and consumes the overflow', () => {
  const c: EconomyConfig = { ...structuredClone(cfg), dailyValueBudget: 60 };
  const st = newContribState();
  const res = ingest(c, st, commits(9, 0), 0);
  assert.ok(sum(c, res.grants.filter((g) => g.category === 'contribution')) <= 60);
  assert.ok(res.counts.capped > 0);
  assert.equal(ingest(c, st, commits(9, 0), 5).grants.length, 0);
});

test('ingestion is deterministic', () => {
  const run = () => JSON.stringify(ingest(cfg, newContribState(), [...commits(12, 0), ...commits(12, 1, 'b')], 1));
  assert.equal(run(), run());
});
