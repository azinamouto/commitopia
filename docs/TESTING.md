# DevTown Testing Strategy

## Unit & Rules Tests (`npm test`)
- Isometric coordinate conversion round-trip accuracy.
- Grid bounds, unlocked territory, water/bridge terrain restrictions, and multi-tile footprint collisions.
- Resource transactions, insufficient-resource rejection, and non-negative balance invariants.
- Building construction completion, upgrade level effects, and demolition refunds.
- City level progression and territory unlock thresholds.
- Contribution deduplication, daily caps, diminishing returns, and calendar/event separation.
- Persistence serialization/validation and tampered-data rejection.

## Verification Gates
1. Unit tests: `npm test` (`src/game-rules/gameRules.test.ts`, 16 tests). `src/game-rules/dt002.repro.test.ts` is separate and R11 fails by design.
2. TypeScript: `npm run lint` (`tsc --noEmit`).
3. Production build: `npm run build`.
4. All three: `npm run check`. CI runs the same steps.
5. Browser verification (title entry, pan/zoom, sync, build, upgrade, relocate, reload persistence, zero console errors) is MANUAL. Playwright is not installed and no E2E script exists.

Coverage is `src/game-rules` only. `src/store`, `src/services`, `src/game` and `src/components` have no tests.