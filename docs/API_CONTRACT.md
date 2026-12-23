# Commitopia API Contract (NestJS, Sprint 4)

Implemented in `apps/api`. Types: `apps/api/src/contracts/` (`api.ts`, `errors.ts`, `validators.ts`); domain types are shared with the client from `src/contracts/index.ts`. Full semantics: `docs/backend/03-api-contracts.md` and `docs/backend/04-city-commands-and-ledger.md`.

## Conventions

- Base path `/api/v1`; health probes are unversioned (`/health/live`, `/health/ready`). JSON only, integers only, ISO 8601 UTC timestamps.
- Session cookie `__Host-commitopia_session` (HttpOnly, Secure, SameSite=Lax, Path=/). Only a SHA-256 of the token is stored.
- Every non-GET request needs `Origin` equal to `PUBLIC_ORIGIN` and `X-CSRF-Token` (from `GET /auth/session`), else `403 CSRF_REJECTED`.
- Commands (marked **cmd**) need `Idempotency-Key: <uuid v4>` and body `expectedRevision`. Same key and body: stored response, header `Idempotent-Replay: true`. Same key, other body: `422 IDEMPOTENCY_KEY_REUSED`. Stale revision: `409 REVISION_CONFLICT` with `currentRevision`.
- Errors: `{ "error": { "code", "message", "requestId", "details?", "currentRevision?", "retryAfterSeconds?" } }`. Code to status table: `ERROR_HTTP_STATUS`. Unexpected failures are `INTERNAL_ERROR` with no internals.
- Unknown request fields are rejected (`400 VALIDATION_FAILED`). Another user's resource id is `404`.
- Rate limits (single instance, in-process): 120 requests per minute per IP, 60 commands per minute per user; `429 RATE_LIMITED` with `Retry-After`.

## Routes implemented in Sprint 4

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/health/live`, `/health/ready` | Process up; database reachable and catalog seeded (else `503`) |
| `GET` | `/api/v1/catalog` | Building definitions for `GAME_RULES_VERSION`, `ETag`, `Cache-Control: public, max-age=300` |
| `GET` | `/api/v1/auth/session` | `SessionDto`; unauthenticated is `200 { authenticated: false }` |
| `POST` | `/api/v1/auth/logout` | Revoke the session, `204` |
| `POST` | `/api/v1/test/session` | **Test builds only** (`AUTH_TEST_IDENTITY_ENABLED=true`, never in production). Mints a session for user `test_<name>` |
| `GET` | `/api/v1/city` | `CitySnapshotDto` (revision, balances, buildings; finished constructions are reported `active`) |
| `PATCH` | `/api/v1/city/settings` | Name (3 to 32 chars) and visibility. Not a command |
| `POST` | `/api/v1/city/buildings` | **cmd** place, `201 CommandResultDto` |
| `PATCH` | `/api/v1/city/buildings/:id/move` | **cmd** relocate |
| `PATCH` | `/api/v1/city/buildings/:id/rotate` | **cmd** rotate to a target rotation `0..3` |
| `POST` | `/api/v1/city/buildings/:id/upgrade` | **cmd** upgrade |
| `DELETE` | `/api/v1/city/buildings/:id` | **cmd** demolish with partial refund (body carries `expectedRevision`) |
| `POST` | `/api/v1/city/expand` | **cmd** unlock the next territory tier |
| `POST` | `/api/v1/city/import-layout` | **cmd** replay up to 400 placements through the rules at real prices. Balances, XP and ledger fields are rejected |
| `GET` | `/api/v1/ledger` | Keyset-paginated ledger of the caller's city (`limit`, `cursor`, `kind`) |
| `GET` | `/api/v1/towns/:slug` | Public whitelist projection. Private and missing towns are the same `404` |

Not implemented here (Sprint 5, stream S5): `/auth/github/*`, `DELETE /account`, `/contributions/*`. Their typed hooks are in `apps/api/src/contracts/ports.ts` (`LedgerGrantPort`, `ContributionClaimIngestionPort`).

## Server rules worth knowing

- No client path can grant resources. Grants exist only as `LedgerService.grant`, called by city creation, level rewards and (S5) contribution ingestion.
- Build XP is paid once per building type and upgrade XP once per (type, level) per city, so build/demolish loops cannot farm XP.
- Level rewards are written in the same revision as the XP that earned them (`level:<cityId>:<level>` key).
