# Parallel Integration Report

Date: 2026-12-24. Scope: review of the three parallel deliverables merged in `main` (`d619ef1`) and the plan to integrate them. Nothing from Sprint 1 or later is integrated into the shipped app by this report.

## 1. Deliverables reviewed

| Deliverable | Location | Verified here |
|---|---|---|
| Art set: 171 sprites in 3 atlases (`terrain`, `nature`, `buildings`) | `assets/next/`, `tools/asset-pipeline/`, `docs/art/` | Manifest counts 27 + 31 + 18 + 23 + 72 = 171 sprites; three atlas PNG/JSON pairs exist. Not loaded in Phaser (candidate set, status in `manifest.json`). |
| Economy simulation | `prototypes/economy-simulation/`, `docs/economy/` | `npx tsx --test prototypes/economy-simulation/tests/*.test.ts`: 50 tests, 50 pass. |
| Backend contracts, proposed Prisma schema, SQL invariants | `prototypes/backend-contracts/`, `docs/backend/` | `contracts.test.ts`: 12 pass. The 26 SQL invariant checks (`verify-invariants.mjs`, PGlite) were **not re-run** in this review. |

## 2. Compatibility

| Pair | Status | Note |
|---|---|---|
| Art vs game | Not wired | Anchors change (south vertex), `gridToIso` unchanged. Replaces `src/game/pixelArt.ts`. Needs Phaser load/anchor work (DT-202/203). |
| Art vs economy | Compatible | Footprints 1x1 and 2x2 match current definitions. New building levels up to 5 need sprite variants. |
| Economy vs game rules | Compatible by port | Prototype baseline reproduces production (`baseline-drift.test.ts`). Prototype types differ, so integration is a port. |
| Backend vs economy | Compatible | Ledger idempotency, `UNIQUE (githubUserId, claimKey)` and integer arithmetic match the economy rules. |
| Backend vs GitHub | Open | D-9 (OAuth App vs zero-permission GitHub App) needs live test V-1 and owner-created credentials. |
| Rename | Applied | SQL identifiers in the prototype (`devtown_app`, `devtown_ledger_guard`, `devtown_ledger_drift`, `devtown.allow_ledger_delete`) still use the old name and move to `commitopia_*` with the Sprint 4 migration. |

## 3. Architectural decisions

1. Rules stay pure in `src/game-rules`; the API imports them rather than copying them.
2. Capped contribution events are consumed permanently (D-06). Daily bonuses derive from verified server-side activity. A 14-day historical window is a balancing input.
3. Construction and demolition cannot farm XP (first-time XP per type and level; exploit test X1).
4. Rewards deduplicate across aggregate and individual sources by claim key.
5. Team treasury moves are single atomic transactions.
6. Minimum GitHub permissions; no private code access.
7. Legacy saves migrate by copy (D-17).

## 4. Dependencies and integration order

```
Sprint 0 gate (conditional) -> DT-301/302 (catalog + ledger contract)
   -> Sprint 1 terrain (DT-101..106) -> Sprint 2 assets/HUD (DT-201..206)
   -> DT-303..308 economy/simulation
DT-301/302 contract -> Sprint 4 API (DT-401..407) -> Sprint 5 GitHub (DT-501..507)
```

Parallel branches may proceed concurrently. Merge order is enforced: ledger/catalog contract (S3) first, then API (S4) and terrain (S1-2), then GitHub wiring (S5). Branches: `feature/s1-terrain-rendering`, `feature/s3-economy-simulation`, `feature/s4-api-persistence`, `feature/s5-github-sync`. File ownership is listed in each `docs/progress/*.md`.

## 5. Limitations

- Art: authorship and licence are **UNKNOWN** until the owner confirms the rights holder (D-22). The bridge sprite reads slightly boxy. No public distribution of unresolved assets.
- Economy: simulation values are proposals; D-3 (definition of `issue_resolved`), D-4 (releases from a 30-day events window) and D-5 (calendar counts mint only the active-day bonus, which changes GAME_ECONOMY item 6) need owner confirmation.
- Backend: nothing needing a real PostgreSQL server (row locks, concurrent transactions) or a live GitHub account has been verified.
- Performance on low-spec hardware: deferred to Sprint 7 (D-21).
