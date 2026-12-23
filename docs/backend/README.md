# Commitopia Backend Blueprint (Sprint 4 and 5)

**Status: PROPOSED.** Nothing in this folder is implemented. No NestJS app, migration, endpoint or GitHub integration exists in the repository today.

Prepared 2026-12-24 as parallel work. It changes no file outside `docs/backend/` and `prototypes/backend-contracts/`. The active app, `package.json`, `prisma/schema.prisma` and the shared `/docs` are untouched.

## Implemented versus proposed

| Area | Today (verified in the repo) | This blueprint |
|---|---|---|
| Game rules | Pure TS in `src/game-rules/` (placement, upgrade, demolish, expand, `ingestContributions`) | Reused unchanged by the API (with the small gaps in 04) |
| Persistence | `localStorage` via `LocalCityRepository` | PostgreSQL via Prisma |
| Contributions | `DemoContributionProvider`, labeled demo | Real GitHub provider, server side |
| Auth | None | GitHub sign-in, server sessions |
| API | None. `docs/API_CONTRACT.md` lists routes only | Full v1 contract in 03 |
| Schema | `prisma/schema.prisma` blueprint, never migrated | Revised proposal in `prototypes/backend-contracts/prisma/` |
| Tests for backend | None | Strategy in 07 |

Executable evidence that exists (run on 2026-12-24, in a scratch directory, not in the repo):

- `prototypes/backend-contracts/src/contracts.test.ts`: 12 tests pass (`tsx --test`). The reward arithmetic is tested against the real `CONTRIBUTION_REWARD_RULES`.
- The proposed Prisma schema passes `prisma validate` (Prisma 6).
- `sql/verify-invariants.mjs`: 26 constraint and trigger checks pass on an in-process PostgreSQL (PGlite) after applying the Prisma-generated DDL plus `0001_invariants.sql`.
- The prototype files type-check under the repo's `tsconfig.json` settings (strict, bundler resolution).

Not verified: anything needing a real PostgreSQL server (row locks, concurrent transactions), a real GitHub App, or a NestJS runtime.

## Reading order

| # | Document | Answers |
|---|---|---|
| 01 | [Architecture](01-architecture.md) | Modules, boundaries, config, operations |
| 02 | [Data model](02-data-model.md) | Tables, invariants, gaps in the current blueprint |
| 03 | [API contracts](03-api-contracts.md) | Every endpoint, request, response, error |
| 04 | [City commands and ledger](04-city-commands-and-ledger.md) | Server-authoritative flow, atomicity, concurrency |
| 05 | [GitHub integration](05-github-integration.md) | Auth, aggregate versus event data, sync, dedupe |
| 06 | [Security and privacy](06-security-and-privacy.md) | Authz, data inventory, threats |
| 07 | [Migration and testing](07-migration-and-testing.md) | Migrations, test layers, CI |
| 08 | [Acceptance and dependencies](08-acceptance-and-dependencies.md) | Per-ticket acceptance, order, external needs, open decisions |

Code: `prototypes/backend-contracts/` (see its README).

## Findings in the existing repo that the blueprint depends on

1. `docs/GAME_ECONOMY.md` says a commit pays 18 Materials. `src/game-rules/definitions.ts` pays 20 with a soft cap of 6 and hard cap of 12. The code is treated as truth here. The doc needs a fix by its owner.
2. `docs/GITHUB_INTEGRATION.md` allows an optional `repo:status` scope. Per GitHub's scope reference it grants read and write on commit statuses, which Commitopia never needs. Proposed: remove it.
3. `ingestContributions` skips a calendar event when its day was already claimed by any GitHub event. 05 replaces this with a namespace rule (calendar can only mint the active-day bonus). The client rule engine needs one matching change before the server reuses it.
4. The existing `prisma/schema.prisma` has no city revision, no command idempotency, no sessions, no sync job state, a one-row-per-resource ledger that cannot group a multi-resource command, a non-composite catalog key, and `isPublic` defaulting to true. Details in 02.
5. Root `tsconfig.json` has no `include`, so `npm run lint` type-checks every `.ts` file under the repo, including `prototypes/`. The prototype files are written to pass. If the owner prefers, adding `"exclude": ["dist", "prototypes"]` is a one-line change that I did not make.
6. `node_modules` is empty in this checkout, so `npm run lint` could not run here. The repo's own gate (`npm run check`) was not run.

## Decisions that need the owner

Listed with defaults in 08. The ones that change gameplay or product scope:

- D-3: `issue_resolved` cannot be derived from GitHub's contribution data as the economy doc defines it.
- D-4: releases are not in GitHub's contribution data; they come from a 30-day public events window and are best effort.
- D-5: calendar counts mint only the active-day bonus.
- D-6: lookback windows (30 days first sync, 14 days rolling).
