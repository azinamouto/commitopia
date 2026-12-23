# DevTown Security Guidelines

- OAuth access tokens and secrets remain strictly server-side in production.
- Least-privilege GitHub scopes; no private source-code access requested by default.
- Server is authoritative for production balances, unlocks, placement, and transaction ledger writes.
- Every economy mutation writes an auditable ledger record with a unique `idempotencyKey`.
- Every debit rejects negative balances before mutating state.
- Validate all imported JSON snapshots (`validateCityState`) before loading into client storage.
- Rate-limit sync and mutation endpoints in NestJS production deployment.
