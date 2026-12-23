import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { claimKey, namespaceOf, utcDayKey } from '../src/keys';
import { deriveActiveDays, grantRequestsFor, planClaims, syncWindow, withinWindow } from '../src/policy';
import { DEFAULT_REWARD_RULES } from '../src/rules';
import type { Observation } from '../src/types';

const obs = (key: string, type: Observation['type'], day: string, qty: number): Observation => ({
  claimKey: key, type, dayKey: day, observedQuantity: qty, source: 'github_event',
  granularity: type === 'commit' ? 'aggregate_repo_day' : 'item', summary: null,
});
const commits = (repo: number, day: string, qty: number) => obs(claimKey.commitsRepoDay(repo, day), 'commit', day, qty);

describe('keys', () => {
  it('uses UTC days and rejects malformed input', () => {
    assert.equal(utcDayKey('2026-12-23T23:59:59-05:00'), '2026-12-24');
    assert.equal(utcDayKey('2026-12-24T00:00:00Z'), '2026-12-24');
    assert.throws(() => utcDayKey('nope'), RangeError);
    assert.throws(() => claimKey.activeDay('2026-02-30'), RangeError);
    assert.throws(() => claimKey.item('pr_opened', 'bad id!'), RangeError);
    assert.throws(() => claimKey.commitsRepoDay(0, '2026-12-24'), RangeError);
  });
  it('keeps namespaces disjoint', () => {
    assert.equal(namespaceOf(claimKey.item('pr_review', 'PR_abc1')), 'item');
    assert.equal(namespaceOf(claimKey.commitsRepoDay(5, '2026-12-24')), 'aggregate_repo_day');
    assert.equal(namespaceOf(claimKey.activeDay('2026-12-24')), 'aggregate_day');
    assert.equal(namespaceOf('anything:else'), null);
  });
});

describe('lookback window', () => {
  it('is 30 days on the first sync and 14 days afterwards, aligned to UTC day start', () => {
    const now = new Date('2026-12-24T12:00:00Z');
    assert.equal(syncWindow(now, false).fromDayKey, '2026-11-24');
    assert.equal(syncWindow(now, true).fromDayKey, '2026-12-10');
    assert.equal(syncWindow(now, true).from, '2026-12-10T00:00:00.000Z');
  });
  it('rejects unbounded lookbacks', () => {
    assert.throws(() => syncWindow(new Date(), true, { firstSyncDays: 30, rollingDays: 400 }), RangeError);
  });
  it('drops claims outside the window and future-dated claims', () => {
    const w = syncWindow(new Date('2026-12-24T12:00:00Z'), true);
    const kept = withinWindow([commits(1, '2026-12-09', 1), commits(1, '2026-12-10', 1), commits(1, '2026-12-25', 1)], w);
    assert.deepEqual(kept.map((o) => o.dayKey), ['2026-12-10']);
  });
});

describe('reward planning', () => {
  it('pays the 20-material commit baseline per commit', () => {
    const plan = planClaims([commits(1, '2026-12-23', 3)], new Map(), {}, DEFAULT_REWARD_RULES);
    assert.equal(plan.totalReward.materials, 60);
    assert.equal(plan.decisions[0]?.status, 'rewarded');
  });

  it('applies soft and hard caps per UTC day and consumes capped units permanently', () => {
    const first = planClaims([commits(1, '2026-12-23', 15)], new Map(), {}, DEFAULT_REWARD_RULES);
    const d = first.decisions[0]!;
    assert.equal(d.rewardedUnits, 12);
    assert.equal(d.cappedUnits, 3);
    assert.equal(d.consumedQuantity, 15); // capped units advance the mark
    assert.equal(first.totalReward.materials, 6 * 20 + 6 * 10);

    // Same claim re-observed later with the same quantity: nothing new, capped units are not re-offered.
    const again = planClaims([commits(1, '2026-12-23', 15)], new Map([[d.claimKey, 15]]), first.usageAfter, DEFAULT_REWARD_RULES);
    assert.equal(again.decisions[0]?.status, 'duplicate');
    assert.equal(again.totalReward.materials, 0);

    // Even with the day's usage reset (a bug upstream) the high-water mark alone prevents re-payment.
    const noUsage = planClaims([commits(1, '2026-12-23', 15)], new Map([[d.claimKey, 15]]), {}, DEFAULT_REWARD_RULES);
    assert.equal(noUsage.totalReward.materials, 0);
  });

  it('shares caps across repositories on the same day', () => {
    const plan = planClaims([commits(1, '2026-12-23', 12), commits(2, '2026-12-23', 4)], new Map(), {}, DEFAULT_REWARD_RULES);
    const second = plan.decisions.find((x) => x.claimKey.includes(':2:'))!;
    assert.equal(second.rewardedUnits, 0);
    assert.equal(second.cappedUnits, 4);
  });

  it('is deterministic regardless of input order', () => {
    const a = [commits(1, '2026-12-23', 7), commits(2, '2026-12-23', 7)];
    const p1 = planClaims(a, new Map(), {}, DEFAULT_REWARD_RULES);
    const p2 = planClaims([...a].reverse(), new Map(), {}, DEFAULT_REWARD_RULES);
    assert.deepEqual(p1.decisions, p2.decisions);
  });

  it('handles revised counts without punishment: up pays the difference, down pays nothing and keeps the mark', () => {
    const key = claimKey.commitsRepoDay(1, '2026-12-23');
    const up = planClaims([commits(1, '2026-12-23', 5)], new Map([[key, 3]]), { '2026-12-23': { commit: 3 } }, DEFAULT_REWARD_RULES);
    assert.equal(up.totalReward.materials, 40);
    assert.equal(up.decisions[0]?.consumedQuantity, 5);

    const down = planClaims([commits(1, '2026-12-23', 2)], new Map([[key, 5]]), {}, DEFAULT_REWARD_RULES);
    assert.equal(down.totalReward.materials, 0);
    assert.equal(down.decisions[0]?.consumedQuantity, 5);
    assert.equal(down.decisions[0]?.revisedDown, true);

    // Recovering to the old count later pays nothing either.
    const back = planClaims([commits(1, '2026-12-23', 5)], new Map([[key, 5]]), {}, DEFAULT_REWARD_RULES);
    assert.equal(back.totalReward.materials, 0);
  });

  it('collapses duplicate keys in one batch to the larger quantity', () => {
    const plan = planClaims([commits(1, '2026-12-23', 2), commits(1, '2026-12-23', 4)], new Map(), {}, DEFAULT_REWARD_RULES);
    assert.equal(plan.decisions.length, 1);
    assert.equal(plan.decisions[0]?.newUnits, 4);
  });

  it('rejects negative or fractional quantities', () => {
    assert.throws(() => planClaims([commits(1, '2026-12-23', -1)], new Map(), {}, DEFAULT_REWARD_RULES), RangeError);
    assert.throws(() => planClaims([commits(1, '2026-12-23', 1.5)], new Map(), {}, DEFAULT_REWARD_RULES), RangeError);
  });

  it('builds ledger keys that include the new high-water mark', () => {
    const plan = planClaims([commits(1, '2026-12-23', 2)], new Map(), {}, DEFAULT_REWARD_RULES);
    const [g, ...rest] = grantRequestsFor('acct', plan);
    assert.equal(rest.length, 0);
    assert.equal(g?.idempotencyKey, 'claim:gh:agg:commit:1:2026-12-23:2');
    assert.equal(g?.units, 2);
  });
});

describe('active-day derivation (no double counting between calendar and events)', () => {
  const w = syncWindow(new Date('2026-12-24T12:00:00Z'), false);
  it('uses events when the day has them and ignores the calendar for that day', () => {
    const days = deriveActiveDays([commits(1, '2026-12-22', 1)], [{ dayKey: '2026-12-22', count: 14 }], w);
    assert.equal(days.length, 1);
    assert.equal(days[0]?.source, 'github_event');
    assert.equal(days[0]?.claimKey, 'gh:cal:active_day:2026-12-22');
  });
  it('falls back to the calendar only for days without itemized activity', () => {
    const days = deriveActiveDays([commits(1, '2026-12-22', 1)], [{ dayKey: '2026-12-18', count: 3 }, { dayKey: '2026-12-17', count: 0 }], w);
    assert.deepEqual(days.map((d) => [d.dayKey, d.source]).sort(), [['2026-12-18', 'github_calendar'], ['2026-12-22', 'github_event']]);
  });
  it('never turns calendar counts into typed rewards and ignores malformed days', () => {
    const days = deriveActiveDays([], [{ dayKey: '2026-12-18', count: 50 }, { dayKey: 'garbage', count: 5 }, { dayKey: '2020-01-01', count: 5 }], w);
    assert.equal(days.length, 1);
    assert.equal(days[0]?.type, 'active_day_bonus');
  });
  it('pays one bonus per day even if the basis changes between syncs', () => {
    const calendarFirst = deriveActiveDays([], [{ dayKey: '2026-12-22', count: 2 }], w)[0]!;
    const plan1 = planClaims([calendarFirst], new Map(), {}, DEFAULT_REWARD_RULES);
    assert.equal(plan1.decisions[0]?.status, 'rewarded');
    const eventsLater = deriveActiveDays([commits(1, '2026-12-22', 2)], [{ dayKey: '2026-12-22', count: 2 }], w)[0]!;
    const plan2 = planClaims([eventsLater], new Map([[calendarFirst.claimKey, 1]]), plan1.usageAfter, DEFAULT_REWARD_RULES);
    assert.equal(plan2.decisions[0]?.status, 'duplicate');
  });
});
