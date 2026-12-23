# DevTown Gameplay Reproduction (DT-002)

Date: 2026-12-24. Scope: read-only reproduction. No defect was fixed. No browser session was run.
Repro script: `src/game-rules/dt002.repro.test.ts` (12 tests, each asserts the CORRECT behaviour; a failure = defect).
Run: `npx --yes tsx --test src/game-rules/dt002.repro.test.ts`
Result in this run: tests 12, pass 2, fail 10.

## Scenario matrix

| # | Scenario | Method | Result |
|---|---|---|---|
| 1 | Starter city | NOT RUN (browser) | UNVERIFIED. Rules test 1-3 build `createStarterCityState` fine. |
| 2 | Pan / zoom / input | NOT RUN (browser) | UNVERIFIED |
| 3 | Valid / invalid placement | existing rules test 2, 3 | PASS (rules only). UI toast path NOT RUN. |
| 4 | Upgrade, demolish, relocate, rotate | existing rules test 4 | PASS (rules only). UI NOT RUN. |
| 5 | Demo sync + dedup | existing test 5; R10 | PASS (rules). Store `syncDemoBatch` NOT RUN. |
| 6 | Territory expansion | existing test 6 | PASS (rules only) |
| 7 | Export / import valid save | existing test 7 | PASS (rules only). File dialog NOT RUN. |
| 8 | Malformed imports | R1-R9 | **FAIL x9** (below) |
| 9 | Browser reload | static read of `cityRepository.ts` | **FAIL** (D3), not run in browser |
| 10 | Showcase visit | NOT RUN | UNVERIFIED. Code: `visitNeighbor` sets read-only. |
| 11 | Day / dusk | NOT RUN | UNVERIFIED |

Why the browser rows were not run: `npm run dev` and a browser drive were not attempted in this step.

## Defects

All defects below: file `src/game-rules/economy.ts`, function `validateCityState`. It only checks top-level types. A tampered save passes and is then saved to localStorage by `importCityJson` and by `LocalCityRepository.load`.

Steps (all): in `dt002.repro.test.ts`, take `createStarterCityState(1000)`, change the field named, call `validateCityState`.
Expected for all: returns `null` (import shows "Invalid DevTown save file.").
Actual for all: returns a CityState (save accepted).

| ID | Test | Change | Impact |
|---|---|---|---|
| D1a | R1 | `resources.materials` = `1e999` (Infinity) | `Infinity < 0` is false, so it passes. Balance is unbounded. |
| D1b | R2 | building `definitionId: "toString"` | `in` operator matches prototype keys. Later rule code reads a non-definition. |
| D1c | R3 | building `x=999, y=-5` | Building outside the grid. |
| D1d | R4 | building `level=-3` | Invalid level. |
| D1e | R5 | every tile is `null` | Tile lookups can throw. |
| D1f | R6 | `processedEventKeys=[1,null]`, `ledger=[5]` | Breaks dedup and ledger invariants. |
| D1g | R7 | `unlockedGridSize=9999` | Territory beyond the grid. |
| D1h | R8 | two buildings on one tile | Collision invariant broken. |
| D1i | R9 | `level=99` with low xp | Level is trusted over xp. Unlocks bypassed. |

Severity: P0 per AGENTS.md "Validate all imported or external JSON state before applying it." Also a cheat route for balances and unlocks.

| ID | Defect | Evidence |
|---|---|---|
| D2 | Import replaces the current city with no confirmation. | `HudModals.tsx` `handleFileChange` calls `importCityJson` then closes. `importCityJson` saves immediately. Static read; UI NOT RUN. Violates "never erase a player's city without confirmation". Reset does have a confirm step. |
| D3 | Corrupt or invalid save is silently dropped. | `LocalCityRepository.load` returns `null` on any parse or validation error. `loadInitialCity` then makes a starter city. The next action calls `save`, which overwrites the bad save. No message, no backup. Static read; browser reload NOT RUN. |
| D4 | Save errors are swallowed. | `LocalCityRepository.save` has an empty-effect `catch`. The UI says "persisted automatically" even when the write failed. Violates "no silent fallbacks". Static read. |

## Observation, not a confirmed defect

R11 (`capped` events): capped events are added to `processedEventKeys`, so 60 same-day commits record 60 keys though only 12 were rewarded. Design question for the economy owner (docs/GAME_ECONOMY.md): burning keys stops replay but also loses those events for good. R11 fails against my assumption; it is labelled "design question".

## Passing checks
- R10: the same `externalKey` twice in one batch is rewarded once.
- R12: placing at a huge out-of-range coordinate does not throw.

## Limits
- No browser scenario was run (rows 1, 2, 10, 11 and the UI part of others).
- Rules tests cover only `src/game-rules`; `src/store`, `src/services`, `src/game`, `src/components` have no tests.
- The repro file is a new file. It fails on purpose, so it is NOT in the documented test command. DT-004 should move the cases into `gameRules.test.ts` once fixed.

## Commands run this step
- `npm run build` -> OK, built in 1.42s
- `npm run lint` -> OK, no errors
- `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> tests 7, pass 7, fail 0
- `npx --yes tsx --test src/game-rules/dt002.repro.test.ts` -> tests 12, pass 2, fail 10
