# Commitopia Database Schema

PostgreSQL schema: `prisma/schema.prisma`. Migrations: `prisma/migrations/` (forward only). Constraints Prisma cannot express (CHECKs, partial unique indexes, append-only ledger triggers, reconciliation views) are hand-written at the end of the init migration. Reasoning and invariants I1 to I12: `docs/backend/02-data-model.md`.

| Area | Tables |
|---|---|
| Identity | `User`, `Session` (token hash only), `AuthFlow`, `GitHubAccount`, `ClaimTombstone` |
| World | `City` (with `revision`, the lock target), `CityTile`, `CityTechnology`, `BuildingDefinition` (`(id, rulesVersion)`), `PlacedBuilding`, `BuildingCell` (one row per occupied tile) |
| Economy | `ResourceBalance` (4 rows per city, CHECK 0..2,000,000,000), `LedgerEntry` + `LedgerLine` (append-only), `CommandRecord` (idempotent replay), `XpAward` (build/upgrade XP paid once) |
| Contributions (S5 writes) | `ContributionSync`, `ContributionEvent` (`UNIQUE (githubUserId, claimKey)`), `DailyContributionUsage` |
| Progress | `Achievement`, `UserAchievement` |

## Database objects outside Prisma's model

- Views `commitopia_ledger_drift` (balance vs ledger sum) and `commitopia_transfer_imbalance` (treasury legs). Both must return zero rows.
- Trigger function `commitopia_ledger_guard`: blocks `UPDATE`, and `DELETE`/`TRUNCATE` unless the transaction ran `SET LOCAL commitopia.allow_ledger_delete = 'on'` (account deletion only).
- Partial unique indexes: one active sync per user; one OUT and one IN ledger leg per `transferId`.
- Roles (`prisma/provision/roles.sql`): `commitopia_migrate` owns the schema and runs migrations; `commitopia_app` is the runtime role with DML only (no DDL, no `TRUNCATE`).

## Workflows

- Migrate: `npm run db:migrate` in `apps/api` (`prisma migrate deploy`). Seed (idempotent): `npm run db:seed`.
- Drift check: `prisma migrate diff --from-url <db> --to-schema-datamodel prisma/schema.prisma --script`. Expected output is only `DROP INDEX` for the three partial indexes above (Prisma cannot model them); the DB test asserts exactly that.
- Rules version upgrades add `BuildingDefinition` rows for the new version; existing cities keep theirs until a tested migration script moves them.
