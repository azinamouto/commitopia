// Snapshot -> observations with stable keys.
//
// Filtering (before anything is stored or rewarded):
//  - private and fork repositories are dropped (GitHub does not show forks on profiles either);
//  - no title, message, body, branch or SHA is ever read, so none can be stored;
//  - `summary` is generated text and exists only for public repositories.
// Calendar data never produces a typed claim. It only feeds deriveActiveDays (policy.ts).

import { claimKey, utcDayKey } from './keys';
import { deriveActiveDays, withinWindow, type CalendarDay } from './policy';
import type { ContributionsSnapshot, RepoRef } from './provider';
import type { Observation } from './types';

function publicRepo(repo: RepoRef): boolean {
  return !repo.isPrivate && !repo.isFork;
}

export interface NormalizedSync {
  observations: Observation[];
  /** Counts for the sync outcome and the explain view. Never contains repository names. */
  dropped: { privateOrFork: number; outsideWindow: number; unusable: number };
}

export function normalizeSnapshot(snapshot: ContributionsSnapshot): NormalizedSync {
  const items: Observation[] = [];
  const dropped = { privateOrFork: 0, outsideWindow: 0, unusable: 0 };

  // Commits: aggregate per (repo, UTC day). Two GitHub nodes that map to one UTC day add up.
  const commitTotals = new Map<string, Observation>();
  for (const entry of snapshot.commits) {
    if (!publicRepo(entry.repo)) {
      dropped.privateOrFork += 1;
      continue;
    }
    for (const day of entry.days) {
      if (day.commitCount < 1) continue;
      const dayKey = safeDay(day.occurredAt);
      if (dayKey === null) { dropped.unusable += 1; continue; }
      const key = claimKey.commitsRepoDay(entry.repo.databaseId, dayKey);
      const prev = commitTotals.get(key);
      commitTotals.set(key, {
        claimKey: key, type: 'commit', dayKey, source: 'github_event', granularity: 'aggregate_repo_day',
        observedQuantity: (prev?.observedQuantity ?? 0) + day.commitCount,
        summary: `Commits in ${entry.repo.nameWithOwner}`,
      });
    }
  }
  items.push(...commitTotals.values());

  for (const pr of snapshot.pullRequests) {
    if (!publicRepo(pr.repo)) { dropped.privateOrFork += 1; continue; }
    const opened = safeDay(pr.occurredAt);
    if (opened === null) { dropped.unusable += 1; continue; }
    items.push({
      claimKey: claimKey.item('pr_opened', pr.id), type: 'pr_opened', dayKey: opened, observedQuantity: 1,
      source: 'github_event', granularity: 'item', summary: `Opened PR #${pr.number} in ${pr.repo.nameWithOwner}`,
    });
    if (pr.merged && pr.mergedAt) {
      const merged = safeDay(pr.mergedAt);
      if (merged === null) { dropped.unusable += 1; continue; }
      items.push({
        claimKey: claimKey.item('pr_merged', pr.id), type: 'pr_merged', dayKey: merged, observedQuantity: 1,
        source: 'github_event', granularity: 'item', summary: `Merged PR #${pr.number} in ${pr.repo.nameWithOwner}`,
      });
    }
  }

  for (const rv of snapshot.reviews) {
    if (!publicRepo(rv.repo)) { dropped.privateOrFork += 1; continue; }
    const day = safeDay(rv.occurredAt);
    if (day === null) { dropped.unusable += 1; continue; }
    items.push({
      claimKey: claimKey.item('pr_review', rv.prId), type: 'pr_review', dayKey: day, observedQuantity: 1,
      source: 'github_event', granularity: 'item', summary: `Reviewed a PR in ${rv.repo.nameWithOwner}`,
    });
  }

  // D-3: an issue the user opened pays once it is observed closed as completed.
  for (const is of snapshot.issues) {
    if (!publicRepo(is.repo)) { dropped.privateOrFork += 1; continue; }
    if (is.state !== 'CLOSED' || is.stateReason !== 'COMPLETED' || !is.closedAt) continue;
    const day = safeDay(is.closedAt);
    if (day === null) { dropped.unusable += 1; continue; }
    items.push({
      claimKey: claimKey.item('issue_resolved', is.id), type: 'issue_resolved', dayKey: day, observedQuantity: 1,
      source: 'github_event', granularity: 'item', summary: `Resolved issue #${is.number} in ${is.repo.nameWithOwner}`,
    });
  }

  // D-4: releases are best effort (public events, 30-day window).
  for (const rel of snapshot.releases) {
    const day = safeDay(rel.occurredAt);
    if (day === null) { dropped.unusable += 1; continue; }
    items.push({
      claimKey: claimKey.item('release', rel.id), type: 'release', dayKey: day, observedQuantity: 1,
      source: 'github_event', granularity: 'item', summary: `Published a release in ${rel.repoName}`,
    });
  }

  const inWindow = withinWindow(items, snapshot.window);
  dropped.outsideWindow = items.length - inWindow.length;

  const calendar: CalendarDay[] = snapshot.calendarDays.map((d) => ({ dayKey: d.date, count: d.count }));
  const active = deriveActiveDays(inWindow, calendar, snapshot.window);
  return { observations: [...inWindow, ...active], dropped };
}

function safeDay(ts: string): string | null {
  try {
    return utcDayKey(ts);
  } catch {
    return null;
  }
}
