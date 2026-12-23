# 02. PostgreSQL Data Model

Status: PROPOSED. Schema: `prototypes/backend-contracts/prisma/schema.proposed.prisma`. Constraints Prisma cannot express: `prototypes/backend-contracts/sql/0001_invariants.sql`. The active `prisma/schema.prisma` is unchanged.

Validated: `prisma validate` passes. 26 constraint and trigger checks pass on PGlite (see README). Not validated on a real PostgreSQL server.

## Entity map

```
User 1-1 GitHubAccount          User 1-* Session        AuthFlow (standalone, short-lived)
User 1-1 City (alpha)           City 1-* CityTile | PlacedBuilding | ResourceBalance(4) | LedgerEntry | CommandRecord
PlacedBuilding 1-* BuildingCell (unique per city tile)   PlacedBuilding *-1 BuildingDefinition(id, rulesVersion)
LedgerEntry 1-* LedgerLine      LedgerEntry *-0..1 ContributionEvent
User 1-* ContributionSync | ContributionEvent | DailyContributionUsage
ClaimTombstone (standalone)     Achievement 1-* UserAchievement
```

## What each table is for

| Table | Purpose | Written by |
|---|---|---|
| `User` | Identity. `deletedAt` marks account deletion in progress | `auth`, `account` |
| `Session` | Server session; only the SHA-256 of the cookie token is stored | `auth` |
| `AuthFlow` | One OAuth attempt: hashed `state`, PKCE verifier, return path. Single use, 10 minute life | `auth` |
| `GitHubAccount` | Stable GitHub numeric id, login, envelope-encrypted access and refresh tokens, expiries, link status | `auth`, `github` |
| `City` | Per-city `revision` (optimistic concurrency and lock target), level, XP, grid, visibility, `rulesVersion`, terrain `seed` | `city` |
| `CityTile` | Terrain per tile. Immutable after generation except decor | `city` |
| `BuildingDefinition` | Catalog rows keyed by `(id, rulesVersion)` | seed script |
| `PlacedBuilding` | A building with status, level, timing | `city` |
| `BuildingCell` | One row per occupied tile, primary key `(cityId, x, y)`: database-level overlap prevention | `city` |
| `ResourceBalance` | Four rows per city; `CHECK (amount BETWEEN 0 AND 2e9)` | `ledger` only |
| `LedgerEntry` + `LedgerLine` | Append-only history. One entry per business operation, one line per resource changed | `ledger` only |
| `CommandRecord` | Stored response per `(cityId, idempotencyKey)` for safe client retries | `city` |
| `ContributionSync` | A sync job, its window, lease, counters, failure and rate-limit state | `contributions` |
| `ContributionEvent` | One claim: key, granularity, type, day, observed and consumed quantities | `contributions` |
| `DailyContributionUsage` | Rewarded units per user, UTC day and type; enforces daily caps across syncs | `contributions` |
| `ClaimTombstone` | HMAC of consumed claims from deleted accounts | `account` |

## Invariants and where each is enforced

| # | Invariant | Application check | Database backstop |
|---|---|---|---|
| I1 | A balance is never negative | `planLedger` returns `INSUFFICIENT_RESOURCES` | `CHECK (amount >= 0)`; guarded `UPDATE ... WHERE amount + :delta >= 0` |
| I2 | A balance never overflows `integer` | `planLedger` returns `BALANCE_OVERFLOW` | `CHECK (amount <= 2000000000)` |
| I3 | Balance equals the sum of its ledger lines | Same transaction writes both | View `commitopia_ledger_drift` must be empty (test + nightly check) |
| I4 | The ledger is append-only | No update path in code | Trigger blocks `UPDATE`; `DELETE` only inside account deletion |
| I5 | A command applies at most once | `CommandRecord` lookup | `PRIMARY KEY (cityId, idempotencyKey)`; `UNIQUE (cityId, LedgerEntry.idempotencyKey)` |
| I6 | Two buildings never overlap | Placement rule | `BuildingCell PRIMARY KEY (cityId, x, y)` |
| I7 | A contribution claim pays once per GitHub account | `consumedQuantity` high-water mark | `UNIQUE (githubUserId, claimKey)` |
| I8 | Calendar data mints only the active-day bonus | Provider cannot emit other types | `CHECK (source <> 'GITHUB_CALENDAR' OR type = 'ACTIVE_DAY_BONUS')` |
| I9 | Daily caps hold across syncs and claims | `DailyContributionUsage` read under city lock | Primary key `(userId, dayKey, type)`; `CHECK (units >= 0)` |
| I10 | One active sync per user | `SYNC_ALREADY_ACTIVE` | Partial unique index on `status IN ('QUEUED','RUNNING')` |
| I11 | A client cannot write balances, XP, ledger or event keys | No such request fields; `forbidNonWhitelisted` | Runtime DB role cannot alter schema; ledger trigger |
| I12 | A city's revision only moves forward | Increment inside the lock | `CHECK (revision >= 0)`; tests assert monotonicity |

## Gap analysis against the existing blueprint

| Existing `prisma/schema.prisma` | Problem | Proposal |
|---|---|---|
| No `City.revision` | No optimistic concurrency token or lock-ordered counter | Add `revision`; lock the row `FOR UPDATE` in every command |
| `ResourceTransaction`: one row per resource, `idempotencyKey` globally unique | A build costing 2 resources needs 2 rows with 2 invented keys; no atomic grouping | `LedgerEntry` (one key) + `LedgerLine` (per resource) |
| No command idempotency | A retried `POST` after a timeout double-charges | `CommandRecord` |
| `BuildingDefinition.id` is the sole key | A new `rulesVersion` overwrites old definitions that existing buildings reference | Composite key `(id, rulesVersion)`; `PlacedBuilding` stores `definitionVersion` |
| `BuildingCategory` lacks `SPECIAL` | `town_hall` is `'special'` in `src/contracts` | Add `SPECIAL` |
| `PlacedBuilding.status` is a free string; `rotation` unchecked | Typos pass silently | Enum plus `CHECK` |
| No occupancy table | Overlap protection depends only on code | `BuildingCell` |
| `ContributionEvent`: `UNIQUE (userId, externalKey)` | A user who unlinks and relinks under another Commitopia account could re-earn | `UNIQUE (githubUserId, claimKey)` |
| `ContributionEvent` has no notion of aggregate versus item, no revision handling | A recount (commit count 3 then 5) is either lost or double-paid | `granularity`, `observedQuantity`, `consumedQuantity` high-water mark |
| No daily usage state | Caps would be recomputed by scanning events | `DailyContributionUsage` |
| `ContributionSync.status` free string; no lease, window, or rate-limit fields | Cannot coalesce, retry or explain a failure | Enum, `windowFrom/To`, lease, `failureCode`, `rateLimit*` |
| `GitHubAccount.encryptedToken` single field, `tokenScopes` | Expiring tokens need a refresh token, expiries, key version | Split into access and refresh fields with expiries and key version; keep scopes as `grantedScopes` (read from GitHub's response) |
| `githubUserId` is `String` | GitHub ids are numeric; logins change | `BigInt` |
| No session or auth-flow tables | Needed for cookies, state, PKCE | `Session`, `AuthFlow` |
| `City.isPublic` default `true` | A new player's city becomes public without a choice | Default `false`; public is opt-in |
| `City.xp` and `level` stored on city; `ResourceType.XP` also a balance | Two sources of truth for XP | Proposal: XP lives only in the `XP` balance and `City.xp` is a denormalized cache updated in the same transaction. Decision D-7 (alternative: drop the XP balance row) |
| `User.email` | Not needed; would require `user:email` | Removed. No email is collected |
| No team tables | DT-402 mentions team ownership | Deferred to Sprint 6. `City` has `UNIQUE (ownerId)` to be dropped then. Additive migration; no data rewrite |

## Types and conventions

- Primary keys: `cuid()` strings (existing convention). Surrogate keys only where rows are referenced; join-like tables use composite keys.
- Timestamps `timestamptz` (Prisma `DateTime` on PostgreSQL). Day keys are UTC `YYYY-MM-DD` text with a `CHECK`, because they are bucketing labels, not instants.
- Money-like values are `integer`, never float. Rewards are rounded per unit with `Math.round`, as the client does today.
- Enums in Prisma map to PostgreSQL enums. Adding a value is a safe additive migration; removing one is not (07).
- GitHub numeric ids are `BigInt` (`bigint`). The API serializes them as strings if ever exposed. They are not exposed in v1.

## Indexes (and why)

| Index | Query it serves |
|---|---|
| `LedgerEntry (cityId, createdAt, id)` | Ledger pagination by keyset |
| `PlacedBuilding (cityId, status, buildEndsAt)` | "Finish constructions due now" inside a command |
| `ContributionEvent (userId, dayKey, type)` | Explain screen and per-day queries |
| `ContributionSync (status, nextRunAt)` | Scheduler claim query |
| `ContributionSync (userId, createdAt)` | Latest sync per user |
| `Session (expiresAt)`, `AuthFlow (expiresAt)`, `CommandRecord (createdAt)` | Housekeeping deletes |

Add no index without a query that needs it. Review `EXPLAIN` on the three hot paths (command, snapshot, sync apply) at DT-407.

## Seed data

- `BuildingDefinition` rows generated from `BUILDING_DEFINITIONS` for the current `GAME_RULES_VERSION`, by a script that fails if `src/game-rules` and the database disagree after seeding (a test compares them).
- `Achievement` rows from `ACHIEVEMENTS`.
- Seeds are idempotent upserts and run on every deploy after `migrate deploy`.

## City creation

On first sign-in, one transaction creates: `User`, `GitHubAccount`, `City` (generated from `worldFactory` with the stored `seed`), 4 `ResourceBalance` rows, tiles, the starter buildings with their `BuildingCell` rows, and one `STARTER_GRANT` ledger entry (`idempotencyKey = starter:<cityId>`) matching `INITIAL_RESOURCES`. The starter grant is the only ledger entry not caused by a command or a claim, and it is created by the server only.

## Account deletion semantics

Detailed in 06. Summary: unlink keeps the city and claims; delete removes the user, city, ledger (via the guarded path), events, sessions and tokens, and writes `ClaimTombstone` hashes first so the same GitHub activity cannot be re-earned from a new account.
