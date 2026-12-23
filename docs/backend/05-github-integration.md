# 05. GitHub Authentication and Contribution Synchronization

Status: PROPOSED design; pure-TypeScript implementation of DT-503 to DT-505 lives in `packages/github-sync/` (fixture-tested, not wired to an API or database yet; see `docs/progress/s5.md`). Key and planning logic prototype: `prototypes/backend-contracts/src/claims.ts` (12 tests pass, including parity with the real `CONTRIBUTION_REWARD_RULES`). No GitHub App or OAuth App is registered. No live GitHub call has been made. Items that only a live test can settle are listed as V-1 to V-5.

## 1. Documentation reviewed (read on 2026-12-24)

| Source | What it establishes for this design |
|---|---|
| [Scopes for OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps) | No scope = read-only public information. `repo` = full read/write on code and more. `repo:status` = read/write commit statuses. `read:user` = read profile data. `user:email` is separate. A user may grant less than requested, so the granted `scope` in the token response must be read |
| [Authorizing OAuth apps](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) | Web flow with `state` and PKCE (`S256` only). Code expires in 10 minutes. Expiring tokens: access 8 hours, refresh 6 months without use, `offline_access` scope opts in. From **January 5, 2027** newly registered GitHub Apps and OAuth apps only support expiring user tokens |
| [Generating a user access token for a GitHub App](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) | GitHub Apps have no scopes; permissions are set on the app. User token = intersection of app and user permissions. Expiring by default (8 h / 6 months). Token prefix `ghu_` |
| [Deciding when to build a GitHub App](https://docs.github.com/en/apps/creating-github-apps/about-creating-github-apps/deciding-when-to-build-a-github-app) | GitHub Apps are generally preferred: fine-grained permissions, repository selection, expiring tokens |
| [GraphQL users reference](https://docs.github.com/en/graphql/reference/users) | `User.contributionsCollection(from, to)`: default window one year. Fields: `contributionCalendar` (per-day `contributionCount`), `restrictedContributionsCount` (non-zero only if the user shares private counts), `commitContributionsByRepository` (per repo and day `commitCount`, `occurredAt`), `pullRequestContributions`, `issueContributions`, `pullRequestReviewContributions` ("most recently submitted review for each PR"). **"Contributions in private and internal repositories are only included with the optional `read:user` scope."** |
| [Profile contributions reference](https://docs.github.com/en/account-and-profile/reference/profile-contributions-reference) | What counts: commits only on default branch or `gh-pages`, in non-fork repos, with an email linked to the account, and the user is collaborator/member/forker or opened a PR or issue. Issues and PRs only in non-fork repos; GitHub caps how many it shows. Private contributions appear to others as per-day counts with no detail. Commit time uses the commit's time zone; PRs and issues use the browser's time zone |
| [REST events](https://docs.github.com/en/rest/activity/events) | Timeline holds up to **300 events from the last 30 days**. Latency "anywhere from 30s to 6h". ETag polling, `X-Poll-Interval` must be obeyed. Not for real-time use |
| [Event types](https://docs.github.com/en/rest/using-the-rest-api/github-event-types) | `PushEvent` payload documents `push_id`, `ref`, `head`, `before` and no commit list. `ReleaseEvent` action `published`. `PullRequestReviewEvent`, `IssuesEvent`, `PullRequestEvent` exist |
| [GraphQL rate limits](https://docs.github.com/en/graphql/overview/rate-limits-and-node-limits-for-the-graphql-api) | `first`/`last` required, 1 to 100; 500,000 node cap. Secondary limits: avoid concurrent requests; honor `retry-after`; else wait at least a minute and back off exponentially; continued violation can get the integration banned |
| [OAuth authorizations REST](https://docs.github.com/en/rest/apps/oauth-applications) | `DELETE /applications/{client_id}/grant` (Basic auth with client id and secret, body `access_token`) deletes the grant and all the app's tokens for that user |

## 2. Aggregate counts versus individually identifiable events

This distinction drives the dedupe design.

| Data | Kind | Identity GitHub gives | Includes private repos | Source | Use in Commitopia |
|---|---|---|---|---|---|
| Calendar day count (`contributionCalendar.contributionDays`) | **Aggregate** (all contribution kinds mixed) | A date and a number | Counts only, if the user shares private counts and the token has `read:user` | GraphQL | Active-day bonus **only** |
| `restrictedContributionsCount` | **Aggregate**, anonymous | None | Yes (that is its point) | GraphQL | Informational. Never itemized, never typed |
| Commits per repo per day (`commitContributionsByRepository`) | **Aggregate by repo and day** | Repo id, date, `commitCount`. No commit SHAs or messages | Public repos itemized; private repos appear as restricted counts | GraphQL | `commit` rewards, keyed by repo+day with a quantity |
| Opened PRs (`pullRequestContributions`) | **Item** | PR node id, `merged`, `mergedAt` | Public repos only without repo access | GraphQL | `pr_opened`, `pr_merged` |
| Reviews (`pullRequestReviewContributions`) | **Item**, latest review per PR | PR node id (and review id) | Public only | GraphQL | `pr_review`, keyed by PR |
| Opened issues (`issueContributions`) | **Item** | Issue node id, `state`, `stateReason`, `closedAt` | Public only | GraphQL | See D-3 for `issue_resolved` |
| Releases | **Item** | Release id | Public only | REST public events, 30-day window | `release`, best effort (D-4) |
| Commit SHAs, messages, diffs | Item | n/a | n/a | **Not fetched** | Never |

Consequences:

- Commits can only be rewarded as an aggregate with a quantity, because the documented `PushEvent` payload has no commit list and GraphQL gives per-repo, per-day counts. A commit "event" with a SHA is not obtainable without repository read access, which Commitopia will not request.
- Private activity is visible only as an anonymous count. It can support the active-day bonus. It cannot earn typed rewards, so a private commit and a public commit are never confused.
- A calendar day count mixes kinds, so using it for typed rewards would double-count against items. This is prevented by construction (section 5).

## 3. Authentication design

### Choice (D-9 settled, 2026-12-24)

**GitHub OAuth App**, web flow, `state` + PKCE (S256), expiring tokens (`offline_access`). Default requested scope: **`offline_access` only**, which gives public data and an expiring token. Optional upgrade: the player chooses "Include my private contribution counts" and the app re-authorizes with `offline_access read:user`.

Evidence and reasoning are in `docs/progress/s5.md` (section "DT-501 / D-9") and `docs/GITHUB_INTEGRATION.md` (permission matrix). Short form:

- A zero-permission GitHub App can read public resources through a user access token (documented: "implicit permissions to read public resources when acting on behalf of a user"). So for public-only play the two options are equivalent.
- The GraphQL reference states "Contributions in private and internal repositories are only included with the optional `read:user` scope". GitHub Apps have no scopes and no documented app permission replaces it. Only the OAuth App has a documented route to private contribution counts.
- Both support PKCE S256 and expiring tokens (8 h access, 6 months refresh). From 2027-01-05 new OAuth Apps and GitHub Apps only support expiring tokens, so the design handles refresh from day one.
- Cost accepted: OAuth Apps have lower, non-scaling rate limits and GitHub generally prefers GitHub Apps. Alpha scale is small. The `TokenVaultPort` and `GitHubClient` do not depend on the app type; switching to a GitHub App changes the authorize URL builder, drops `read:user`, and gives up private day counts.
- Not settled by documents: whether a zero-permission GitHub App token can see private day counts (V-1). That needs a live test account and stays open.
### Flow

```
Browser                    Commitopia API                          GitHub
  | GET /auth/github/start?returnTo&includePrivateCounts
  |------------------------>| state = 32 random bytes; verifier = 32 random bytes
  |                         | store AuthFlow{hash(state), enc(verifier), returnTo, expires +10m}
  |<-- 302 -----------------| authorize?client_id&redirect_uri&state&code_challenge=S256(verifier)
  |                         |          &scope=offline_access[ read:user]
  | ... user approves ...
  | GET /auth/github/callback?code&state
  |------------------------>| find AuthFlow by hash(state); delete it (single use); check not expired
  |                         | POST /login/oauth/access_token {client_id, client_secret, code, redirect_uri, code_verifier}
  |                         |------------------------------------------->|
  |                         |<-- access_token, refresh_token, expires_in, scope
  |                         | GraphQL viewer { databaseId login name avatarUrl }
  |                         | transaction: upsert User + GitHubAccount(enc tokens), create city if new
  |                         | new session id; Set-Cookie __Host-dt_session
  |<-- 302 returnTo --------|
```

Rules:

- `state` is random, single use, stored hashed, bound to a short-lived cookie `__Host-dt_flow` so a callback from another browser is rejected.
- `redirect_uri` is fixed in config, never taken from the request. `returnTo` is a validated relative path.
- The client secret and tokens never reach the browser, logs or error messages. Token exchange uses a server-side `fetch`; the response is never logged.
- Granted scopes come from the token response, stored as `grantedScopes`. If `read:user` was requested but not granted, the account runs in public-only mode and the UI says so.
- Identity key is GitHub's numeric `databaseId`. `login` is refreshed on each sync because it can change. A GitHub account links to one Commitopia user (`githubUserId` unique).
- Sign-in with an existing session and a different GitHub account is refused with a clear message; linking a second GitHub account is out of scope.
- Session fixation: a new session id is issued at callback. The previous one is revoked.

### Token storage and refresh

- Tokens are encrypted with AES-256-GCM, envelope format `v<keyVersion>.<iv>.<ciphertext>.<tag>`, keys from `TOKEN_ENCRYPTION_KEYS`. Rotation: add a new key first in the list; reads use the version prefix; a background pass re-encrypts.
- Access tokens last 8 hours. Before each sync, if expiry is within 5 minutes, refresh. A refresh token is single-use (a new one is returned), so refresh happens under `pg_advisory_xact_lock(hash(githubAccountId))` and the new pair is stored in the same transaction.
- `bad_refresh_token` or revoked grant -> `GitHubAccount.status = REAUTH_REQUIRED`, tokens deleted, scheduled syncs stop for that user, and `SessionDto.github.status` tells the UI to show "Reconnect GitHub". No reward is lost; the next sync after reconnect covers the lookback window.
- Disconnect: call `DELETE /applications/{client_id}/grant` (best effort, logged on failure), then delete tokens locally regardless.

## 4. Synchronization design

### Windows

- First sync: `windowFrom = now - 30 days`. Later syncs: `windowFrom = now - 14 days`, always overlapping previous windows. Overlap is safe because claims are idempotent (section 5). It also catches PRs that are merged days after they were opened and counts GitHub revises after the fact.
- `windowTo = now`. A single `contributionsCollection` call spans at most one year, so one call covers any window used here.
- Defaults are decision D-6. A longer first window increases historical farming; a shorter one disappoints new players.

### Job lifecycle (PostgreSQL as the queue)

1. `POST /contributions/sync` or the scheduler inserts a `ContributionSync` row `QUEUED`. The partial unique index allows one active job per user; a second insert fails and the existing job is returned.
2. A worker claims a due job: `UPDATE ... SET status='RUNNING', leaseOwner, leaseExpiresAt = now()+5min WHERE id = (SELECT id ... WHERE status='QUEUED' AND nextRunAt <= now() ORDER BY nextRunAt FOR UPDATE SKIP LOCKED LIMIT 1)`.
3. The worker renews the lease between GitHub calls. A job whose lease expired is reset to `QUEUED` with `attempts + 1`.
4. Retry policy: GitHub 5xx or network error -> exponential backoff 30 s, 2 min, 10 min, 1 h, then `FAILED` after 5 attempts. `retry-after` or `x-ratelimit-reset` -> `nextRunAt` set to that time and `status` back to `QUEUED` without counting an attempt. Auth failure -> `FAILED` with `GITHUB_REAUTH_REQUIRED`, link status updated. A primary rate limit exhausted is `GITHUB_RATE_LIMITED`.
5. The worker is sequential per user and across users uses concurrency 1 by default (GitHub advises against concurrent requests). Each GraphQL request includes `rateLimit { cost remaining resetAt }`; the worker stops early when `remaining` is below a safety margin and records it on the job.
6. Scheduled sync: every 6 hours per linked account (configurable), skipped for accounts with `REAUTH_REQUIRED` or with no session activity in 30 days.

### Fetch plan

One GraphQL document per page set, always with `first <= 100`, paginating with cursors:

```graphql
query Sync($from: DateTime!, $to: DateTime!) {
  rateLimit { cost remaining resetAt }
  viewer {
    databaseId
    login
    contributionsCollection(from: $from, to: $to) {
      restrictedContributionsCount
      contributionCalendar { weeks { contributionDays { date contributionCount } } }
      commitContributionsByRepository(maxRepositories: 100) {
        repository { databaseId nameWithOwner isPrivate isFork }
        contributions(first: 100) { nodes { occurredAt commitCount } pageInfo { hasNextPage endCursor } }
      }
      pullRequestContributions(first: 100) {
        nodes { occurredAt pullRequest { id number merged mergedAt repository { databaseId nameWithOwner isPrivate isFork } } }
        pageInfo { hasNextPage endCursor }
      }
      issueContributions(first: 100) {
        nodes { occurredAt issue { id number state stateReason closedAt repository { databaseId nameWithOwner isPrivate isFork } } }
        pageInfo { hasNextPage endCursor }
      }
      pullRequestReviewContributions(first: 100) {
        nodes { occurredAt pullRequest { id repository { databaseId nameWithOwner isPrivate isFork } } }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}
```

This query is a draft. It has not been executed. V-2 covers field-level verification against the live schema (the GraphQL explorer or an introspection query) before DT-503.

Releases: `GET /users/{login}/events/public?per_page=100` with the stored ETag. A `304` costs no rate limit and ends the step. Keep `ReleaseEvent` with `action = published`, in the window, on a public repo, authored by the user.

Filtering rules applied before anything is stored:

- Drop any item whose repository `isPrivate` is true, or `isFork` is true (GitHub does not count forks for the profile either).
- Never store titles, messages, bodies, branch names or SHAs.
- `summary` is generated: for example `Merged PR #123 in owner/repo`, only when the repository is public. Private aggregates store no repository fields.
- Cap per sync: 2,000 observations. Excess is not fetched; the next sync continues, and the job is marked `PARTIAL`.

### Normalization to claims

| Observation | `claimKey` | `type` | `granularity` | Quantity |
|---|---|---|---|---|
| PR opened in window | `gh:item:pr_opened:<PR node id>` | `PR_OPENED` | ITEM | 1 |
| That PR is merged (any time observed) | `gh:item:pr_merged:<PR node id>` | `PR_MERGED` | ITEM | 1, day = `mergedAt` UTC day |
| Review contribution | `gh:item:pr_review:<PR node id>` | `PR_REVIEW` | ITEM | 1 |
| Issue observed closed as completed | `gh:item:issue_resolved:<issue node id>` | `ISSUE_RESOLVED` | ITEM | 1, day = `closedAt` UTC day (D-3) |
| Release published | `gh:item:release:<release id>` | `RELEASE` | ITEM | 1 |
| Commits to a public repo on a day | `gh:agg:commit:<repo databaseId>:<YYYY-MM-DD>` | `COMMIT` | AGGREGATE_REPO_DAY | `commitCount` |
| Calendar day with count >= 1 | `gh:cal:active_day:<YYYY-MM-DD>` | `ACTIVE_DAY_BONUS` | AGGREGATE_DAY | 1 |

Day policy: every claim belongs to the **UTC** day of the timestamp GitHub returns (`utcDayKey`). GitHub's own graph uses time zones differently for commits, PRs and issues, so a player's Commitopia day can differ from the day on their profile. This is a stated limitation, not a bug. `contributionDays.date` is used as given for the active-day bonus.

The review key is the PR node id, not the review id, because GitHub returns only the latest review per PR. A review-id key would pay again when a second review replaces the first.

## 5. Deduplication and revision handling

Three layers, any one sufficient:

1. **Namespaced keys** (table above). Item keys are GitHub node ids. Aggregates are `(repo, day)`. A key belongs to exactly one namespace and one granularity; a `CHECK` verifies they agree.
2. **High-water mark.** `ContributionEvent.consumedQuantity` records units already rewarded or capped for a claim. `planClaims` pays only `observedQuantity - consumedQuantity` (floor 0). Properties proved by tests: replay pays nothing; an upward revision pays only the difference; a downward revision pays nothing and never claws back; two observations of one key in a batch merge to the larger.
3. **Database uniqueness.** `UNIQUE (githubUserId, claimKey)`. Keyed on the GitHub numeric id, so unlinking and relinking to another Commitopia account cannot re-earn.

### No double reward between aggregate and event sources

The rule is structural: **calendar data can mint only `ACTIVE_DAY_BONUS`** (checked by `CHECK (source <> 'GITHUB_CALENDAR' OR type = 'ACTIVE_DAY_BONUS')`). Typed rewards come only from item and repo-day aggregates, whose keys are disjoint by namespace. A day's calendar count is never converted into commits, PRs or reviews. So the same activity cannot be paid once as a calendar count and again as an event: they pay different things.

The existing client rule (`calendar_conflict`) blocks the calendar when a day has any GitHub event. Under this design a day with PRs still earns its active-day bonus once, and private-only days earn it too. That is a behavior change in `GAME_ECONOMY.md` item 6 and needs owner sign-off (D-5). Alternative if the owner rejects it: keep the existing rule and suppress the bonus on days with item claims.

Daily caps are shared across claims: `DailyContributionUsage (userId, dayKey, type)` counts rewarded units. Two repositories on one day share the 12-unit commit cap (tested). Caps use the same arithmetic as the client's `ingestContributions`: soft cap switches to the diminished multiplier, hard cap pays 0, rounding per unit.

### Applying a sync

In chunks of at most 100 claims, each chunk one transaction:

```
BEGIN
  SELECT ... FROM "City" WHERE ownerId = $u FOR UPDATE          -- same lock as commands
  upsert ContributionEvent rows (observedQuantity = max(old, new); lastSeenAt)
  load consumedQuantity per claim and DailyContributionUsage for touched days
  plan = planClaims(observations, consumed, usage, CONTRIBUTION_REWARD_RULES)
  for each decision with rewardedUnits > 0:
      LedgerService.grant(city, plan.reward, key = 'claim:' || eventId || ':' || consumedQuantity)
  update consumedQuantity, rewardedUnits, cappedUnits; upsert DailyContributionUsage
  update city xp/level (and level rewards) like any XP gain
  bump City.revision
COMMIT
```

A crash between chunks leaves earlier chunks committed and later ones unprocessed; the retry recomputes from the high-water marks and pays only what is missing. A grant key includes `consumedQuantity`, so even a bug that replays a decision hits the ledger's unique key.

### Corrections and deletions on GitHub

Reward policy is non-punitive and one-way: a deleted PR, a force-pushed commit or a lowered count never reduces a balance or removes a building (AGENTS economy rule 4, "no decay punishment"). The event keeps its `observedQuantity` for explanation but `consumedQuantity` never decreases. The abuse this permits (open then delete) is bounded by the daily hard caps.

## 6. Anti-abuse

- Daily hard caps per type (existing economy).
- Item claims count only public, non-fork repositories, matching what GitHub shows on profiles.
- A merged PR earns `pr_merged` only when GitHub reports `merged = true`. Opening and merging PRs in the user's own throwaway repository is the main cheap loop; caps limit it to 4 merged PRs a day. Stronger measures (minimum repo age, requiring a second human) are not proposed for alpha. Open question for the owner (D-10).
- A manual sync cooldown (default 5 minutes) and one active job per user protect GitHub quota.
- Clients cannot submit contribution data. There is no endpoint that accepts events.

## 7. Verification still required (live, before DT-503 is accepted)

| ID | Question | How to settle |
|---|---|---|
| V-1 | Does a token with no scope (OAuth App) return public PRs, issues, reviews and commit aggregates through `viewer.contributionsCollection`? Does scope `read:user` add `restrictedContributionsCount` and private day counts? Would a zero-permission GitHub App token behave the same? | Smoke test with a controlled test account that has public and private activity and "private contributions" enabled |
| V-2 | Exact field names and types in the draft query; whether `occurredAt` for `CreatedCommitContribution` is a day boundary or a time; pagination behavior of `commitContributionsByRepository` past 100 days | Run the draft against the live schema; record fixtures |
| V-3 | Does `GET /users/{login}/events/public` with the user's token return the user's own `ReleaseEvent` within minutes or only hours; ETag `304` behavior | Publish a release in a test repo; poll |
| V-4 | Grant revocation: confirm `DELETE /applications/{client_id}/grant` behavior with an expiring token | Test account |
| V-5 | Lookback correctness for PRs opened before the window and merged inside it (not returned by `contributionsCollection` for that window) | Test account; if confirmed, accept the limitation or add a bounded search query for recently merged public PRs by the user |

Until these pass, the provider is behind a feature flag, and the UI must not claim real contribution tracking.

## 8. What is never done

- No private repository access. No write scope. No email. No organization membership scope.
- No commit message, title, diff or file content is read or stored.
- No webhook endpoint in alpha (a GitHub App webhook would avoid polling, but it requires a public endpoint, signature verification, and installation on repositories; not justified by the measured need yet).
- No fabricated activity. When GitHub data is unavailable the sync fails visibly with a typed code; it never substitutes demo data.
