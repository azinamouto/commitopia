# DevTown Gameplay Reproduction (DT-002)

Last updated: 2026-12-24 (Sprint 0 Phase 6).

## How to reproduce
```
npm ci
npx playwright install chromium
npm run test:e2e
```
`playwright.config.ts` starts `npx vite --port 3100 --strictPort --host 127.0.0.1` with `VITE_E2E=true`, then runs `e2e/gameplay.spec.ts` in Chromium (viewport 1440x900, one worker). `VITE_E2E=true` adds a test bridge, `window.__DEVTOWN_E2E__`, in `src/components/GameCanvas.tsx`. It exposes tile geometry so tests can click real canvas pixels. A normal `npm run build` has no trace of it. Screenshots are written to `docs/screenshots/` (27 files).

Run in Phase 6: `npm run test:e2e` -> **10 passed (1.0 m)**, exit 0. Console errors are asserted empty in S03 (HTTP 4xx resource noise is filtered).

Unit and rules reproductions: `npm test` -> 38 pass, 0 fail. `npx tsx --test src/game-rules/dt002.repro.test.ts` -> 3 pass.

## Scenario matrix (real browser)

| # | Scenario | Test | Result | Screenshots (`docs/screenshots/`) |
|---|---|---|---|---|
| 1 | Starter city from the title screen | S01 | PASS | `01a-title-screen.png`, `01b-starter-city.png` |
| 2 | Pan / zoom: buttons, wheel, drag, keyboard, recenter | S02 | PASS | `02a-after-drag-pan.png`, `02b-after-recenter.png` |
| 3 | Valid placement charges once; invalid (occupied, locked territory) rejected without charge | S03 | PASS | `03a`..`03d` |
| 4 | Upgrade, rotate, relocate, demolish | S04 | PASS | `04a-inspector.png`..`04d-demolished.png` |
| 5 | Demo sync rewards once; replayed batch deduplicated | S05 | PASS | `05a`..`05c` |
| 6 | Territory expansion rejected at level 1, succeeds after level 3 | S06 | PASS | `06a`..`06c` |
| 7 | Save persists across browser reload | S07 | PASS | `07-after-reload.png` |
| 8 | Export, malformed import rejected, cancel keeps town, confirm replaces | S08 | PASS | `08a`..`08c` |
| 9 | Day / dusk lighting | S09 | PASS | `09a-day.png`, `09b-dusk.png` |
| 10 | Showcase towns read-only | S10 | PASS | `10a`..`10c` |

Scope notes: Chromium only. The sync is the **demo** provider, not GitHub. Showcase towns are generated locally by `createNeighborTowns()`. Citizens, sound and construction effects are not asserted by any scenario.

## Not covered in a browser
- Corrupt-save recovery dialog (download / import / new town) and the storage-failure banner with "Retry save". Covered by node tests with a fake `localStorage` only (`persistence.store.test.ts`, `persistence.recovery.test.ts`, `cityRepository.test.ts`).
- Touch input, other browsers, narrow viewports.
- Real storage quota behavior in a browser.

## Defects found in the first reproduction and their status

Initial run (rules-level, before any fix): 12 repro tests, 10 failed.

| ID | Defect | Status now | Evidence |
|---|---|---|---|
| D1a-i (R1-R9) | `validateCityState` accepted Infinity balances, prototype-key `definitionId`, out-of-grid buildings, negative level, null tiles, non-string event keys, oversized `unlockedGridSize`, overlapping buildings, level not matching xp | **Fixed** | `gameRules.test.ts` `regression DT-004 R1..R9` pass (38/38) |
| D2 | Import replaced the town without confirmation | **Fixed** | `persistence.store.test.ts` (stage, cancel, confirm); browser S08 `08b-import-confirmation.png` |
| D3 | Corrupt save silently replaced by a starter town | **Fixed in code and node tests**; not shown in a browser | `cityRepository.test.ts`, `persistence.store.test.ts` |
| D4 | Save errors swallowed | **Fixed in code and node tests**; not shown in a browser | `cityRepository.test.ts` quota and write-failure tests, `persistence.store.test.ts` quota test |
| R11 | Capped events burn their keys (design question) | **Ruled and implemented**: keys are consumed and persisted; forgone value recorded apart from awarded | `gameRules.test.ts` three `R11` tests; `dt002.repro.test.ts` R11 |

The new persistence tests were not run against the old code, so they are not proven to fail without the fix. The R11 tests were: 2 of 3 failed before the source fix (the replay test passes either way, since key consumption already existed).

Passing from the start: R10 (same `externalKey` twice in one batch rewards once), R12 (out-of-range placement does not throw).
