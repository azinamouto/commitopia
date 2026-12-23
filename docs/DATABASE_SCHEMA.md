# Commitopia Database Schema

Normalized relational schema is defined in `/prisma/schema.prisma` for PostgreSQL:

- `User` & `GitHubAccount` — Identity and server-side OAuth credentials
- `ContributionSync` & `ContributionEvent` — Sync audit log and unique `(userId, externalKey)` idempotent ingestion
- `City`, `CityTile`, `PlacedBuilding`, `BuildingDefinition` — Persistent world layout and versioned building catalog
- `ResourceBalance` & `ResourceTransaction` — Authoritative balance rows and append-only idempotent ledger
- `Achievement` & `UserAchievement` — City progression milestones
