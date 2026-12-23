// Stable claim keys. A key belongs to exactly one namespace; namespaces never overlap:
//   gh:item:<kind>:<githubNodeId>          one GitHub object (PR, issue, release)
//   gh:agg:commit:<repoDbId>:<YYYY-MM-DD>  commits by the user in one repo on one UTC day
//   gh:cal:active_day:<YYYY-MM-DD>         the one active-day bonus for a UTC day; the only key calendar data may mint

export type ItemClaimKind = 'pr_opened' | 'pr_merged' | 'issue_resolved' | 'pr_review' | 'release';

const NODE_ID = /^[A-Za-z0-9_=+/-]{1,200}$/;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDayKey(dayKey: string): boolean {
  if (!DAY_KEY.test(dayKey)) return false;
  const d = new Date(`${dayKey}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(dayKey);
}

/** UTC day policy: every claim belongs to the UTC calendar day of the timestamp GitHub returned. */
export function utcDayKey(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) throw new RangeError('timestamp is not a valid ISO date');
  return d.toISOString().slice(0, 10);
}

export const claimKey = {
  /**
   * `pr_review` is keyed by the PR node id, not the review id: GitHub returns only the latest
   * review per PR, so a review-id key would pay again when a second review replaces the first.
   */
  item(kind: ItemClaimKind, githubNodeId: string): string {
    if (!NODE_ID.test(githubNodeId)) throw new RangeError('invalid GitHub node id');
    return `gh:item:${kind}:${githubNodeId}`;
  },
  commitsRepoDay(repoDatabaseId: number, dayKey: string): string {
    if (!Number.isSafeInteger(repoDatabaseId) || repoDatabaseId <= 0) throw new RangeError('invalid repository id');
    if (!isValidDayKey(dayKey)) throw new RangeError('invalid dayKey');
    return `gh:agg:commit:${repoDatabaseId}:${dayKey}`;
  },
  activeDay(dayKey: string): string {
    if (!isValidDayKey(dayKey)) throw new RangeError('invalid dayKey');
    return `gh:cal:active_day:${dayKey}`;
  },
} as const;

export function namespaceOf(key: string): 'item' | 'aggregate_repo_day' | 'aggregate_day' | null {
  if (key.startsWith('gh:item:')) return 'item';
  if (key.startsWith('gh:agg:commit:')) return 'aggregate_repo_day';
  if (key.startsWith('gh:cal:active_day:')) return 'aggregate_day';
  return null;
}

export function addUtcDays(dayKey: string, days: number): string {
  const d = new Date(`${dayKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
