import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubError } from '../src/client';
import {
  BACKOFF_MS, MAX_ATTEMPTS, failJob, leaseJob, newJob, requestSync, type SyncJob,
} from '../src/syncJob';
import { createRedactingLogger, type LogRecord } from '../src/redact';
import { runLeasedJob, runNextJob } from '../src/runner';
import { MemoryJobStore } from '../src/memory';
import { NOW, baselineData, createFakeGitHub, jsonResponse } from '../fixtures/github';
import { ACCOUNT, importAll, runnerSetup } from './helpers';

let counter = 0;
const newId = () => `job-${(counter += 1)}`;

describe('request coalescing: one active job per account', () => {
  it('concurrent requests converge on one job', async () => {
    const jobs = new MemoryJobStore();
    const results = await Promise.all(Array.from({ length: 8 }, () => requestSync(jobs, ACCOUNT, { trigger: 'manual', now: NOW, newId })));
    assert.equal(results.filter((r) => r.created).length, 1);
    assert.equal(new Set(results.map((r) => r.job.id)).size, 1);
    assert.equal([...jobs.jobs.values()].filter((j) => j.status === 'queued').length, 1);
    assert.ok((jobs.jobs.values().next().value?.coalesced ?? 0) >= 1); // informational counter, best effort
  });

  it('different accounts get different jobs', async () => {
    const jobs = new MemoryJobStore();
    const a = await requestSync(jobs, 'a', { trigger: 'manual', now: NOW, newId });
    const b = await requestSync(jobs, 'b', { trigger: 'manual', now: NOW, newId });
    assert.notEqual(a.job.id, b.job.id);
  });

  it('a manual request inside the cooldown after a good sync returns that sync instead of a new job', async () => {
    const s = runnerSetup();
    const req = await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: NOW, newId });
    await runNextJob(s.deps, 'w1');
    const again = await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: new Date(NOW.getTime() + 60_000), newId });
    assert.equal(again.reason, 'cooldown');
    assert.equal(again.job.id, req.job.id);
    const later = await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: new Date(NOW.getTime() + 10 * 60_000), newId });
    assert.equal(later.reason, 'created');
  });
});

describe('state machine', () => {
  const base = (): SyncJob => leaseJob(newJob('j', ACCOUNT, 'scheduled', NOW), 'w', NOW)!;

  it('queued job is leased only when due', () => {
    const future = { ...newJob('j', ACCOUNT, 'scheduled', NOW), nextRunAt: new Date(NOW.getTime() + 1000).toISOString() };
    assert.equal(leaseJob(future, 'w', NOW), null);
    assert.equal(base().status, 'running');
  });

  it('5xx/network failures back off 30s, 2m, 10m, 1h and fail on the 5th attempt', () => {
    let job = base();
    let now = NOW;
    const delays: number[] = [];
    for (let i = 0; i < MAX_ATTEMPTS - 1; i += 1) {
      job = failJob(job, now, new GitHubError('UNAVAILABLE', 'x'));
      assert.equal(job.status, 'queued');
      delays.push(new Date(job.nextRunAt).getTime() - now.getTime());
      now = new Date(job.nextRunAt);
      job = leaseJob(job, 'w', now)!;
    }
    assert.deepEqual(delays, [...BACKOFF_MS]);
    job = failJob(job, now, new GitHubError('UNAVAILABLE', 'x'));
    assert.equal(job.status, 'failed');
    assert.equal(job.failure?.code, 'GITHUB_UNAVAILABLE');
  });

  it('rate limits requeue at the reset time without counting an attempt', () => {
    const at = new Date(NOW.getTime() + 15 * 60_000);
    const job = failJob(base(), NOW, new GitHubError('RATE_LIMITED', 'x', 403, at));
    assert.equal(job.status, 'queued');
    assert.equal(job.attempts, 0);
    assert.equal(job.nextRunAt, at.toISOString());
    assert.equal(job.failure?.code, 'GITHUB_RATE_LIMITED');
    assert.equal(job.retryAt, at.toISOString());
  });

  it('auth failure is terminal and visible', () => {
    const job = failJob(base(), NOW, new GitHubError('AUTH_FAILED', 'x', 401));
    assert.equal(job.status, 'failed');
    assert.equal(job.failure?.code, 'GITHUB_REAUTH_REQUIRED');
  });

  it('internal errors never leak their text into the stored failure', () => {
    const job = failJob(base(), NOW, new Error('SELECT * FROM "GitHubAccount" WHERE token=gho_SECRETSECRETSECRETSECRET'));
    assert.equal(job.failure?.code, 'SYNC_INTERNAL_ERROR');
    assert.equal(JSON.stringify(job).includes('gho_'), false);
    assert.equal(JSON.stringify(job).includes('SELECT'), false);
  });

  it('an expired lease is reclaimed with an attempt counted, and a poison job eventually fails', () => {
    let job = base();
    let now = NOW;
    for (let i = 1; i < MAX_ATTEMPTS; i += 1) {
      now = new Date(new Date(job.leaseExpiresAt!).getTime() + 1);
      const r = leaseJob(job, 'w2', now);
      assert.ok(r);
      job = r;
      assert.equal(job.attempts, i);
    }
    now = new Date(new Date(job.leaseExpiresAt!).getTime() + 1);
    assert.equal(leaseJob(job, 'w3', now)?.status, 'failed');
  });
});

describe('runner end to end (fake GitHub, in-memory ports)', () => {
  it('manual sync rewards once; the next sync pays nothing and is visible as duplicates', async () => {
    const s = runnerSetup();
    await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: s.now(), newId });
    const first = await runNextJob(s.deps, 'w1');
    assert.equal(first?.outcome, 'succeeded');
    assert.equal(first?.job.stats?.totalReward.materials, 240);
    assert.ok((first?.job.stats?.droppedPrivateOrFork ?? 0) >= 3);
    assert.deepEqual(s.claims.state(ACCOUNT).balance, { materials: 240, coins: 245, research: 130, xp: 300 });

    s.claims.setLastSync(ACCOUNT, s.now());
    s.setNow(new Date(NOW.getTime() + 6 * 3600_000));
    await requestSync(s.jobs, ACCOUNT, { trigger: 'scheduled', now: s.now(), newId });
    const second = await runNextJob(s.deps, 'w1');
    assert.equal(second?.outcome, 'succeeded');
    assert.equal(second?.job.stats?.rewardedUnits, 0);
    assert.ok((second?.job.stats?.duplicateClaims ?? 0) > 0);
    assert.deepEqual(s.claims.state(ACCOUNT).balance, { materials: 240, coins: 245, research: 130, xp: 300 });
  });

  it('only one request is ever in flight during a run', async () => {
    const s = runnerSetup();
    await requestSync(s.jobs, ACCOUNT, { trigger: 'scheduled', now: s.now(), newId });
    await runNextJob(s.deps, 'w1');
    assert.ok(s.fake.calls.length > 5);
    assert.ok(s.fake.calls.every((c) => c.maxInFlight === 1));
  });

  it('a rate limit mid-run is stored as queued-with-retryAt, rewards nothing, and later resumes', async () => {
    const reset = new Date(NOW.getTime() + 20 * 60_000);
    let limited = true;
    const fake = createFakeGitHub({
      data: baselineData(),
      intercept: (c) => (limited && c.op === 'Issues'
        ? jsonResponse(403, {}, { 'retry-after': '1200' })
        : undefined),
    });
    const s = runnerSetup(baselineData(), fake.fetch);
    await requestSync(s.jobs, ACCOUNT, { trigger: 'scheduled', now: s.now(), newId });
    const r = await runNextJob(s.deps, 'w1');
    assert.equal(r?.outcome, 'requeued');
    assert.equal(r?.job.failure?.code, 'GITHUB_RATE_LIMITED');
    assert.equal(r?.job.retryAt, reset.toISOString());
    assert.deepEqual(s.claims.state(ACCOUNT).balance, { materials: 0, coins: 0, research: 0, xp: 0 });
    assert.equal(await runNextJob(s.deps, 'w1'), null); // not due yet

    limited = false;
    s.setNow(reset);
    const resumed = await runNextJob(s.deps, 'w1');
    assert.equal(resumed?.outcome, 'succeeded');
    assert.equal(s.claims.state(ACCOUNT).balance.materials, 240);
  });

  it('a revoked token marks the account for re-authorization and stops the job', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(401, {}) });
    const s = runnerSetup(baselineData(), fake.fetch);
    await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: s.now(), newId });
    const r = await runNextJob(s.deps, 'w1');
    assert.equal(r?.outcome, 'failed');
    assert.equal(r?.job.failure?.code, 'GITHUB_REAUTH_REQUIRED');
    assert.ok(s.vault.reauth.has(ACCOUNT));
    // After that the vault returns no credentials: a new sync fails as not linked, with no GitHub call.
    const calls = fake.calls.length;
    await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: new Date(NOW.getTime() + 3600_000), newId });
    s.setNow(new Date(NOW.getTime() + 3600_000));
    const r2 = await runNextJob(s.deps, 'w1');
    assert.equal(r2?.job.failure?.code, 'GITHUB_NOT_LINKED');
    assert.equal(fake.calls.length, calls);
  });

  it('GitHub unavailable: typed failure, backoff, zero fabricated events', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(503, {}) });
    const s = runnerSetup(baselineData(), fake.fetch);
    await requestSync(s.jobs, ACCOUNT, { trigger: 'scheduled', now: s.now(), newId });
    const r = await runNextJob(s.deps, 'w1');
    assert.equal(r?.outcome, 'requeued');
    assert.equal(r?.job.failure?.code, 'GITHUB_UNAVAILABLE');
    assert.equal(r?.job.nextRunAt, new Date(NOW.getTime() + BACKOFF_MS[0]!).toISOString());
    assert.equal(s.claims.state(ACCOUNT).claims.size, 0);
  });

  it('worker killed mid-job: the lease expires, another worker resumes, no duplicate reward', async () => {
    const s = runnerSetup();
    await requestSync(s.jobs, ACCOUNT, { trigger: 'scheduled', now: s.now(), newId });
    const dead = await s.jobs.claimDue(s.now(), 'dead-worker', 60_000);
    assert.ok(dead);
    // The dead worker committed its ledger writes, then died before completing the job row.
    await importAll(s.claims, baselineData());
    const paid = structuredClone(s.claims.state(ACCOUNT).balance);

    assert.equal(await s.jobs.claimDue(new Date(NOW.getTime() + 30_000), 'w2', 60_000), null); // lease still valid
    s.setNow(new Date(NOW.getTime() + 61_000));
    const takeover = await s.jobs.claimDue(s.now(), 'w2', 60_000);
    assert.equal(takeover?.leaseOwner, 'w2');
    assert.equal(takeover?.attempts, 1);
    const done = await runLeasedJob(s.deps, takeover!);
    assert.equal(done.outcome, 'succeeded');
    assert.equal(done.job.stats?.rewardedUnits, 0);
    assert.deepEqual(s.claims.state(ACCOUNT).balance, paid);
    // If the dead worker wakes up, its compare-and-set loses and it changes nothing.
    assert.equal(await s.jobs.update(dead), null);
  });
  it('a token for a different GitHub account is never rewarded', async () => {
    const s = runnerSetup();
    s.vault.creds.set(ACCOUNT, { ...s.vault.creds.get(ACCOUNT)!, githubUserId: 999 });
    await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: s.now(), newId });
    const r = await runNextJob(s.deps, 'w1');
    assert.equal(r?.job.failure?.code, 'GITHUB_REAUTH_REQUIRED');
    assert.equal(s.claims.state(ACCOUNT).claims.size, 0);
  });

  it('the logger redacts tokens even when they appear inside errors', async () => {
    const records: LogRecord[] = [];
    const logger = createRedactingLogger((r) => records.push(r));
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => new Error('boom gho_TESTTOKENTESTTOKENTESTTOKENTESTTOKEN12') });
    const s = runnerSetup(baselineData(), fake.fetch);
    s.deps.logger = logger;
    await requestSync(s.jobs, ACCOUNT, { trigger: 'manual', now: s.now(), newId });
    await runNextJob(s.deps, 'w1');
    assert.ok(records.length > 0);
    assert.equal(JSON.stringify(records).includes('gho_'), false);
  });
});
