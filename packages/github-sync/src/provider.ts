// Contribution provider: bounded, paginated GitHub queries returning a validated snapshot.
// Nothing here rewards anything. It never reads titles, bodies, messages, branch names or SHAs.
//
// Query draft status: field names come from GitHub's GraphQL reference (docs/progress/s5.md lists
// the pages). They have NOT been executed against the live schema (V-2 needs a token).

import { GitHubClient, GitHubError, isRecord } from './client';
import type { SyncWindow } from './policy';

export const PAGE_SIZE = 100;
export const DEFAULT_MAX_OBSERVATIONS = 2000;
const MAX_RELEASE_PAGES = 3; // events API keeps at most 300 events

export interface RepoRef {
  databaseId: number;
  nameWithOwner: string;
  isPrivate: boolean;
  isFork: boolean;
}
export interface CommitDay { occurredAt: string; commitCount: number }
export interface CommitsByRepo { repo: RepoRef; days: CommitDay[] }
export interface PrNode {
  occurredAt: string;
  id: string;
  number: number;
  merged: boolean;
  mergedAt: string | null;
  repo: RepoRef;
}
export interface IssueNode {
  occurredAt: string;
  id: string;
  number: number;
  state: string;
  stateReason: string | null;
  closedAt: string | null;
  repo: RepoRef;
}
export interface ReviewNode { occurredAt: string; prId: string; repo: RepoRef }
export interface ReleaseNode { id: string; occurredAt: string; repoId: number; repoName: string }

export interface ContributionsSnapshot {
  githubUserId: number;
  login: string;
  window: SyncWindow;
  calendarDays: { date: string; count: number }[];
  restrictedContributionsCount: number;
  commits: CommitsByRepo[];
  pullRequests: PrNode[];
  issues: IssueNode[];
  reviews: ReviewNode[];
  releases: ReleaseNode[];
  /** Releases come from the public events API (30 days, best effort). */
  releasesAvailable: boolean;
  /** True when a cap or a truncated connection means more data exists; the job ends `partial`. */
  partial: boolean;
  /** Human-readable reasons, never contain tokens. */
  notes: string[];
  etagReleases: string | null;
}

const REPO = 'repository { databaseId nameWithOwner isPrivate isFork }';
const RATE = 'rateLimit { cost remaining resetAt }';

export const QUERIES = {
  calendar: `query Calendar($from: DateTime!, $to: DateTime!) { ${RATE} viewer { databaseId login contributionsCollection(from: $from, to: $to) { restrictedContributionsCount contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`,
  commits: `query Commits($from: DateTime!, $to: DateTime!) { ${RATE} viewer { contributionsCollection(from: $from, to: $to) { commitContributionsByRepository(maxRepositories: ${PAGE_SIZE}) { ${REPO} contributions(first: ${PAGE_SIZE}) { nodes { occurredAt commitCount } pageInfo { hasNextPage } } } } } }`,
  pullRequests: `query PullRequests($from: DateTime!, $to: DateTime!, $after: String) { ${RATE} viewer { contributionsCollection(from: $from, to: $to) { pullRequestContributions(first: ${PAGE_SIZE}, after: $after) { nodes { occurredAt pullRequest { id number merged mergedAt ${REPO} } } pageInfo { hasNextPage endCursor } } } } }`,
  issues: `query Issues($from: DateTime!, $to: DateTime!, $after: String) { ${RATE} viewer { contributionsCollection(from: $from, to: $to) { issueContributions(first: ${PAGE_SIZE}, after: $after) { nodes { occurredAt issue { id number state stateReason closedAt ${REPO} } } pageInfo { hasNextPage endCursor } } } } }`,
  reviews: `query Reviews($from: DateTime!, $to: DateTime!, $after: String) { ${RATE} viewer { contributionsCollection(from: $from, to: $to) { pullRequestReviewContributions(first: ${PAGE_SIZE}, after: $after) { nodes { occurredAt pullRequest { id ${REPO} } } pageInfo { hasNextPage endCursor } } } } }`,
} as const;

export interface FetchOptions {
  maxObservations?: number;
  /** ETag from the previous public-events call, to make an unchanged poll free. */
  releasesEtag?: string | null;
}

export async function fetchContributions(
  client: GitHubClient,
  window: SyncWindow,
  options: FetchOptions = {},
): Promise<ContributionsSnapshot> {
  const budget = { left: options.maxObservations ?? DEFAULT_MAX_OBSERVATIONS };
  const vars = { from: window.from, to: window.to };
  const notes: string[] = [];
  let partial = false;

  const cal = await client.graphql<unknown>(QUERIES.calendar, vars);
  const viewer = pick(pick(cal, 'viewer'), 'contributionsCollection');
  const viewerRoot = pick(cal, 'viewer');
  const githubUserId = int(viewerRoot.databaseId, 'viewer.databaseId');
  const login = str(viewerRoot.login, 'viewer.login');
  const calendarDays = parseCalendar(viewer);
  const restricted = viewer.restrictedContributionsCount;
  const restrictedContributionsCount = typeof restricted === 'number' && restricted >= 0 ? restricted : 0;

  // commits
  const commitsRaw = await client.graphql<unknown>(QUERIES.commits, vars);
  const repoList = arr(
    pick(pick(commitsRaw, 'viewer'), 'contributionsCollection').commitContributionsByRepository,
    'commitContributionsByRepository',
  );
  const commits: CommitsByRepo[] = [];
  if (repoList.length >= PAGE_SIZE) {
    partial = true;
    notes.push('commit repositories truncated at 100');
  }
  for (const item of repoList) {
    const rec = asRecord(item, 'commit repo');
    const contributions = pick(rec, 'contributions');
    if (pick(contributions, 'pageInfo').hasNextPage === true) {
      partial = true;
      notes.push('commit days truncated for one repository');
    }
    const days: CommitDay[] = [];
    for (const n of arr(contributions.nodes, 'contributions.nodes')) {
      const node = asRecord(n, 'commit node');
      days.push({ occurredAt: str(node.occurredAt, 'occurredAt'), commitCount: nonNegInt(node.commitCount, 'commitCount') });
    }
    if (budget.left <= 0) { partial = true; break; }
    budget.left -= days.length;
    commits.push({ repo: parseRepo(rec.repository), days });
  }

  const pullRequests: PrNode[] = [];
  partial = (await paginate(client, QUERIES.pullRequests, vars, 'pullRequestContributions', budget, (node) => {
    const pr = pick(node, 'pullRequest');
    pullRequests.push({
      occurredAt: str(node.occurredAt, 'occurredAt'),
      id: str(pr.id, 'pullRequest.id'),
      number: int(pr.number, 'pullRequest.number'),
      merged: pr.merged === true,
      mergedAt: optStr(pr.mergedAt),
      repo: parseRepo(pr.repository),
    });
  })) || partial;

  const issues: IssueNode[] = [];
  partial = (await paginate(client, QUERIES.issues, vars, 'issueContributions', budget, (node) => {
    const is = pick(node, 'issue');
    issues.push({
      occurredAt: str(node.occurredAt, 'occurredAt'),
      id: str(is.id, 'issue.id'),
      number: int(is.number, 'issue.number'),
      state: str(is.state, 'issue.state'),
      stateReason: optStr(is.stateReason),
      closedAt: optStr(is.closedAt),
      repo: parseRepo(is.repository),
    });
  })) || partial;

  const reviews: ReviewNode[] = [];
  partial = (await paginate(client, QUERIES.reviews, vars, 'pullRequestReviewContributions', budget, (node) => {
    const pr = pick(node, 'pullRequest');
    reviews.push({ occurredAt: str(node.occurredAt, 'occurredAt'), prId: str(pr.id, 'pullRequest.id'), repo: parseRepo(pr.repository) });
  })) || partial;

  // Releases: public events, best effort. Unavailable data is reported, never fabricated.
  let releases: ReleaseNode[] = [];
  let releasesAvailable = true;
  let etagReleases: string | null = options.releasesEtag ?? null;
  try {
    const r = await fetchReleases(client, login, window, options.releasesEtag ?? null);
    releases = r.releases;
    etagReleases = r.etag;
    if (r.unchanged) notes.push('release events unchanged (304)');
  } catch (e) {
    if (e instanceof GitHubError && (e.code === 'UNAVAILABLE' || e.code === 'BAD_RESPONSE')) {
      releasesAvailable = false;
      notes.push(`release events unavailable (${e.code})`);
    } else {
      throw e;
    }
  }

  return {
    githubUserId, login, window, calendarDays, restrictedContributionsCount,
    commits, pullRequests, issues, reviews, releases, releasesAvailable, partial, notes, etagReleases,
  };
}

async function paginate(
  client: GitHubClient,
  query: string,
  vars: Record<string, unknown>,
  field: string,
  budget: { left: number },
  onNode: (node: Record<string, unknown>) => void,
): Promise<boolean> {
  let after: string | null = null;
  for (;;) {
    if (budget.left <= 0) return true;
    const raw: unknown = await client.graphql<unknown>(query, { ...vars, after });
    const conn = pick(pick(pick(raw, 'viewer'), 'contributionsCollection'), field);
    for (const n of arr(conn.nodes, `${field}.nodes`)) {
      if (budget.left <= 0) return true;
      const node = asRecord(n, `${field} node`);
      // GitHub returns a RestrictedContribution (no pullRequest/issue) for hidden items: skip it.
      if (node.pullRequest === null || node.issue === null) continue;
      onNode(node);
      budget.left -= 1;
    }
    const pi = pick(conn, 'pageInfo');
    if (pi.hasNextPage !== true) return false;
    const cursor = pi.endCursor;
    if (typeof cursor !== 'string' || cursor.length === 0 || cursor === after) {
      throw new GitHubError('BAD_RESPONSE', `${field}: pagination cursor missing or repeated`);
    }
    after = cursor;
  }
}

export async function fetchReleases(
  client: GitHubClient,
  login: string,
  window: SyncWindow,
  etag: string | null,
): Promise<{ releases: ReleaseNode[]; etag: string | null; unchanged: boolean }> {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login)) throw new GitHubError('BAD_RESPONSE', 'unexpected login format');
  const out: ReleaseNode[] = [];
  let newEtag = etag;
  for (let page = 1; page <= MAX_RELEASE_PAGES; page += 1) {
    const res = await client.rest(`/users/${login}/events/public?per_page=100&page=${page}`, { etag: page === 1 ? etag : null });
    if (res.status === 304) return { releases: [], etag, unchanged: true };
    if (page === 1) newEtag = res.etag;
    const events = arr(res.body, 'events');
    for (const e of events) {
      const ev = asRecord(e, 'event');
      if (ev.type !== 'ReleaseEvent') continue;
      const payload = pick(ev, 'payload');
      if (payload.action !== 'published') continue;
      const release = pick(payload, 'release');
      const repo = pick(ev, 'repo');
      const createdAt = str(ev.created_at, 'created_at');
      if (createdAt < window.from || createdAt > window.to) continue;
      const nodeId = typeof release.node_id === 'string' ? release.node_id : String(int(release.id, 'release.id'));
      out.push({ id: nodeId, occurredAt: createdAt, repoId: int(repo.id, 'repo.id'), repoName: str(repo.name, 'repo.name') });
    }
    if (events.length < 100) break;
  }
  return { releases: out, etag: newEtag, unchanged: false };
}

// ---------- validation helpers (trust boundary: GitHub responses) ----------

function bad(what: string): never {
  throw new GitHubError('BAD_RESPONSE', `unexpected GitHub response shape: ${what}`);
}
function asRecord(v: unknown, what: string): Record<string, unknown> {
  return isRecord(v) ? v : bad(what);
}
function pick(v: unknown, key: string): Record<string, unknown> {
  const r = asRecord(v, key || 'object');
  if (key === '') return r;
  return asRecord(r[key], key);
}
function arr(v: unknown, what: string): unknown[] {
  return Array.isArray(v) ? v : bad(what);
}
function str(v: unknown, what: string): string {
  return typeof v === 'string' && v.length > 0 ? v : bad(what);
}
function optStr(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}
function int(v: unknown, what: string): number {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : bad(what);
}
function nonNegInt(v: unknown, what: string): number {
  const n = int(v, what);
  return n >= 0 ? n : bad(what);
}
function parseRepo(v: unknown): RepoRef {
  const r = asRecord(v, 'repository');
  return {
    databaseId: int(r.databaseId, 'repository.databaseId'),
    nameWithOwner: str(r.nameWithOwner, 'repository.nameWithOwner'),
    isPrivate: r.isPrivate === true,
    isFork: r.isFork === true,
  };
}
function parseCalendar(collection: Record<string, unknown>): { date: string; count: number }[] {
  const out: { date: string; count: number }[] = [];
  const weeks = arr(pick(collection, 'contributionCalendar').weeks, 'weeks');
  for (const w of weeks) {
    for (const d of arr(asRecord(w, 'week').contributionDays, 'contributionDays')) {
      const day = asRecord(d, 'day');
      out.push({ date: str(day.date, 'date'), count: nonNegInt(day.contributionCount, 'contributionCount') });
    }
  }
  return out;
}
