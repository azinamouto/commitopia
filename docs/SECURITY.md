# Commitopia Security Guidelines

- OAuth access tokens and secrets remain strictly server-side in production.
- Least-privilege GitHub scopes; no private source-code access requested by default.
- Server is authoritative for production balances, unlocks, placement, and transaction ledger writes.
- Every economy mutation writes an auditable ledger record with a unique `idempotencyKey`.
- Every debit rejects negative balances before mutating state.
- Validate all imported JSON snapshots (`validateCityState`) before loading into client storage.
- Rate-limit sync and mutation endpoints in NestJS production deployment.

## Current preview status (verified in Sprint 0)
- The preview is client-authoritative: `localStorage` (`commitopia.city_state.v1`) can be edited by the player. Server enforcement does not exist yet.
- `validateCityState` rejects non-finite balances, prototype-key definition ids, out-of-grid or overlapping buildings, bad levels, bad tiles, non-string event keys, oversized territory and level/xp mismatch (tests `regression DT-004 R1..R9`).
- Import is staged and needs confirmation. A corrupt save is backed up and never overwritten silently.
- No OAuth code, tokens or secrets exist in `src/`. `.env.example` holds placeholders only. `@google/genai`, `express` and `dotenv` are installed but unused.
- Fonts load from Google Fonts at runtime (third-party request).
- Not done: rate limiting, CSRF, session handling, token storage (no backend).
