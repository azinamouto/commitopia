# 09. Sprint 4 implementation notes (what was built, where it differs from the blueprint)

Status: IMPLEMENTED in `apps/api` (stream S4). Evidence: `docs/progress/s4.md`. The blueprint files 01 to 08 remain the design reference; this file records decisions taken while implementing them.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| D-1 location | `apps/api`, standalone npm package (not a root workspace), exact version pins, no lockfile committed. Shared rules are imported by relative path through two re-export files, `apps/api/src/shared/game-rules.ts` and `domain-types.ts`. | The root `package.json` and lockfile are not changed. One reference point instead of copies. An architecture test fails on any copy. |
| Nest version | NestJS 11 (CommonJS). Nest 12 is ESM-only and the repo's TypeScript/tsx setup does not need it. | Fewer moving parts. |
| DI | Every constructor parameter uses an explicit `@Inject(Token)`. No `emitDecoratorMetadata`. | Lets tests run under `tsx` and the bundle under `esbuild`. |
| Validation | `contracts/validators.ts` is the single implementation (unknown fields rejected). No `class-validator` DTO duplicates. | One source of truth; AC-401.4 is satisfied by construction. |
| Prisma | 6.19.3, schema at `prisma/schema.prisma`, client generated into `apps/api/node_modules` from a gitignored copy of the schema (`scripts/prisma.mjs`). | Prisma resolves `@prisma/client` next to the schema; the repo root has no such dependency. |
| OpenAPI (D-2) | Not generated. `ROUTES` plus `docs/API_CONTRACT.md` are the contract. | No extra dependency. |
| Revision on DELETE (D-8) | In the body. | Works with `fetch` and Nest. |
| XP storage (D-7) | `XP` balance row is the truth; `City.xp` is a cache written in the same transaction. | As proposed. |
| Lazy completion | Done in memory on every read and command; the `ACTIVE` status is written with the next command. `GET /city` never writes. | No write on read, no timers. |
| Rotate | The API takes a target rotation; the shared rule rotates a quarter turn, so the server applies it `(target - current) mod 4` times. | Keeps `src/game-rules` unchanged. |
| XP farming | New table `XpAward (cityId, awardKey)`. Build XP once per building type, upgrade XP once per (type, level). A spent award removes the XP and the level reward it would have caused. Pure logic in `city/command-steps.ts`. | Approved decision: no XP farming through build/demolish. |
| Treasury transfer | `TreasuryService.transfer` (internal primitive, no route). Two ledger entries share `transferId = xfer:<key>`; a partial unique index allows one OUT and one IN per transfer. Cities are locked in ascending id order. | Atomic, replay-safe, deadlock-free. Team authorization is Sprint 6. |
| Cookie name | `__Host-commitopia_session`. SQL identifiers renamed `devtown_*` to `commitopia_*` (roles, view, trigger function, setting). | Rebrand consistency. |

## Test identity (DT-403)

Three independent barriers (see `test-identity.module.ts`): boot fails when the flag is on in production; `app.factory.ts` never imports the module in production; the production bundle is built with `__TEST_IDENTITY_AVAILABLE__=false` and `build.mjs` fails if the bundle contains the module. Test users are `test_<name>` and report `testIdentity: true`.

## Known limits (stated, not hidden)

- Rate limits are per process (single instance).
- `GET /health/ready` checks the database and the seeded catalog; it does not compare the migration history.
- Only one migration exists, so AC-402.5 (upgrade from migration N-1) cannot be exercised yet.
- DT-406 (frontend server mode) belongs to the client owner and is not implemented.
- GitHub OAuth, token encryption use and contribution ingestion are Sprint 5 (stream S5). `TOKEN_ENCRYPTION_KEYS` is only validated at boot.
- The threat model in `docs/SECURITY.md` is outside this stream's file ownership and was not updated (see Requests in `docs/progress/s4.md`).
