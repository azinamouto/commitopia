# 03. Versioned API Contracts (v1)

Status: PROPOSED. Types: `prototypes/backend-contracts/src/api.ts` and `errors.ts`. Route table: `ROUTES` in `api.ts`. Request validation: `validators.ts` (12 tests pass).

This extends `docs/API_CONTRACT.md`. The ten routes there are kept at the same paths. The additions are marked **new**.

## Conventions

- Base path `/api/v1`. JSON only (`application/json; charset=utf-8`). Timestamps ISO 8601 UTC. Numbers are integers.
- Auth: cookie `__Host-commitopia_session` (HttpOnly, Secure, SameSite=Lax, Path=/). No bearer tokens in v1.
- CSRF: every non-GET request needs header `X-CSRF-Token` (value from `GET /auth/session`) and an `Origin` equal to `PUBLIC_ORIGIN`. Else `403 CSRF_REJECTED`.
- Commands (marked **cmd**) also need header `Idempotency-Key: <uuid v4>` and body field `expectedRevision`.
- Errors: `{ "error": { "code", "message", "requestId", "details?", "currentRevision?", "retryAfterSeconds?" } }`. Codes and statuses are in `errors.ts`. Clients branch on `code`.
- Unknown request fields are rejected (`400 VALIDATION_FAILED`). Unknown response fields must be ignored by clients.
- Another user's resource id returns `404 NOT_FOUND`, never `403`, so ids cannot be probed.
- Rate limits return `429` with `Retry-After` and `retryAfterSeconds`.
- Pagination: `?limit=` (1 to 100, default 50) and opaque `?cursor=`. Response `{ items, nextCursor }`.

## Command semantics (all **cmd** routes)

1. Missing `Idempotency-Key` -> `400 IDEMPOTENCY_KEY_REQUIRED`. Not a UUID -> `400 VALIDATION_FAILED`.
2. Same key, same request hash -> the stored response is returned with the original status and header `Idempotent-Replay: true`. Nothing is re-executed.
3. Same key, different request -> `422 IDEMPOTENCY_KEY_REUSED`.
4. Same key currently executing in another request -> `409 COMMAND_IN_PROGRESS` (client retries after a short delay).
5. `expectedRevision` != city revision -> `409 REVISION_CONFLICT` with `currentRevision`. No state changed. The client refetches `GET /city` and re-decides.
6. A rule rejection (for example `OCCUPIED`) is returned as an error and **does not** advance the revision or write a ledger entry. The rejection is stored under the idempotency key so a retry returns the same answer. Validation errors, `REVISION_CONFLICT`, `COMMAND_IN_PROGRESS` and auth errors are not stored.
7. Success returns `CommandResultDto`: new `revision`, `balances`, changed buildings, and the ledger entry. The client adopts it and may send the next command. A client issues commands for one city one at a time.

## Endpoints

### Health

| | |
|---|---|
| `GET /health/live` | 200 `{ "status": "ok" }` while the process runs |
| `GET /health/ready` | 200 when the database answers, migrations are current, and the catalog for `GAME_RULES_VERSION` is loaded; else 503 |

Unversioned on purpose (infrastructure probes).

### Catalog (new)

`GET /api/v1/catalog` -> `CatalogDto`. Public. `ETag` and `Cache-Control: public, max-age=300`. Lets the client display costs without bundling its own copy once it switches to server mode. The client keeps its bundled definitions for demo mode.

### Session and sign-in (new)

| Endpoint | Behavior |
|---|---|
| `GET /auth/session` | 200 `SessionDto`. Unauthenticated is `200 { authenticated: false }` (avoids a console error on every page load). Includes `csrfToken`, `github.status`, `permissionSummary` |
| `GET /auth/github/start?returnTo=/path&includePrivateCounts=true` | Creates `AuthFlow` (state, PKCE S256). `302` to GitHub's authorize URL with scope `offline_access` (empty otherwise), plus `read:user` only when `includePrivateCounts=true`. `returnTo` must be a relative path starting with `/` and not `//`; otherwise `/` |
| `GET /auth/github/callback?code&state` | Validates and consumes `AuthFlow`; exchanges the code (with `code_verifier`); fetches `viewer { databaseId login avatarUrl name }`; upserts `User` and `GitHubAccount`; creates the city if new; rotates the session; sets cookie; `302` to `returnTo`. Failure: `302` to `/?auth_error=<code>` with codes `GITHUB_STATE_MISMATCH`, `GITHUB_UNAVAILABLE`, or `access_denied` (user declined) |
| `POST /auth/logout` | Revokes the session, clears cookie. `204` |
| `DELETE /auth/github/link` | Revokes the GitHub token at GitHub (best effort), deletes both encrypted tokens, sets no new reward path. City and claims stay. `204`. After this `POST /contributions/sync` returns `409 GITHUB_NOT_LINKED` |
| `DELETE /account` | Body `{ "confirmation": "<displayName>" }`. Mismatch `400 CONFIRMATION_MISMATCH`. Runs the deletion procedure (06). `204` and the session is gone |

Test identity route (**new**, test builds only): `POST /api/v1/test/session` `{ "username": "..." }`. Exists only when `AUTH_TEST_IDENTITY_ENABLED=true`; the module is not imported otherwise, and boot fails if the flag is set with `NODE_ENV=production`. `SessionDto.testIdentity` is true for such sessions and the client must show a visible banner.

### City

`GET /api/v1/city` -> `CitySnapshotDto`. Before reading, the server finalizes any `constructing` building whose `buildEndsAt <= now` (within a short transaction that bumps `revision`), so the snapshot is current.

`PATCH /api/v1/city/settings` (**new**) body `{ "name"?: string, "isPublic"?: boolean }`. Name: 3 to 32 chars, letters, digits, space, `-`, `'`; trimmed; no URL-like or markup text. Not a command (no revision). `200` returns the updated city fields.

**cmd** `POST /api/v1/city/buildings` -> `201 CommandResultDto`

```
Request  { "expectedRevision": 14, "definitionId": "cottage", "x": 5, "y": 6, "rotation": 0 }
Errors   400 VALIDATION_FAILED | 404 NOT_FOUND | 409 REVISION_CONFLICT | 409 OCCUPIED
         422 INVALID_TILE | LOCKED_TERRITORY | INVALID_TERRAIN | INSUFFICIENT_RESOURCES | LOCKED_BUILDING | LEVEL_REQUIRED
```

**cmd** `PATCH /api/v1/city/buildings/:id/move` body `{ expectedRevision, x, y }` -> 200. Errors: `BUILDING_NOT_FOUND` (404), `STILL_CONSTRUCTING` (409), `OCCUPIED`, `INVALID_TILE`, `INVALID_TERRAIN`, `LOCKED_TERRITORY`. Move cost, if any, follows `src/game-rules` (`relocateBuilding`).

**cmd** `PATCH /api/v1/city/buildings/:id/rotate` body `{ expectedRevision, rotation: 0|1|2|3 }` -> 200. Errors: `NOT_ROTATABLE`, `BUILDING_NOT_FOUND`.

**cmd** `POST /api/v1/city/buildings/:id/upgrade` body `{ expectedRevision }` -> 200. Errors: `MAX_LEVEL`, `INSUFFICIENT_RESOURCES`, `STILL_CONSTRUCTING`, `BUILDING_NOT_FOUND`, `LEVEL_REQUIRED`.

**cmd** `DELETE /api/v1/city/buildings/:id` body `{ expectedRevision }` -> 200 with a refund `ledgerEntry` (kind `DEMOLISH_REFUND`). A `DELETE` with a body is unusual but supported by Nest and fetch. If the owner prefers, the revision can travel in `If-Match`; decision D-8. Errors: `NOT_DEMOLISHABLE`, `BUILDING_NOT_FOUND`.

**cmd** `POST /api/v1/city/expand` body `{ expectedRevision }` -> 200 with `unlockedGridSize`. Errors: `MAX_EXPANSION`, `LEVEL_REQUIRED`, `INSUFFICIENT_RESOURCES`.

**cmd** `POST /api/v1/city/import-layout` (**new**) body `ImportLayoutRequest` -> 200 `ImportLayoutResultDto`.
Replays up to 400 placements in order through the same rules and **charges real balances**. A placement that is invalid or unaffordable is skipped and reported in `outcomes`; it is never granted free. Balances, XP, ledger, event keys and timestamps in the body are rejected. This is the only supported path from a local or demo save to a server city (DT-406).

### Contributions

| Endpoint | Behavior |
|---|---|
| `POST /contributions/sync` | Queues a sync job (or returns the active one). `202 SyncDto`. Errors: `409 GITHUB_NOT_LINKED`, `409 GITHUB_REAUTH_REQUIRED`, `429 SYNC_TOO_SOON` (cooldown, with `retryAfterSeconds`). If a job is already `QUEUED/RUNNING` the same job is returned with `202` and header `Sync-Coalesced: true`. The body is empty: **the client cannot supply events, counts, dates or rewards** |
| `GET /contributions/sync/latest` | `200 SyncDto` or `204` if none. Clients poll every 2 to 5 seconds while `QUEUED/RUNNING`, then stop |
| `GET /contributions/events?cursor&limit&dayKey?` (**new**) | Page of `ContributionEventDto` newest first: why a reward was paid (type, day, public repo name or null, quantities, units rewarded and capped). Private activity is never itemized |

Sync does not return a ledger; rewards appear in `GET /ledger`.

### Ledger

`GET /api/v1/ledger?cursor&limit&kind?` -> `Page<LedgerEntryDto>`, newest first, keyset on `(createdAt, id)`. Only the caller's city. Contribution entries include `contribution: { type, dayKey, units }`.

### Public towns

`GET /api/v1/towns/:slug` -> `PublicTownDto`. No auth. `404 NOT_FOUND` when the slug does not exist **or** the city is not public (same response, so private cities are not detectable). Contains no GitHub login, repository, balance, ledger, or email. `ownerDisplayName` is the Commitopia display name. Cache `private, max-age=30`.

Demo showcase towns served from the client stay labeled demo (`isDemo: true` if ever served by the API). Visitors have no write route.

## Rate limits (proposed defaults, in-process counters)

| Scope | Limit |
|---|---|
| All routes, per IP | 120 per minute |
| Commands, per user | 60 per minute |
| `POST /contributions/sync`, per user | 1 per `SYNC_MIN_INTERVAL_SECONDS` (default 300) |
| `GET /auth/github/start`, per IP | 20 per 10 minutes |
| `GET /towns/:slug`, per IP | 60 per minute |

In-process counters are correct for a single instance. Running more than one instance needs a shared store; that is a stated trigger for new infrastructure (08), and the default is to stay on one instance during alpha.

## Compatibility with the current client

- Types are the same shapes as `src/contracts` where they overlap (`ResourceBundle`, `BuildingId`, `ActionFailure['code']`).
- Differences the client must adapt to: server timestamps are ISO strings (the local rules use epoch milliseconds in `buildStartedAt/buildEndsAt`); the snapshot has no `ledger`, `processedEventKeys`, `dailyEventCounts` or `calendarClaimedDays` (those are server-only); ids are server-issued.
- Nothing in this section requires a client change today.
