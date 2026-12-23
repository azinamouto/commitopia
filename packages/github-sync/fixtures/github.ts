// Fixtures shaped like GitHub's documented GraphQL/REST responses (hand-written from the docs, NOT
// recorded from the live API: V-2 stays open until a controlled account records real ones).
// Contains no real user, no real token, no commit message, title or SHA.

import type { FetchLike, ResponseLike } from '../src/client';
import type { RepoRef } from '../src/provider';

export const NOW = new Date('2026-12-24T12:00:00.000Z');

export const PUBLIC_REPO: RepoRef = { databaseId: 1001, nameWithOwner: 'octo/public-app', isPrivate: false, isFork: false };
export const OTHER_PUBLIC_REPO: RepoRef = { databaseId: 1002, nameWithOwner: 'octo/second-app', isPrivate: false, isFork: false };
export const PRIVATE_REPO: RepoRef = { databaseId: 2001, nameWithOwner: 'octo/secret-app', isPrivate: true, isFork: false };
export const FORK_REPO: RepoRef = { databaseId: 3001, nameWithOwner: 'octo/forked', isPrivate: false, isFork: true };

export interface FakePr { occurredAt: string; id: string; number: number; merged: boolean; mergedAt: string | null; repo: RepoRef }
export interface FakeIssue { occurredAt: string; id: string; number: number; state: 'OPEN' | 'CLOSED'; stateReason: string | null; closedAt: string | null; repo: RepoRef }
export interface FakeReview { occurredAt: string; prId: string; repo: RepoRef }
export interface FakeCommits { repo: RepoRef; days: { occurredAt: string; commitCount: number }[] }
export interface FakeRelease { id: number; nodeId?: string; createdAt: string; repoId: number; repoName: string; action?: string }

export interface FakeData {
  viewer: { databaseId: number; login: string };
  calendar: { date: string; count: number }[];
  restricted: number;
  commits: FakeCommits[];
  prs: FakePr[];
  issues: FakeIssue[];
  reviews: FakeReview[];
  releases: FakeRelease[];
}

export function emptyData(): FakeData {
  return { viewer: { databaseId: 424242, login: 'octo-test' }, calendar: [], restricted: 0, commits: [], prs: [], issues: [], reviews: [], releases: [] };
}

/** A small, varied account: every contribution kind plus private, fork and not-planned noise. */
export function baselineData(): FakeData {
  const d = emptyData();
  d.commits = [
    { repo: PUBLIC_REPO, days: [{ occurredAt: '2026-12-22T00:00:00Z', commitCount: 3 }, { occurredAt: '2026-12-23T00:00:00Z', commitCount: 2 }] },
    { repo: OTHER_PUBLIC_REPO, days: [{ occurredAt: '2026-12-23T00:00:00Z', commitCount: 1 }] },
    { repo: PRIVATE_REPO, days: [{ occurredAt: '2026-12-22T00:00:00Z', commitCount: 9 }] },
    { repo: FORK_REPO, days: [{ occurredAt: '2026-12-22T00:00:00Z', commitCount: 9 }] },
  ];
  d.prs = [
    { occurredAt: '2026-12-22T09:00:00Z', id: 'PR_kwDOAAA1', number: 7, merged: true, mergedAt: '2026-12-23T10:00:00Z', repo: PUBLIC_REPO },
    { occurredAt: '2026-12-23T09:00:00Z', id: 'PR_kwDOAAA2', number: 8, merged: false, mergedAt: null, repo: PUBLIC_REPO },
    { occurredAt: '2026-12-23T09:30:00Z', id: 'PR_kwDOAAA3', number: 9, merged: true, mergedAt: '2026-12-23T11:00:00Z', repo: PRIVATE_REPO },
  ];
  d.reviews = [{ occurredAt: '2026-12-21T15:00:00Z', prId: 'PR_kwDOBBB1', repo: PUBLIC_REPO }];
  d.issues = [
    { occurredAt: '2026-12-20T08:00:00Z', id: 'I_kwDOCCC1', number: 3, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-21T08:00:00Z', repo: PUBLIC_REPO },
    { occurredAt: '2026-12-20T09:00:00Z', id: 'I_kwDOCCC2', number: 4, state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: '2026-12-21T09:00:00Z', repo: PUBLIC_REPO },
    { occurredAt: '2026-12-20T10:00:00Z', id: 'I_kwDOCCC3', number: 5, state: 'OPEN', stateReason: null, closedAt: null, repo: PUBLIC_REPO },
  ];
  d.releases = [{ id: 555, nodeId: 'RE_kwDODDD1', createdAt: '2026-12-19T12:00:00Z', repoId: 1001, repoName: 'octo/public-app' }];
  // Calendar: event days plus a private-only day (12-18) and a quiet day (12-17).
  d.calendar = [
    { date: '2026-12-17', count: 0 },
    { date: '2026-12-18', count: 4 },
    { date: '2026-12-19', count: 1 },
    { date: '2026-12-20', count: 1 },
    { date: '2026-12-21', count: 2 },
    { date: '2026-12-22', count: 14 },
    { date: '2026-12-23', count: 8 },
  ];
  return d;
}

export interface FakeCall { method: string; url: string; op: string; after: string | null; maxInFlight: number }

export interface FakeOptions {
  data: FakeData;
  /** Return a response to override normal handling (errors, rate limits). */
  intercept?: (call: FakeCall, n: number) => ResponseLike | Error | undefined;
  rateRemaining?: number;
  /** Delay in ms for each request, to expose parallelism. */
  latencyMs?: number;
}

export function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): ResponseLike {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { status, headers: { get: (n: string) => lower[n.toLowerCase()] ?? null }, json: async () => body };
}

const edge = (repo: RepoRef) => ({ databaseId: repo.databaseId, nameWithOwner: repo.nameWithOwner, isPrivate: repo.isPrivate, isFork: repo.isFork });

function page<T>(items: T[], after: string | null, size: number): { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } {
  const start = after === null ? 0 : Number(after);
  const slice = items.slice(start, start + size);
  const end = start + slice.length;
  return { nodes: slice, pageInfo: { hasNextPage: end < items.length, endCursor: end < items.length ? String(end) : null } };
}

export function createFakeGitHub(options: FakeOptions): { fetch: FetchLike; calls: FakeCall[]; token: { seen: Set<string> } } {
  const calls: FakeCall[] = [];
  const seen = new Set<string>();
  let inFlight = 0;
  let maxInFlight = 0;
  let n = 0;

  const fetchFn: FetchLike = async (url, init) => {
    n += 1;
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (options.latencyMs) await new Promise((r) => setTimeout(r, options.latencyMs));
      const auth = init.headers.authorization ?? '';
      seen.add(auth);
      const body = init.body ? (JSON.parse(init.body) as { query: string; variables: Record<string, unknown> }) : null;
      const op = body ? /query\s+(\w+)/.exec(body.query)?.[1] ?? 'unknown' : 'REST';
      const after = body && typeof body.variables.after === 'string' ? body.variables.after : null;
      const call: FakeCall = { method: init.method, url, op, after, maxInFlight };
      calls.push(call);
      const forced = options.intercept?.(call, n);
      if (forced instanceof Error) throw forced;
      if (forced) return forced;

      const d = options.data;
      const rate = { cost: 1, remaining: options.rateRemaining ?? 4000, resetAt: '2026-12-24T13:00:00Z' };
      const headers = { 'x-ratelimit-remaining': String(rate.remaining), 'x-ratelimit-reset': String(Math.floor(new Date(rate.resetAt).getTime() / 1000)) };
      const size = 100;

      if (url.endsWith('/graphql') && body) {
        const coll = (c: Record<string, unknown>) => jsonResponse(200, { data: { rateLimit: rate, viewer: { contributionsCollection: c } } }, headers);
        switch (op) {
          case 'Calendar':
            return jsonResponse(200, {
              data: {
                rateLimit: rate,
                viewer: {
                  ...d.viewer,
                  contributionsCollection: {
                    restrictedContributionsCount: d.restricted,
                    contributionCalendar: { weeks: [{ contributionDays: d.calendar.map((x) => ({ date: x.date, contributionCount: x.count })) }] },
                  },
                },
              },
            }, headers);
          case 'Commits':
            return coll({
              commitContributionsByRepository: d.commits.map((c) => ({
                repository: edge(c.repo),
                contributions: { nodes: c.days, pageInfo: { hasNextPage: false } },
              })),
            });
          case 'PullRequests':
            return coll({
              pullRequestContributions: page(d.prs.map((p) => ({
                occurredAt: p.occurredAt,
                pullRequest: { id: p.id, number: p.number, merged: p.merged, mergedAt: p.mergedAt, repository: edge(p.repo) },
              })), after, size),
            });
          case 'Issues':
            return coll({
              issueContributions: page(d.issues.map((i) => ({
                occurredAt: i.occurredAt,
                issue: { id: i.id, number: i.number, state: i.state, stateReason: i.stateReason, closedAt: i.closedAt, repository: edge(i.repo) },
              })), after, size),
            });
          case 'Reviews':
            return coll({
              pullRequestReviewContributions: page(d.reviews.map((r) => ({
                occurredAt: r.occurredAt,
                pullRequest: { id: r.prId, repository: edge(r.repo) },
              })), after, size),
            });
          default:
            return jsonResponse(200, { errors: [{ type: 'UNKNOWN' }] }, headers);
        }
      }

      if (url.includes('/events/public')) {
        const pageNo = Number(new URL(url).searchParams.get('page') ?? '1');
        const events = d.releases.map((r) => ({
          type: 'ReleaseEvent', created_at: r.createdAt, repo: { id: r.repoId, name: r.repoName },
          payload: { action: r.action ?? 'published', release: { id: r.id, ...(r.nodeId ? { node_id: r.nodeId } : {}) } },
        }));
        const slice = events.slice((pageNo - 1) * 100, pageNo * 100);
        if (init.headers['if-none-match'] === '"rel-1"' && pageNo === 1) return jsonResponse(304, null, headers);
        return jsonResponse(200, slice, { ...headers, etag: '"rel-1"' });
      }
      return jsonResponse(404, { message: 'Not Found' }, headers);
    } finally {
      inFlight -= 1;
    }
  };
  return { fetch: fetchFn, calls, token: { seen } };
}
