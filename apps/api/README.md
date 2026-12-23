# @commitopia/api

NestJS API for Commitopia (Sprint 4). Standalone package: it is not a root workspace member and has its own dependencies.

```
cd apps/api
npm install --no-package-lock      # exact pins in package.json
npm run prisma:generate            # Prisma client from ../../prisma/schema.prisma
npm run check                      # typecheck + tests + production bundle
```

## Tests

- Without `DATABASE_URL`: unit, contract, architecture and HTTP tests run; DB-backed tests are skipped and say `BLOCKED(no PostgreSQL)`.
- With `DATABASE_URL` pointing at a cluster where the role may create databases and roles, every test file gets its own freshly migrated database (owner `commitopia_migrate`, runtime role `commitopia_app`):

```
set PG_BIN=C:\Program Files\PostgreSQL\18\bin
node scripts/pg-local.mjs start        # throwaway cluster on 127.0.0.1:54329
set DATABASE_URL=postgresql://postgres@127.0.0.1:54329/postgres
npm test
node scripts/pg-local.mjs stop
```

## Layout

`src/contracts` typed API, errors, ports for other streams. `src/shared` the only reference to `src/game-rules`. `src/ledger` the only writer of balances and ledger rows. `src/city` commands. `src/auth` sessions, CSRF. `src/test-identity` test-only login. See `docs/backend/09-sprint4-implementation.md`.
