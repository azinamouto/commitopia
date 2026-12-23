import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { applyObservations } from '../src/ingest';
import { MemoryClaimStore } from '../src/memory';
import { DEFAULT_REWARD_RULES } from '../src/rules';
import type { Observation } from '../src/types';
import { NOW, PUBLIC_REPO, baselineData, emptyData } from '../fixtures/github';
import { ACCOUNT, importAll, zero } from './helpers';

const commitObs = (repo: number, day: string, qty: number): Observation => ({
  claimKey: `gh:agg:commit:${repo}:${day}`, type: 'commit', dayKey: day, observedQuantity: qty,
  source: 'github_event', granularity: 'aggregate_repo_day', summary: null,
});

describe('exactly-once rewards through the ledger port', () => {
  it('first import pays the fixture totals', async () => {
    const store = new MemoryClaimStore();
    const r = await importAll(store, baselineData());
    assert.deepEqual(r.totalReward, { materials: 240, coins: 245, research: 130, xp: 300 });
    assert.deepEqual(store.state(ACCOUNT).balance, r.totalReward);
    assert.equal(r.cappedUnits, 0);
  });

  it('repeat imports grant nothing', async () => {
    const store = new MemoryClaimStore();
    await importAll(store, baselineData());
    const before = structuredClone(store.state(ACCOUNT).balance);
    const ledgerSize = store.state(ACCOUNT).ledger.size;
    for (let i = 0; i < 3; i += 1) {
      const again = await importAll(store, baselineData(), NOW, true);
      assert.deepEqual(again.totalReward, zero());
      assert.equal(again.rewardedUnits, 0);
    }
    assert.deepEqual(store.state(ACCOUNT).balance, before);
    assert.equal(store.state(ACCOUNT).ledger.size, ledgerSize);
  });

  it('overlapping windows (30-day then 14-day then a later day) do not duplicate', async () => {
    const store = new MemoryClaimStore();
    await importAll(store, baselineData(), NOW, false);
    const before = structuredClone(store.state(ACCOUNT).balance);
    await importAll(store, baselineData(), new Date('2026-12-26T12:00:00Z'), true); // window now starts 12-12, overlaps the first
    assert.deepEqual(store.state(ACCOUNT).balance, before);
  });

  it('parallel imports grant each claim once and serialize on the account lock', async () => {
    const store = new MemoryClaimStore();
    const results = await Promise.all(Array.from({ length: 6 }, () => importAll(store, baselineData())));
    assert.deepEqual(store.state(ACCOUNT).balance, { materials: 240, coins: 245, research: 130, xp: 300 });
    const paid = results.filter((r) => r.rewardedUnits > 0).length;
    assert.equal(paid, 1);
    assert.equal(store.maxConcurrentTx, 1);
  });

  it('changed counts: upward pays the difference, downward and recovery pay nothing', async () => {
    const store = new MemoryClaimStore();
    const data = emptyData();
    data.commits = [{ repo: PUBLIC_REPO, days: [{ occurredAt: '2026-12-23T00:00:00Z', commitCount: 3 }] }];
    await importAll(store, data);
    const base = store.state(ACCOUNT).balance.materials;
    assert.equal(base, 3 * 20 + 20); // 3 commits + the active-day bonus materials

    data.commits[0]!.days[0]!.commitCount = 5;
    await importAll(store, data, NOW, true);
    assert.equal(store.state(ACCOUNT).balance.materials, base + 40);

    data.commits[0]!.days[0]!.commitCount = 2; // force-push or deleted commits
    const down = await importAll(store, data, NOW, true);
    assert.equal(down.revisedDownClaims, 1);
    assert.equal(store.state(ACCOUNT).balance.materials, base + 40); // no clawback

    data.commits[0]!.days[0]!.commitCount = 5; // back to the old number
    await importAll(store, data, NOW, true);
    assert.equal(store.state(ACCOUNT).balance.materials, base + 40);
  });

  it('capped events stay consumed across syncs; later days are unaffected', async () => {
    const store = new MemoryClaimStore();
    const data = emptyData();
    data.commits = [{ repo: PUBLIC_REPO, days: [{ occurredAt: '2026-12-23T00:00:00Z', commitCount: 20 }, { occurredAt: '2026-12-24T00:00:00Z', commitCount: 1 }] }];
    const first = await importAll(store, data);
    assert.equal(first.cappedUnits, 8);
    const second = await importAll(store, data, NOW, true);
    assert.equal(second.rewardedUnits, 0);
    assert.equal(second.cappedUnits, 0);
    const row = store.state(ACCOUNT).claims.get('gh:agg:commit:1001:2026-12-23')!;
    assert.equal(row.consumedQuantity, 20);
    assert.equal(row.rewardedUnits, 12);
    assert.equal(row.cappedUnits, 8);
    assert.equal(store.state(ACCOUNT).claims.get('gh:agg:commit:1001:2026-12-24')?.rewardedUnits, 1);
  });

  it('a crash mid-transaction rolls back everything and the retry pays exactly once', async () => {
    const store = new MemoryClaimStore();
    store.failAfterGrants = 2;
    await assert.rejects(importAll(store, baselineData()), /simulated crash/);
    assert.deepEqual(store.state(ACCOUNT).balance, zero());
    assert.equal(store.state(ACCOUNT).claims.size, 0);
    store.failAfterGrants = null;
    await importAll(store, baselineData());
    assert.deepEqual(store.state(ACCOUNT).balance, { materials: 240, coins: 245, research: 130, xp: 300 });
  });

  it('230 claims are applied in chunks of 100; a failed first chunk rolls back and the retry completes once', async () => {
    const store = new MemoryClaimStore();
    const obs = Array.from({ length: 230 }, (_, i) => commitObs(5000 + i, '2026-12-22', 1));
    store.failAfterGrants = 0;
    await assert.rejects(applyObservations(store, ACCOUNT, obs, DEFAULT_REWARD_RULES), /simulated crash/);
    store.failAfterGrants = null;
    const ok = await applyObservations(store, ACCOUNT, obs, DEFAULT_REWARD_RULES);
    assert.equal(ok.decisions.length, 230);
    const once = await applyObservations(store, ACCOUNT, obs, DEFAULT_REWARD_RULES);
    assert.equal(once.rewardedUnits, 0);
    // 230 commits on one day: 12 rewarded under the shared cap, the rest consumed as capped.
    assert.equal(ok.rewardedUnits, 12);
    assert.equal(ok.cappedUnits, 218);
  });

  it('the ledger key is the last line of defense even if claim bookkeeping is lost', async () => {
    const store = new MemoryClaimStore();
    await importAll(store, baselineData());
    const ledger = store.state(ACCOUNT).ledger;
    const balance = structuredClone(store.state(ACCOUNT).balance);
    // Simulate lost bookkeeping (e.g. a restore from backup of claims but not the ledger).
    store.state(ACCOUNT).claims.clear();
    store.state(ACCOUNT).usage = {};
    await importAll(store, baselineData(), NOW, true);
    assert.equal(store.state(ACCOUNT).ledger.size, ledger.size);
    assert.deepEqual(store.state(ACCOUNT).balance, balance);
  });

  it('accounts are independent', async () => {
    const store = new MemoryClaimStore();
    await importAll(store, baselineData(), NOW, false, 'a');
    await importAll(store, baselineData(), NOW, false, 'b');
    assert.deepEqual(store.state('a').balance, store.state('b').balance);
    assert.equal(store.state('a').balance.materials, 240);
  });

  it('rejects a bad chunk size', async () => {
    await assert.rejects(applyObservations(new MemoryClaimStore(), ACCOUNT, [], DEFAULT_REWARD_RULES, 101), RangeError);
  });
});
