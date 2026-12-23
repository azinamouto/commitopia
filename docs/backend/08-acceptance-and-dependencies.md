# 08. Acceptance Criteria, Endpoint Checklist, Dependencies and Decisions

Status: PROPOSED. This maps the blueprint onto the tickets in `docs/DEVTOWN_SPRINT_0_TO_7.md` (DT-401 to DT-407, DT-501 to DT-507). Acceptance items extend, and do not replace, the ticket's own acceptance text. Nothing here is checked off: no ticket is implemented.

## 1. Build order (critical path)

```
DT-401 API foundation
  -> DT-402 schema + migrations (+ seeds)
      -> DT-403 sessions + authz (test identity only)
          -> DT-404 city commands  -> DT-405 atomic ledger   (developed together; 405 is the write path of 404)
              -> DT-406 frontend server mode          [needs the client owner; parallel stream]
              -> DT-407 security, operations baseline
Sprint 4 gate
  -> DT-501 GitHub contract (live checks V-1..V-5 start here; needs a test account + OAuth App)
      -> DT-502 sign-in / link / unlink
          -> DT-503 provider + normalization -> DT-504 reward policy + claims -> DT-505 sync reliability
              -> DT-506 player experience [client]  -> DT-507 privacy + integration QA
```

Parallelizable now, with no repo changes needed: the OAuth App registration for a test account, the PostgreSQL provisioning, the GitHub fixtures (once V-2 is run), the client-side ServerRepository design.

## 2. Acceptance criteria by ticket

Format: `AC-<ticket>.<n>` is a testable statement. Test layer from 07 in brackets.

### DT-401 NestJS API foundation and contracts

- AC-401.1 `server/` builds and starts without the Vite app running; `GET /health/live` is 200. [L5]
- AC-401.2 Boot fails with a clear message for each invalid env combination in 01 (missing `DATABASE_URL`, test identity in production, missing encryption key in production). [L5]
- AC-401.3 Every error response has the `ApiErrorBody` shape with a `requestId`; an unhandled exception returns `INTERNAL_ERROR` and leaks no stack, SQL or token. [L5]
- AC-401.4 `ValidationPipe` rejects unknown fields; the DTOs and `validators.ts` agree on a shared fixture set. [L1, L5]
- AC-401.5 `GET /api/v1/catalog` returns the definitions for `GAME_RULES_VERSION` and a stable `ETag`. [L5]
- AC-401.6 The frontend can select `demo` or `server` provider explicitly; there is no automatic fallback from server to demo. [client; L10]
- AC-401.7 Architecture test: nothing in `src/game-rules` or `src/contracts` imports Nest, Prisma, React, or Phaser. [L1]

### DT-402 PostgreSQL/Prisma schema and migrations

- AC-402.1 A fresh database migrates with `prisma migrate deploy` and seeds idempotently (run twice, same result). [L9]
- AC-402.2 The schema and migration history have no drift. [L9]
- AC-402.3 Every invariant I1 to I12 in 02 has a constraint or index and a failing-insert test. [L2]
- AC-402.4 Seeded `BuildingDefinition` rows equal `BUILDING_DEFINITIONS` (compared field by field). [L3]
- AC-402.5 An upgrade test applies migration N-1 with seeded data, then N, and passes the drift view. (From the second migration onward.) [L9]
- AC-402.6 Runtime role `commitopia_app` cannot `CREATE`, `DROP`, `TRUNCATE`. [L2]

### DT-403 Sessions and authorization

- AC-403.1 Unauthenticated calls to every non-public route return 401; expired and revoked sessions return `SESSION_EXPIRED`/401. [L5, generated from `ROUTES`]
- AC-403.2 Another user's building id returns 404 on every building route. [L5]
- AC-403.3 Non-GET without a valid `Origin` and `X-CSRF-Token` returns 403 `CSRF_REJECTED`. [L5]
- AC-403.4 Cookie flags equal SEC-01. The DB holds only a token hash. [L5]
- AC-403.5 The test-identity module is absent from the production module graph. [L5]
- AC-403.6 No token, cookie or secret appears in captured logs for any request in the suite. [L5]

### DT-404 Authoritative city commands

- AC-404.1 For each command in 03, success returns `CommandResultDto` and the revision rises by exactly 1; a rule rejection changes nothing, not even the revision. [L3, L5]
- AC-404.2 Stable error codes and statuses equal `ERROR_HTTP_STATUS`. [L5]
- AC-404.3 Concurrency tests 1, 2, 3, 4 in 07 pass on PostgreSQL. [L4]
- AC-404.4 A manipulated body (extra field, negative coordinate, unknown building, decimal rotation) is rejected with `VALIDATION_FAILED`. [L5]
- AC-404.5 Parity: a seeded sequence of 200 commands yields the same buildings, balances, level and XP in the in-memory rules and in the API. [L8]
- AC-404.6 Lazy completion: a building past `buildEndsAt` is `ACTIVE` in the next `GET /city` and its effects count in the next command. [L3]
- AC-404.7 `import-layout` with 400 placements never produces a negative balance, never grants resources, and reports each outcome. [L3]

### DT-405 Atomic resource ledger

- AC-405.1 After every L3/L4 test, `commitopia_ledger_drift` is empty. [L3, L4]
- AC-405.2 Retrying any command with the same key never adds a second ledger entry. [L4]
- AC-405.3 A simulated crash between ledger insert and commit leaves no balance, building or ledger change. [L4]
- AC-405.4 No controller can reach a grant: an architecture test fails if anything but `contributions`, level reward code, or city creation calls `LedgerService.grant`. [L1]
- AC-405.5 `UPDATE`/`DELETE` on ledger tables fails outside the deletion path. [L2]
- AC-405.6 `GET /ledger` paginates by keyset, returns only the caller's entries, and a page boundary never skips or repeats an entry under concurrent inserts. [L5]

### DT-406 Frontend server integration (client owner)

- AC-406.1 Server mode loads the snapshot, sends commands with idempotency keys and revisions, and adopts results. [L10]
- AC-406.2 A forced `REVISION_CONFLICT` shows a message and refetches; local state matches the server afterward. [L10]
- AC-406.3 Offline/timeout retry uses the same key and does not double-charge. [L10]
- AC-406.4 Importing a tampered local save (huge balances, fake event keys) through `import-layout` yields no extra resources. [L5, L10]
- AC-406.5 Demo mode shows its label and cannot reach any server route. [L10]

### DT-407 Security, reliability, operations baseline

- AC-407.1 Rate limits in 03 return 429 with `Retry-After`. [L5]
- AC-407.2 `commitopia_app` / `commitopia_migrate` separation verified; secrets scan passes in CI (SEC-14, SEC-16). [CI]
- AC-407.3 A backup restore drill is performed and recorded, and the restored database passes the drift view. [manual, recorded]
- AC-407.4 Threat table in 06 reviewed; each row has a passing test or a documented accepted risk. [review]
- AC-407.5 `EXPLAIN` reviewed for command, snapshot and sync-apply queries; no sequential scan on tables over 10,000 rows in test data. [L3]

**Sprint 4 gate (proposed evidence):** AC-401 to AC-407 pass in CI; concurrency suite green 10 consecutive runs; no open P0 security finding.

### DT-501 GitHub data and permission contract

- AC-501.1 05 section 1 documentation links are re-read on the day of implementation; any change is recorded.
- AC-501.2 V-1 to V-5 executed with a controlled account; results recorded with fixtures. Open items are written down, not assumed.
- AC-501.3 The permission matrix in 05 and 06 equals the registered OAuth App: callback URL set, requested scopes `offline_access` and optional `read:user` only, no write or repo scopes. [manual checklist]

### DT-502 Sign-in, linking, disconnect

- AC-502.1 A test GitHub account signs in, a city is created once, and a second sign-in reuses it. [L7, L10 with fake]
- AC-502.2 Replayed or tampered `state`, missing flow cookie, expired flow (> 10 min), and a reused callback are all rejected without creating a session. [L5]
- AC-502.3 Tokens are encrypted at rest; a database dump and the logs contain no plaintext token. [L3, L5]
- AC-502.4 Expiring token refresh works; a failed refresh sets `REAUTH_REQUIRED` and stops scheduled syncs. [L6]
- AC-502.5 Unlink revokes the grant (best effort), deletes tokens, and keeps the city. Sync afterward returns `GITHUB_NOT_LINKED`. [L5, L7]
- AC-502.6 Scope reality: if GitHub grants less than requested, `grantedScopes` reflects it and the UI shows public-only mode. [L6]

### DT-503 Contribution provider and ingestion

- AC-503.1 With fixtures, each type is normalized to the key in 05 section 4; private and fork repositories are dropped; no title, message or SHA is stored. [L6]
- AC-503.2 Calendar and item sources are separate namespaces; the DB rejects a calendar claim with a typed reward. [L2]
- AC-503.3 Pagination works on every connection (fixtures with more than 100 nodes). [L6]
- AC-503.4 GitHub unavailable produces a typed failure and zero fabricated events. [L6]
- AC-503.5 Observation cap per sync enforced; job ends `PARTIAL` and resumes. [L6]

### DT-504 Reward policy and attribution

- AC-504.1 Replay, overlapping windows, upward and downward revisions behave as proved in L1 tests, and the same through the DB. [L1, L3]
- AC-504.2 Two parallel syncs and a command in parallel produce one grant per claim and a clean drift view. [L4]
- AC-504.3 Caps are shared across repositories and across syncs on the same UTC day. [L3]
- AC-504.4 Unlink then relink the same GitHub account: no new reward for old claims. Delete then re-signup: tombstones block. [L3]
- AC-504.5 `GET /contributions/events` explains every reward (type, day, quantity, rewarded, capped) without private details. [L5]
- AC-504.6 The owner decisions D-3 to D-6 are recorded in `docs/GAME_ECONOMY.md` by their owner before this ticket closes.

### DT-505 Manual and scheduled sync reliability

- AC-505.1 One active job per user (DB-enforced); concurrent `POST /contributions/sync` calls return the same job. [L4]
- AC-505.2 Worker killed mid-job: lease expires, job resumes, no duplicate rewards. [L4]
- AC-505.3 `403` with `retry-after`, primary limit exhaustion, `5xx` and auth failure follow the policy in 05 and are visible in `SyncDto.failure`. [L6]
- AC-505.4 Scheduler respects `SYNC_SCHEDULER_ENABLED` and the per-user interval; `REAUTH_REQUIRED` accounts are skipped. [L3]
- AC-505.5 Requests to GitHub are sequential per run; none exceed one in flight. [L6]

### DT-506 Real-mode player experience (client owner)

- AC-506.1 The UI shows the permission summary before sign-in, sync status and time, and rewards from the ledger. [L10]
- AC-506.2 Demo mode has no path to the real reward endpoints and no real-looking labels. [L10]
- AC-506.3 A repeat sync cannot duplicate rewards (UI shows `duplicate` counts). [L10 with fake gateway]

### DT-507 Privacy and integration QA

- AC-507.1 Zero activity, private-only activity, revoked token, unavailable API, day-boundary activity (23:59:59 and 00:00:00 UTC), disconnected account and duplicate account all behave as specified. [L6, L7]
- AC-507.2 Public town payload key set equals the whitelist; private and missing slugs are indistinguishable. [L5]
- AC-507.3 Delete account removes all rows listed in 06 section 6 and leaves only tombstones; a post-delete query finds no GitHub id, login, token or claim. [L3]
- AC-507.4 The privacy text states what persists after unlink and after deletion, and that backups expire on the retention schedule.
- AC-507.5 L7 smoke test with a controlled account recorded.

**Sprint 5 gate (proposed evidence):** AC-501 to AC-507 pass; a real authorized account signs in, syncs a contribution, earns permitted resources, builds, reloads, and a repeat sync pays nothing.

## 3. Endpoint checklist

Each row needs: DTO, guard set, error codes, integration test, authz test, rate limit. Sprint is when it is first needed.

| Endpoint | Sprint | Ticket |
|---|---|---|
| `GET /health/live`, `/health/ready` | 4 | DT-401 |
| `GET /api/v1/catalog` | 4 | DT-401 |
| `GET /api/v1/auth/session`, `POST /auth/logout` | 4 | DT-403 |
| `POST /api/v1/test/session` (test builds only) | 4 | DT-403 |
| `GET /api/v1/city`, `PATCH /city/settings` | 4 | DT-404 |
| `POST /city/buildings`, `PATCH .../move`, `PATCH .../rotate`, `POST .../upgrade`, `DELETE /city/buildings/:id`, `POST /city/expand` | 4 | DT-404, DT-405 |
| `POST /city/import-layout` | 4 | DT-406 |
| `GET /api/v1/ledger` | 4 | DT-405 |
| `GET /api/v1/towns/:slug` | 4 (read), 6 (social) | DT-404 |
| `GET /auth/github/start`, `GET /auth/github/callback` | 5 | DT-502 |
| `DELETE /auth/github/link`, `DELETE /account` | 5 | DT-502, DT-507 |
| `POST /contributions/sync`, `GET /contributions/sync/latest`, `GET /contributions/events` | 5 | DT-503 to DT-505 |

## 4. Integration dependencies

| Dependency | Needed by | Who provides | Blocking? |
|---|---|---|---|
| PostgreSQL 16 instance (dev, CI container, staging) | DT-402 | Owner/ops | Yes for L2-L5 |
| Two DB roles and provisioning script | DT-407 | Ops | Yes for AC-407.2 |
| GitHub **OAuth App** registered under the ALZA.Net org, callback URL, client id/secret in a secret store | DT-501, 502 | Owner (credentials) | Yes for Sprint 5; I cannot create it |
| A controlled GitHub test account with public and private activity, "private contributions" enabled | DT-501, 507 | Owner | Yes for V-1 to V-5 |
| Production domain, HTTPS, same-origin hosting | DT-407, 502 | Owner/ops | Needed before real sign-in |
| Token encryption keys and tombstone secret in a secret store | DT-402, 502 | Ops | Yes |
| Backup mechanism and retention period | DT-407 | Ops | Yes for AC-407.3 |
| Refactors in `src/game-rules` (id injection already exists; extract per-unit reward function; calendar rule change) | DT-404, 504 | Rule engine owner | The calendar change needs D-5 |
| Client: `ServerCityRepository`, command queue, conflict UI, sign-in UI, sync UI | DT-406, 506 | Frontend owner | Parallel stream |
| Root manifest/CI changes (add `server` check, Postgres service) | Sprint 4 | Repo owner | Not done here by instruction |
| NestJS and related packages (`@nestjs/common`, `core`, `platform-express`, `config`, `throttler`, `schedule`, `prisma`, `@prisma/client`, `class-validator`, `class-transformer`, `helmet`, `nestjs-pino`; optional `@nestjs/swagger`; test: `supertest`) | DT-401 | Whoever implements | Dependencies live in `apps/api/package.json`, not the root |

No Redis, queue broker, search engine, or separate worker service is proposed.

### Triggers for more infrastructure (measure first)

- A second API instance is needed -> add a shared rate-limit store (Postgres table first) and set `SYNC_SCHEDULER_ENABLED=false` on all but one instance.
- Sync backlog exceeds one scheduling interval at the active user count -> raise worker concurrency within GitHub's limits; consider webhooks (GitHub App) before adding a queue.
- Command p95 above 300 ms at expected load with row-lock contention shown in `pg_stat_activity` -> investigate the query, then consider a read replica for `GET` routes. Not before.

## 5. Owner decisions

| ID | Decision | Default in this blueprint | Why a decision is needed |
|---|---|---|---|
| D-1 | Where server code lives and how it shares `src/game-rules` | `server/` with a path alias to `../src` | Affects repo layout and CI |
| D-2 | OpenAPI source | Generated from DTOs with `@nestjs/swagger` | One extra dependency |
| D-3 | What `issue_resolved` means. GitHub's contribution data lists issues the user **opened**. Closed-as-completed state is available on those issues | Reward an issue the user opened once it is observed closed with `stateReason = COMPLETED` in a public non-fork repo | The economy doc says "verified issues resolved" without defining verification |
| D-4 | Releases are not in `contributionsCollection`. Public events cover only 30 days / 300 events with hours of latency | Best-effort `ReleaseEvent` polling, documented as such | Product promise |
| D-5 | Calendar counts mint only the active-day bonus; item days still earn it | Yes | Changes `GAME_ECONOMY.md` item 6 and the client rule |
| D-6 | Lookback: 30 days first sync, 14 days rolling | 30 / 14 | Farming versus welcome |
| D-7 | XP stored as a balance row and as `City.xp` cache | Both, updated in one transaction | Duplicate source of truth |
| D-8 | Revision for `DELETE` in body or `If-Match` header | Body | Style; works with the current fetch |
| D-9 | OAuth App (empty scope, optional `read:user`) or zero-permission GitHub App | OAuth App | Only `read:user` is documented to include private contribution counts; GitHub generally prefers GitHub Apps. Revisit after V-1 |
| D-10 | Extra anti-abuse for self-owned throwaway repos | None for alpha, caps only | Gameplay and fairness |
| D-11 | Log and backup retention periods | 30 days logs; backup period set by ops | Privacy text depends on it |

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| GitHub contribution data differs from the draft query (V-2) | Rework of normalization | Behind a flag; fixtures captured first; gateway port isolates it |
| Releases and merged-after-window PRs are incomplete (V-3, V-5) | Some rewards missed | Documented limitation, overlap window; non-punitive policy means late counting is safe |
| Client rule engine is adapted for the server (gaps in 04) | Behavior drift | Parity test L8 |
| Single-instance rate limiting | Limits not shared | Stay on one instance; stated trigger |
| OAuth App limits (lower rate limits than GitHub Apps; GitHub recommends GitHub Apps) | Throughput | Alpha scale is small; revisit D-9 |
| PGlite-only evidence for constraints | Real PostgreSQL could differ | L2 reruns on real PostgreSQL in CI before DT-402 closes |
