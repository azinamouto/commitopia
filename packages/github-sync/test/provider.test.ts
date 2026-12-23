import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GitHubClient, GitHubError } from '../src/client';
import { normalizeSnapshot } from '../src/normalize';
import { syncWindow } from '../src/policy';
import { QUERIES, fetchContributions } from '../src/provider';
import {
  NOW, PRIVATE_REPO, PUBLIC_REPO, baselineData, createFakeGitHub, emptyData, jsonResponse, type FakeData, type FakePr,
} from '../fixtures/github';

const TOKEN = 'gho_TESTTOKENTESTTOKENTESTTOKENTESTTOKEN12';
const client = (fake: ReturnType<typeof createFakeGitHub>, extra: { minRemaining?: number } = {}) =>
  new GitHubClient({ fetch: fake.fetch, token: TOKEN, now: () => NOW, ...extra });
const window = syncWindow(NOW, false);

describe('provider + normalization (fixtures: commits, PRs, reviews, issues, releases)', () => {
  it('normalizes every contribution kind to its documented key and day', async () => {
    const fake = createFakeGitHub({ data: baselineData() });
    const snap = await fetchContributions(client(fake), window);
    const { observations, dropped } = normalizeSnapshot(snap);
    const byKey = new Map(observations.map((o) => [o.claimKey, o]));

    assert.equal(byKey.get('gh:agg:commit:1001:2026-12-22')?.observedQuantity, 3);
    assert.equal(byKey.get('gh:agg:commit:1001:2026-12-23')?.observedQuantity, 2);
    assert.equal(byKey.get('gh:agg:commit:1002:2026-12-23')?.observedQuantity, 1);
    assert.equal(byKey.get('gh:item:pr_opened:PR_kwDOAAA1')?.dayKey, '2026-12-22');
    assert.equal(byKey.get('gh:item:pr_merged:PR_kwDOAAA1')?.dayKey, '2026-12-23'); // mergedAt day, not opened day
    assert.equal(byKey.get('gh:item:pr_opened:PR_kwDOAAA2')?.type, 'pr_opened');
    assert.equal(byKey.has('gh:item:pr_merged:PR_kwDOAAA2'), false); // not merged
    assert.equal(byKey.get('gh:item:pr_review:PR_kwDOBBB1')?.dayKey, '2026-12-21'); // keyed by PR id
    assert.equal(byKey.get('gh:item:issue_resolved:I_kwDOCCC1')?.dayKey, '2026-12-21'); // closedAt day
    assert.equal(byKey.has('gh:item:issue_resolved:I_kwDOCCC2'), false); // closed as not planned
    assert.equal(byKey.has('gh:item:issue_resolved:I_kwDOCCC3'), false); // still open
    assert.equal(byKey.get('gh:item:release:RE_kwDODDD1')?.dayKey, '2026-12-19');
    assert.equal(observations.length, 15);
    assert.ok(dropped.privateOrFork >= 3);
  });

  it('drops private and fork repositories entirely and stores no private repo name', async () => {
    const fake = createFakeGitHub({ data: baselineData() });
    const { observations } = normalizeSnapshot(await fetchContributions(client(fake), window));
    const blob = JSON.stringify(observations);
    assert.equal(blob.includes('secret-app'), false);
    assert.equal(blob.includes('forked'), false);
    assert.equal(observations.some((o) => o.claimKey.includes(':2001:') || o.claimKey.includes(':3001:')), false);
    assert.equal(observations.some((o) => o.claimKey === 'gh:item:pr_merged:PR_kwDOAAA3'), false);
  });

  it('separates calendar aggregates from events: a day with events is not also paid from the calendar', async () => {
    const fake = createFakeGitHub({ data: baselineData() });
    const { observations } = normalizeSnapshot(await fetchContributions(client(fake), window));
    const bonus = observations.filter((o) => o.type === 'active_day_bonus');
    const bySource = (s: string) => bonus.filter((o) => o.source === s).map((o) => o.dayKey).sort();
    assert.deepEqual(bySource('github_event'), ['2026-12-19', '2026-12-21', '2026-12-22', '2026-12-23']);
    assert.deepEqual(bySource('github_calendar'), ['2026-12-18', '2026-12-20']); // private-only / no itemized event
    assert.equal(new Set(bonus.map((o) => o.claimKey)).size, bonus.length);
    // Calendar counts (14, 8, ...) never appear as typed quantities.
    assert.equal(observations.filter((o) => o.source === 'github_calendar' && o.type !== 'active_day_bonus').length, 0);
  });

  it('never reads or keeps titles, messages, SHAs or bodies', async () => {
    // The queries are the only thing sent to GitHub: they must never ask for content fields.
    for (const q of Object.values(QUERIES)) {
      for (const field of ['title', 'body', 'message', 'oid', 'headRefName', 'url', 'email']) {
        assert.equal(new RegExp(`\\b${field}\\b`).test(q), false, `${field} found in query`);
      }
    }
  });

  it('paginates connections with more than 100 nodes', async () => {
    const data = emptyData();
    data.prs = Array.from({ length: 250 }, (_, i): FakePr => ({
      occurredAt: '2026-12-22T10:00:00Z', id: `PR_kwDOPAGE${i}`, number: i + 1, merged: false, mergedAt: null, repo: PUBLIC_REPO,
    }));
    const fake = createFakeGitHub({ data });
    const snap = await fetchContributions(client(fake), window);
    assert.equal(snap.pullRequests.length, 250);
    assert.equal(fake.calls.filter((c) => c.op === 'PullRequests').length, 3);
    assert.equal(snap.partial, false);
  });

  it('enforces the per-sync observation cap and marks the result partial', async () => {
    const data = emptyData();
    data.prs = Array.from({ length: 250 }, (_, i): FakePr => ({
      occurredAt: '2026-12-22T10:00:00Z', id: `PR_kwDOCAP${i}`, number: i + 1, merged: false, mergedAt: null, repo: PUBLIC_REPO,
    }));
    const fake = createFakeGitHub({ data });
    const snap = await fetchContributions(client(fake), window, { maxObservations: 120 });
    assert.ok(snap.pullRequests.length <= 120);
    assert.equal(snap.partial, true);
  });

  it('skips hidden (restricted) nodes instead of failing', async () => {
    const fake = createFakeGitHub({
      data: baselineData(),
      intercept: (call) => (call.op === 'Reviews'
        ? jsonResponse(200, { data: { viewer: { contributionsCollection: { pullRequestReviewContributions: { nodes: [{ occurredAt: '2026-12-21T00:00:00Z', pullRequest: null }], pageInfo: { hasNextPage: false } } } } } })
        : undefined),
    });
    const snap = await fetchContributions(client(fake), window);
    assert.equal(snap.reviews.length, 0);
  });

  it('releases are best effort: a failing events API is reported, not fabricated', async () => {
    const fake = createFakeGitHub({
      data: baselineData(),
      intercept: (call) => (call.url.includes('/events/public') ? jsonResponse(503, {}) : undefined),
    });
    const snap = await fetchContributions(client(fake), window);
    assert.equal(snap.releasesAvailable, false);
    assert.equal(snap.releases.length, 0);
    assert.ok(snap.notes.some((n) => n.includes('release events unavailable')));
    // Everything else still synced.
    assert.ok(snap.commits.length > 0);
  });

  it('ignores unpublished release events and releases outside the window', async () => {
    const data = baselineData();
    data.releases = [
      { id: 1, createdAt: '2026-12-19T12:00:00Z', repoId: 1001, repoName: 'octo/public-app', action: 'edited' },
      { id: 2, createdAt: '2026-10-01T12:00:00Z', repoId: 1001, repoName: 'octo/public-app' },
    ];
    const snap = await fetchContributions(client(createFakeGitHub({ data })), window);
    assert.equal(snap.releases.length, 0);
  });

  it('uses the ETag so an unchanged release poll is a 304', async () => {
    const fake = createFakeGitHub({ data: baselineData() });
    const snap = await fetchContributions(client(fake), window, { releasesEtag: '"rel-1"' });
    assert.equal(snap.releases.length, 0);
    assert.ok(snap.notes.includes('release events unchanged (304)'));
  });

  it('rejects malformed responses with a typed error and no partial data', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: (c) => (c.op === 'Commits' ? jsonResponse(200, { data: { viewer: {} } }) : undefined) });
    await assert.rejects(fetchContributions(client(fake), window), (e: unknown) => e instanceof GitHubError && e.code === 'BAD_RESPONSE');
  });

  it('handles zero activity without inventing events', async () => {
    const fake = createFakeGitHub({ data: emptyData() });
    const { observations } = normalizeSnapshot(await fetchContributions(client(fake), window));
    assert.equal(observations.length, 0);
  });

  it('uses UTC day boundaries for 23:59:59 and 00:00:00', async () => {
    const data = emptyData();
    data.prs = [
      { occurredAt: '2026-12-22T23:59:59Z', id: 'PR_kwDOEDGE1', number: 1, merged: false, mergedAt: null, repo: PUBLIC_REPO },
      { occurredAt: '2026-12-23T00:00:00Z', id: 'PR_kwDOEDGE2', number: 2, merged: false, mergedAt: null, repo: PUBLIC_REPO },
    ];
    const { observations } = normalizeSnapshot(await fetchContributions(client(createFakeGitHub({ data })), window));
    const days = observations.filter((o) => o.type === 'pr_opened').map((o) => o.dayKey);
    assert.deepEqual(days, ['2026-12-22', '2026-12-23']);
  });
});

describe('client: rate limits, errors, concurrency', () => {
  it('serializes parallel requests: never more than one in flight', async () => {
    const fake = createFakeGitHub({ data: baselineData(), latencyMs: 5 });
    const c = client(fake);
    await Promise.all([fetchContributions(c, window), fetchContributions(c, window)]);
    assert.equal(c.maxInFlight, 1);
    assert.ok(c.requestCount > 10);
  });

  it('maps 401 to AUTH_FAILED', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(401, { message: 'Bad credentials' }) });
    await assert.rejects(fetchContributions(client(fake), window), (e: unknown) => e instanceof GitHubError && e.code === 'AUTH_FAILED');
  });

  it('honors retry-after on a 403 secondary limit', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(403, { message: 'secondary' }, { 'retry-after': '90' }) });
    await assert.rejects(fetchContributions(client(fake), window), (e: unknown) =>
      e instanceof GitHubError && e.code === 'RATE_LIMITED' && e.retryAt?.getTime() === NOW.getTime() + 90_000);
  });

  it('uses x-ratelimit-reset when the primary limit is exhausted', async () => {
    const reset = Math.floor(NOW.getTime() / 1000) + 600;
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) }) });
    await assert.rejects(fetchContributions(client(fake), window), (e: unknown) =>
      e instanceof GitHubError && e.code === 'RATE_LIMITED' && e.retryAt?.getTime() === reset * 1000);
  });

  it('maps a plain 403 to AUTH_FAILED, 5xx and network errors to UNAVAILABLE', async () => {
    const f403 = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(403, {}) });
    await assert.rejects(fetchContributions(client(f403), window), (e: unknown) => e instanceof GitHubError && e.code === 'AUTH_FAILED');
    const f500 = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(502, {}) });
    await assert.rejects(fetchContributions(client(f500), window), (e: unknown) => e instanceof GitHubError && e.code === 'UNAVAILABLE');
    const net = createFakeGitHub({ data: baselineData(), intercept: () => new Error(`connect ECONNRESET with ${TOKEN}`) });
    await assert.rejects(fetchContributions(client(net), window), (e: unknown) =>
      e instanceof GitHubError && e.code === 'UNAVAILABLE' && !e.message.includes(TOKEN));
  });

  it('stops before exhausting the primary limit using the GraphQL rateLimit block', async () => {
    const fake = createFakeGitHub({ data: baselineData(), rateRemaining: 10 });
    await assert.rejects(fetchContributions(client(fake, { minRemaining: 25 }), window), (e: unknown) =>
      e instanceof GitHubError && e.code === 'RATE_LIMITED' && e.retryAt !== null);
    assert.equal(fake.calls.length, 1); // stopped right after the first response told us the budget
  });

  it('maps GraphQL RATE_LIMITED errors', async () => {
    const fake = createFakeGitHub({ data: baselineData(), intercept: () => jsonResponse(200, { errors: [{ type: 'RATE_LIMITED', message: 'x' }] }) });
    await assert.rejects(fetchContributions(client(fake), window), (e: unknown) => e instanceof GitHubError && e.code === 'RATE_LIMITED');
  });

  it('sends the token only in the Authorization header', async () => {
    const fake = createFakeGitHub({ data: baselineData() });
    await fetchContributions(client(fake), window);
    assert.deepEqual([...fake.token.seen], [`Bearer ${TOKEN}`]);
    assert.ok(fake.calls.every((c) => !c.url.includes(TOKEN)));
  });
});

// keep the unused fixture exports referenced so type drift in fixtures fails typecheck
void (null as unknown as FakeData);
void PRIVATE_REPO;
