# 01. NestJS Modular Monolith Architecture

Status: PROPOSED.

## Principles

1. One deployable: a NestJS process plus PostgreSQL. No Redis, no broker, no separate worker service. Postgres holds the job queue (`FOR UPDATE SKIP LOCKED`) and the rate-limit-friendly state. Add infrastructure only when a measured need appears (08, section "Triggers for more infrastructure").
2. The rule engine is not rewritten. `src/game-rules/` and `src/contracts/` are imported by the API as-is, so the client and server share one definition of every rule (AGENTS.md architecture rule 3).
3. Dependencies point inward: `api` -> `application` -> `domain` (pure rules) and `infrastructure` implements ports. Nothing in `domain` imports Nest, Prisma or `fetch`.
4. The client never sends state, only intent (a command plus the revision it saw).

## Repository layout (proposed)

```
server/                       new; own package.json and tsconfig (not the root one)
  src/
    main.ts  app.module.ts
    config/            env schema, validated at boot
    common/            error filter, request id, logging, idempotency, throttling
    database/          PrismaService, transaction helper, row-lock helper
    auth/              sessions, CSRF, guards, GitHub OAuth flow
    github/            GitHubGateway (port) + HttpGitHubGateway, token vault
    catalog/           versioned building definitions served from game-rules
    city/              snapshot read, command handlers (place, move, ...)
    ledger/            the ONLY writer of ResourceBalance and ledger rows
    contributions/     claims, planning, ingestion, sync jobs, scheduler
    towns/             public read-only projection
    achievements/
    account/           unlink, delete
    health/
  prisma/              schema.prisma + migrations (copied from the blueprint at DT-402)
  test/                integration and e2e
src/                          existing client; unchanged except a future ServerProvider/Repository
```

`server/` imports shared code with a TypeScript path alias to `../src/contracts` and `../src/game-rules` (type-only for contracts). This avoids a monorepo tool. If the build later needs isolation, move the two folders into a `packages/` workspace; that is a mechanical change. This is decision D-1 in 08.

## Modules and ownership

| Module | Owns | May call | Must not |
|---|---|---|---|
| `config` | Env schema, defaults | none | read `process.env` elsewhere |
| `database` | Prisma client, `withCityLock(cityId, fn)` | none | contain business rules |
| `auth` | `User`, `Session`, `AuthFlow`, CSRF, `SessionGuard` | `github`, `database` | read city data |
| `github` | HTTP to GitHub, token envelope encryption, refresh | none | write game tables |
| `catalog` | Building definitions per `rulesVersion` | `game-rules` | mutate anything |
| `city` | `City`, `CityTile`, `PlacedBuilding`, `BuildingCell`, `CommandRecord` | `ledger`, `catalog`, `game-rules` | write balances directly |
| `ledger` | `ResourceBalance`, `LedgerEntry`, `LedgerLine` | `database` | decide game rules |
| `contributions` | `ContributionSync`, `ContributionEvent`, `DailyContributionUsage` | `github`, `ledger`, `game-rules` | write balances directly |
| `towns` | Public projection | `city` (read) | return anything not in `PublicTownDto` |
| `account` | Unlink, delete | all (orchestrates) | skip confirmation |

Two rules are enforced by tests, not convention:

- Only `LedgerService` imports Prisma delegates for `ResourceBalance`, `LedgerEntry`, `LedgerLine` (an architecture test greps the import graph).
- Every controller method that reads or writes city data takes the city from the session (`req.user.cityId`), never from the URL or body.

## Request pipeline

```
Request
  -> requestId + pino logger (redaction list: authorization, cookie, set-cookie, token fields)
  -> helmet headers
  -> throttler (per IP, then per user)
  -> SessionGuard (cookie -> hashed lookup -> expiry/revocation check)
  -> CsrfGuard (non-GET: Origin check + X-CSRF-Token)
  -> ValidationPipe (whitelist, forbidNonWhitelisted, transform)
  -> IdempotencyInterceptor (commands only)
  -> controller -> application service -> transaction
  -> ExceptionFilter (maps DomainError / RuleFailure to ApiErrorBody)
```

Error mapping is the table in `prototypes/backend-contracts/src/errors.ts` (`ERROR_HTTP_STATUS`). Unexpected errors become `INTERNAL_ERROR` with a `requestId`; stack traces and SQL never leave the process.

## Configuration

Validated at boot; the process refuses to start on any violation.

| Variable | Purpose | Rule |
|---|---|---|
| `NODE_ENV` | `development`, `test`, `production` | required |
| `DATABASE_URL` | App role connection (no DDL rights) | required |
| `MIGRATION_DATABASE_URL` | Migration role | used only by the migrate step |
| `PUBLIC_ORIGIN` | e.g. `https://devtown.example` | required in production; drives cookies, CSRF Origin check, OAuth redirect |
| `GITHUB_OAUTH_CLIENT_ID`, `GITHUB_OAUTH_CLIENT_SECRET` | OAuth App credentials (05, decision D-9) | secret; never logged |
| `TOKEN_ENCRYPTION_KEYS` | `1:<base64 32 bytes>[,2:...]`, newest first | production requires at least one |
| `CLAIM_TOMBSTONE_SECRET` | HMAC key for deleted-account tombstones | secret |
| `AUTH_TEST_IDENTITY_ENABLED` | Test-only login route | boot fails if `true` while `NODE_ENV=production` |
| `SYNC_SCHEDULER_ENABLED` | Run the in-process scheduler | default true; false on secondary instances |
| `SYNC_MIN_INTERVAL_SECONDS` | Manual sync cooldown | default 300 |
| `SYNC_FIRST_LOOKBACK_DAYS`, `SYNC_ROLLING_LOOKBACK_DAYS` | Windows | defaults 30 and 14 |

`.env.example` for the server lists names only. Real values come from the host's secret store.

## Contract and OpenAPI strategy

- `prototypes/backend-contracts/src/api.ts` is the contract source until DT-401, then it moves to `src/contracts/api.ts` so the client imports the same types.
- Nest DTO classes (class-validator) implement the validation specified in `validators.ts`. A test feeds the same fixtures to both and requires equal accept/reject results.
- OpenAPI is generated from the DTOs (`@nestjs/swagger` plugin) and snapshot-tested. If the owner wants no extra dependency, the snapshot can be a hand-maintained `openapi.json` checked against `ROUTES`. Decision D-2.

## Versioning

- URL prefix `/api/v1`. A breaking change adds `/api/v2` alongside; `v1` stays until the client migrates.
- Additive changes (new optional field, new enum value in a response) are not breaking. Clients must ignore unknown response fields. The server rejects unknown request fields (`VALIDATION_FAILED`) to catch typos and smuggled state.
- `GET /api/v1/catalog` carries `rulesVersion`. A city stores its `rulesVersion`; the server refuses commands on a city whose version has no loaded catalog and runs an explicit migration instead (07).

## Background work

- `SyncScheduler` runs inside the API process: every minute it enqueues sync jobs for linked accounts whose last success is older than the schedule interval (default 6 hours), then claims due jobs with `FOR UPDATE SKIP LOCKED` and a lease (`leaseExpiresAt`). A crashed worker's lease expires and the job is retried (05).
- A daily housekeeping task deletes expired sessions, auth flows and `CommandRecord` rows older than 7 days.
- No work is promised to run outside the process. If the host stops the process, jobs wait in Postgres.

## Observability

- Structured JSON logs with `requestId`, `userId` (internal id), route, status, duration. No tokens, cookies, GitHub logins in error text, or request bodies.
- Metrics (if needed later): per-route latency, command conflict rate, sync outcomes, GitHub `rateLimit.remaining`. Start with logs; add a metrics endpoint only when something needs graphing.
- Health: `GET /health/live` (process up) and `GET /health/ready` (database reachable, catalog loaded, migrations current).

## Deployment shape

One container image for the API, a managed PostgreSQL, and the built client served from the same origin (static files from the API process or a reverse proxy). Same origin removes CORS and simplifies cookies and CSRF. A CDN is optional. Backups and the restore drill are DT-407.

## What the client needs later (not done here)

The frontend stabilization workflow owns `src/`. When ready, the client adds a `ServerCityRepository` and a `ServerContributionGateway`. The existing synchronous `ContributionProvider.fetchBatch(batchIndex)` interface does not fit a server sync that is asynchronous, so the server path uses a separate small interface (`startSync`, `getLatestSync`) rather than bending the demo one. The demo provider stays isolated and keeps `source: 'demo'`.
