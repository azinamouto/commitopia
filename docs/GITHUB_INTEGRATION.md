# Commitopia GitHub Integration

Status (2026-12-24): the production provider is implemented as a pure TypeScript package, `packages/github-sync/`, and verified against hand-written fixtures only. No OAuth App exists, no live GitHub call has been made, and nothing in `src/` or an API uses the package yet. The Sprint 5 gate is therefore NOT met. See `docs/progress/s5.md`.

## Provider Interface

All contribution sources implement `ContributionProvider` (`src/contracts/index.ts`).

### Production Provider (NestJS backend target)

Decision D-9 (settled from documentation, live checks pending): **GitHub OAuth App**, web flow with `state` and PKCE (S256), expiring tokens. Evidence: `docs/progress/s5.md`.

#### Permission matrix

| Capability | Requested | When | What it lets Commitopia do | What it does NOT allow |
|---|---|---|---|---|
| Public data (no scope) | nothing | always | Read the signed-in user's public profile id/login and public contribution data (commit counts per public repo and day, public PRs, issues, reviews, public release events) | No private data, no writes |
| `offline_access` | scope | always | Receive an expiring access token (8 h) and a refresh token (6 months) | No data access by itself |
| `read:user` | scope | only if the player ticks "include private contribution counts" | GitHub includes private and internal contributions in `contributionsCollection`, as anonymous per-day counts | Does not grant repository access. Also lets the token read profile fields; Commitopia never requests or stores them |
| `repo`, `public_repo`, `repo:status`, `user:email`, `read:org`, any `write:*` or `admin:*` | **never** | | | A token that comes back carrying any scope outside `{offline_access, read:user}` is rejected (`parseTokenResponse`) |

The earlier text allowed an optional `repo:status`. That scope is read and write access to commit statuses, so it was removed.

#### What is fetched, stored and rewarded

| Data | Fetched from | Stored | Rewarded as |
|---|---|---|---|
| Commit counts per public non-fork repo and UTC day | GraphQL `commitContributionsByRepository` | repo id, day, count, generated summary | `commit` (20 materials per commit baseline, caps apply) |
| Opened PRs, merged state and time | GraphQL `pullRequestContributions` | PR node id, day, generated summary | `pr_opened`, `pr_merged` |
| Latest review per PR | GraphQL `pullRequestReviewContributions` | PR node id, day | `pr_review` (keyed by PR id) |
| Opened issues closed as completed | GraphQL `issueContributions` | issue node id, day | `issue_resolved` (D-3) |
| Published releases (best effort, last 30 days) | REST `GET /users/{login}/events/public` | release id, day | `release` |
| Calendar day counts | GraphQL `contributionCalendar` | nothing (used in memory) | only the once-per-day `active_day_bonus`, and only for days that have no itemized public activity |
| Private repo activity, forks | not itemized | nothing | nothing |
| Titles, bodies, commit messages, SHAs, branch names, file contents, email | **never requested** (a test asserts the query text) | never | never |

#### Never rewarded twice

- Item keys are GitHub node ids. Commit keys are `(repo id, UTC day)` aggregates. The active-day bonus has one key per UTC day (`gh:cal:active_day:<day>`).
- Calendar data cannot mint typed rewards. A day that has itemized public activity gets its bonus from that activity and ignores the calendar count for that day. A private-only day (calendar count, no public items) gets the same single bonus key.
- Each claim keeps a high-water mark of consumed units. Units over a daily cap are consumed permanently. A count GitHub later revises down never claws back, and revising up pays only the difference.
- The ledger grant key is `claim:<claimKey>:<consumedQuantity>`, so a replayed decision still hits the ledger's unique key.
- Users never supply totals. The package has no entry point that accepts events from a client.

#### Limits and windows

- Day = UTC day of the timestamp GitHub returns. GitHub's own profile graph uses other time zones for some kinds, so a Commitopia day can differ from the profile day.
- First sync looks back 30 days; later syncs 14 days (D-6). The window starts at a UTC day boundary. Hard maximum 90 days.
- At most 2,000 observations per sync, `first: 100` per page, `maxRepositories: 100`. Excess marks the job `partial`; the next sync continues.
- Sequential requests only (one in flight), `retry-after` and `x-ratelimit-*` honored, early stop when fewer than 25 primary-limit points remain.
- Tokens are encrypted server-side, never sent to the browser, and masked by the redacting logger.

### Demo Provider (AI Studio Preview)
- `DemoContributionProvider` supplies deterministic, labeled sample developer activity batches.
- Clearly marked as `DEMO MODE` in UI and `source: 'DEMO'` in ledger records.
- Status: no production provider, OAuth flow or GitHub API call exists in `src/`. The package above is not wired into the client.
- Exercises the exact same reward calculation, daily caps, diminishing returns, and deduplication pipeline used by production.
