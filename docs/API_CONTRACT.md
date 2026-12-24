# Commitopia API Contract (NestJS Target)

All request/response types mirror `src/contracts/index.ts`.

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/v1/city` | Fetch authenticated player's city, tiles, buildings, balances |
| `POST` | `/api/v1/contributions/sync` | Run idempotent GitHub or demo sync and award capped rewards |
| `POST` | `/api/v1/city/buildings` | Validate footprint/terrain/cost and place building |
| `PATCH` | `/api/v1/city/buildings/:id/move` | Relocate placed building |
| `PATCH` | `/api/v1/city/buildings/:id/rotate` | Rotate supported building |
| `POST` | `/api/v1/city/buildings/:id/upgrade` | Upgrade building level atomically |
| `DELETE` | `/api/v1/city/buildings/:id` | Demolish non-core building with partial refund |
| `POST` | `/api/v1/city/expand` | Unlock next map territory tier |
| `GET` | `/api/v1/towns/:slug` | Fetch read-only public neighbor town |
| `GET` | `/api/v1/ledger` | Paginated auditable resource transaction ledger |
