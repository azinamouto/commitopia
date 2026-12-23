# 07. Database Migration and Testing Strategy

Status: PROPOSED. Parts already exercised: pure-logic tests (12 pass) and constraint checks (26 pass, PGlite). Everything involving a real PostgreSQL server, NestJS, or GitHub is not yet exercised.

## 1. Migrations

### Tooling

Prisma Migrate. `prisma migrate dev` locally, `prisma migrate deploy` in CI and releases. Migrations are committed under `server/prisma/migrations/`. Never `db push` against a shared database.

### Baseline

The existing `prisma/schema.prisma` was never migrated (it is labeled "not executed"). There is no production data to preserve. The first migration is generated from the proposed schema, then `sql/0001_invariants.sql` is appended to that same migration file by hand (`prisma migrate dev --create-only`, edit, apply). Every later invariant change is a new migration with SQL.

### Rules

1. **Forward only.** No down migrations; recovery is restore plus roll forward. Each migration has a short header comment: purpose, locks taken, estimated time.
2. **Expand then contract.** Add nullable column or table -> deploy code that writes both -> backfill -> deploy code that reads the new -> drop old in a later release. No rename in one step.
3. **No destructive change and its dependent code in one release.** Dropping a column, table, or enum value needs the previous release to be live and a backup taken first.
4. **Locks.** Adding a column with a constant default, creating a table, and `CREATE INDEX CONCURRENTLY` are fine. Adding `NOT NULL` or a `CHECK` on a populated table uses `NOT VALID` then `VALIDATE CONSTRAINT`. `CONCURRENTLY` cannot run inside Prisma's migration transaction; those go in their own migration file with a comment.
5. **Enums.** Adding a value is additive. Removing or renaming requires a new enum type and a column swap (rare; avoid).
6. **Data migrations** (for example a new `rulesVersion`) are explicit scripts, idempotent, run after `migrate deploy`, and logged. They never run on app start.
7. **Rules version upgrades.** A new `GAME_RULES_VERSION` adds catalog rows keyed `(id, newVersion)`. Existing cities keep their version until a tested migration script moves them (re-evaluating placements and refunding or keeping existing buildings per a documented policy). Never silently change a city's costs. This follows the sprint thread rule "never erase a player's city".
8. **Drift check.** CI runs `prisma migrate diff --from-migrations --to-schema-datamodel --exit-code` and fails when `schema.prisma` and the migration history disagree.

### Environments and release steps

```
release:  1. take a backup (managed snapshot)
          2. run migrate deploy as commitopia_migrate
          3. run idempotent seeds (catalog, achievements)
          4. start the new app version (readiness checks migrations and catalog)
rollback: roll the app back if the migration was additive (old code ignores new columns);
          otherwise restore the snapshot. Hence rule 3.
```

### Key rotation procedure (tokens)

1. Generate a new 32-byte key; prepend as version N+1 in `TOKEN_ENCRYPTION_KEYS`. Deploy.
2. Run the re-encrypt script (reads with any version, writes with newest, batch of 100, idempotent).
3. Verify no row has an old `encryptionKeyVersion`. Remove the old key in a later deploy.

## 2. Test layers

| Layer | Scope | Tooling | Needs | Status |
|---|---|---|---|---|
| L1 Unit, pure | Rules, claims planning, ledger arithmetic, validators, key builders | `tsx --test` (the repo's runner) | nothing | **12 tests exist and pass** in the prototype |
| L2 DB constraint | Every CHECK, trigger, unique index, partial index | Real PostgreSQL | DB | **26 checks pass on PGlite**; rerun on PostgreSQL in CI |
| L3 Integration (service + DB) | Command transaction, ledger, idempotency, claims application, sync job queue | Nest testing module, Prisma, PostgreSQL service container | DB | Proposed |
| L4 Concurrency | Races (below) | Same as L3, `Promise.all`, separate connections | Real PostgreSQL (PGlite is single connection and cannot test locks) | Proposed |
| L5 Contract / API (HTTP) | Status codes, error bodies, headers, DTO validation, authz | `supertest` against the Nest app | DB | Proposed |
| L6 GitHub provider | Normalization, pagination, backoff, rate limits, token refresh | Fake `GitHubGateway` with recorded JSON fixtures | nothing | Proposed |
| L7 Live GitHub smoke | V-1 to V-5 | Controlled test account, run manually, never in CI | GitHub test account and OAuth App | Proposed |
| L8 Client parity | Same command sequence through in-memory rules and through the API | Test script | DB | Proposed |
| L9 Migration | Fresh deploy, upgrade from previous migration with seeded data, drift check | `prisma migrate` in CI | DB | Proposed |
| L10 E2E | Sign-in (test identity), build, reload, sync with fake gateway | Playwright (already planned in DT-005) | full stack | Proposed |

### Required concurrency tests (L4)

Each uses N parallel requests on separate connections and asserts end state, not timing.

1. 50 parallel `place` on 50 different tiles with funds for 3: exactly 3 succeed, 47 `INSUFFICIENT_RESOURCES`, balance >= 0, drift view empty.
2. 20 parallel `place` on the same tile, each with a fresh key and the same `expectedRevision`: exactly 1 success, 19 `REVISION_CONFLICT`.
3. 20 parallel identical requests (same key): exactly one ledger entry; all responses identical.
4. Same key, different body: second `422`.
5. `place` and a sync grant in parallel: both commit; balances equal the ledger sum.
6. Two syncs for one user: one job row; one grant per claim.
7. Two workers claim jobs: no job runs twice (`SKIP LOCKED`); expired lease is picked up once.
8. Kill the transaction after the ledger insert but before commit (simulated by throwing): no partial state.
9. Deadlock probe: mixed command types in parallel for 10 seconds; no `40P01` surfaces to the client.

### Required domain and security tests

- Ledger: every command kind leaves balances equal to the ledger sum; a randomized sequence (seeded) of 1,000 commands per city keeps all invariants I1 to I12.
- Claims: replay, upward and downward revision, cross-repo cap sharing, order independence (L1, exists), unlink then relink (same GitHub id): no second reward; delete then re-signup: tombstone blocks.
- Authz: for every route, an unauthenticated call is `401`, another user's id is `404`, a missing CSRF header is `403`. Generated from `ROUTES` so a new route without a test fails the build.
- Public town: serialized key set equals the whitelist; private and missing slugs return identical bodies.
- Redaction and secrets: SEC-07, SEC-16.
- Boot validation: each invalid env combination refuses to start.

### GitHub fixtures (L6)

Recorded responses with identifiers replaced by synthetic ones. Cases: empty account, only private activity (restricted count only), mixed public and private, 100+ repos, pagination on every connection, PR opened earlier and merged in window, review of the same PR twice, deleted PR between syncs, count revised up and down, `304` on events, `403` with `retry-after`, `403` secondary limit without header, `401` revoked token, refresh success, refresh `bad_refresh_token`, malformed node ids.

## 3. Test data and isolation

- One PostgreSQL database per test file using a template database and `CREATE DATABASE ... TEMPLATE`, or a schema per worker. Tests never share rows.
- Time: services take a `Clock` provider; tests inject a fixed clock. No `Date.now()` calls inside services.
- Randomness: ids and tokens through an injectable generator in tests.
- Builders (`aCity()`, `aUser()`, `aSync()`) create rows through the same services, not raw inserts, except for constraint tests.

## 4. CI additions (proposed; the existing workflow is not edited here)

```
services: postgres:16 (GitHub Actions service container; test infrastructure, not product infrastructure)
steps:    install -> typecheck -> unit (L1) -> migrate fresh -> L2/L3/L4/L5/L6/L8 -> drift check -> secrets scan -> build
```

- `npm run check` stays the single gate; the server adds `npm run check:server` and the root gate calls both once the server exists (a root manifest change, out of scope here).
- L7 is manual and documented as a release checklist item, not a CI job (needs real credentials).

## 5. Exit criteria for Sprint 4 and Sprint 5 test readiness

- All L1 to L6, L8, L9 pass in CI on a clean checkout.
- The drift view is empty at the end of every integration test and checked in the nightly job.
- L7 run recorded with date, test account, and results for V-1 to V-5.
- A restore drill: restore last backup into a scratch database, run the drift view and a smoke command suite (DT-407).
