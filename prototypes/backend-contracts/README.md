# backend-contracts (PROPOSED, not wired to the app)

Executable companion to `docs/backend/`. Nothing here is imported by `src/`, and nothing is deployed. The active `prisma/schema.prisma` is untouched.

| Path | What it is |
|---|---|
| `src/api.ts` | v1 request/response types and the route table (`ROUTES`) |
| `src/errors.ts` | Stable error codes and the code-to-HTTP-status table |
| `src/claims.ts` | Contribution claim keys and the pure reward planner (`planClaims`) |
| `src/ledger.ts` | Integer-safe, all-or-nothing balance planning and reconciliation oracle |
| `src/validators.ts` | Dependency-free command body validation (spec for the future Nest DTOs) |
| `src/contracts.test.ts` | 12 tests; reward arithmetic is checked against the real `CONTRIBUTION_REWARD_RULES` |
| `prisma/schema.proposed.prisma` | Proposed PostgreSQL schema |
| `sql/0001_invariants.sql` | CHECKs, partial unique index, append-only ledger trigger, drift view |
| `sql/verify-invariants.mjs` | 26 constraint checks on in-process PostgreSQL (PGlite) |

Types are imported from `src/contracts` and rules from `src/game-rules` (read-only), so the prototype cannot drift silently from the shared definitions.

## How these were verified (2026-12-24, in a scratch directory; the repo has no `node_modules`)

```
npm i typescript tsx @types/node prisma@6 @electric-sql/pglite
npx tsc -p <tsconfig extending the repo's, including prototypes/**>      # exit 0
npx tsx --test prototypes/backend-contracts/src/contracts.test.ts        # 12 pass
npx prisma validate --schema prototypes/backend-contracts/prisma/schema.proposed.prisma   # valid
npx prisma migrate diff --from-empty --to-schema-datamodel <schema> --script > init.sql   # via cmd.exe on Windows
node verify-invariants.mjs init.sql                                      # 26 pass
```

Not verified: a real PostgreSQL server (row locks, concurrency), NestJS, any GitHub API call.

## Notes for the repo owner

- The root `tsconfig.json` has no `include`, so `npm run lint` type-checks these `.ts` files too. They were checked against the repo's compiler options. `contracts.test.ts` imports `node:test`; the repo has `@types/node` in devDependencies. To keep prototypes out of the app gate, add `"prototypes"` to the root `exclude` (not done here).
- `npm test` runs only `src/game-rules/gameRules.test.ts`; this test file is not picked up by it.
- Moving to implementation: copy `schema.proposed.prisma` to `server/prisma/schema.prisma`, move `src/api.ts` and `src/errors.ts` into `src/contracts/`, and keep `claims.ts`/`ledger.ts` in `server/src` or `src/game-rules/` once the rule-engine owner agrees (04 lists the gaps).
