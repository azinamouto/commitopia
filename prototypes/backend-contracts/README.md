# backend-contracts (promoted)

This prototype was promoted in Sprint 4. Its contents now live in the implementation:

| Was | Now |
|---|---|
| `src/api.ts`, `errors.ts`, `claims.ts`, `ledger.ts`, `validators.ts`, `contracts.test.ts` | `apps/api/src/contracts/` |
| `prisma/schema.proposed.prisma` | `prisma/schema.prisma` |
| `sql/0001_invariants.sql` | appended to `prisma/migrations/20261224000000_init/migration.sql` (identifiers renamed `devtown_*` -> `commitopia_*`) |
| `sql/verify-invariants.mjs` (PGlite) | superseded by the real-PostgreSQL tests in `apps/api/src/database/` |

The PGlite check was removed; the constraints are exercised against real PostgreSQL instead.
