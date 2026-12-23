# Commitopia Testing Strategy

## Unit and persistence tests (`npm test`, 42 tests)
- `src/game-rules/gameRules.test.ts` (19): iso round trip, placement bounds/territory/terrain/collisions, resource debits and non-negative balances, upgrade/relocate/rotate/demolish, contribution dedup/daily caps/diminishing returns, territory expansion, save validation (9 `regression DT-004` cases), capped-event consumption (3 `R11` cases).
- `src/services/cityRepository.test.ts` (8): load results, corrupt payload kept and backed up, unavailable storage, quota and write failures with the previous save kept.
- `src/store/persistence.store.test.ts` (8) and `persistence.recovery.test.ts` (3): staged import, cancel, confirm, recovery state, backup failure, new-town guard, quota banner and retry.
- These use a fake storage (`src/services/testSupport/fakeStorage.ts`) under node, not a browser.
- `src/game-rules/dt002.repro.test.ts` (3: R10, R11, R12) is run separately: `npx tsx --test src/game-rules/dt002.repro.test.ts`.

## E2E (`npm run test:e2e`)
Playwright, Chromium only, 15 scenarios: S01 to S10 in `e2e/gameplay.spec.ts`, P01 to P05 (corrupt save, legacy migration, quota, blocked storage) in `e2e/persistence.spec.ts`; screenshots in `docs/screenshots/`. Setup: `npx playwright install chromium`. It runs `vite` on port 3100 with `VITE_E2E=true` (test bridge `window.__COMMITOPIA_E2E__`). Not covered: corrupt-save dialog, storage-failure banner, touch, other browsers.

## Verification gates
1. `npm run typecheck` (`tsc --noEmit`, strict).
2. `npm test`.
3. `npm run build`.
4. `npm run test:e2e`.
5. `npm run check` = typecheck + test + build (no E2E). CI runs all four steps plus a Playwright browser install; CI ran green on GitHub for PR #1 (run 51400210439, commit cfc470a).

Phase 6 results: typecheck exit 0; `npm test` 38/38; build exit 0; E2E 10/10.

Coverage gaps: `src/game` and `src/components` are tested only through E2E. No tests for citizens, sound, or the demo provider beyond the dedup scenario. No performance test in CI (`scripts/perf-baseline.mjs` is manual).
