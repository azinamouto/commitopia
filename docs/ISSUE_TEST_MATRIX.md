# Issue to Test Matrix (Sprint 0)

Status values: **Fixed+tested** (a named passing test), **Verified** (named browser test passes), **Open** (no fix), **Untested** (fixed or present, no test), **Blocked**. Phase 6 results: `npm test` 38/38, `npx tsx --test src/game-rules/dt002.repro.test.ts` 3/3, `npm run test:e2e` 10/10, `npx tsc --noEmit` exit 0.

"Fails before fix?" is "yes" only where the failure was observed. Otherwise "not run".

## Defects from DT-002 and the persistence work

| Issue | Description | Test | Fails before fix? | Status |
|---|---|---|---|---|
| D1a / R1 | Infinity balance accepted | `gameRules.test.ts` regression DT-004 R1 | yes (repro run, DT-002) | Fixed+tested |
| D1b / R2 | Prototype-key `definitionId` accepted | regression DT-004 R2 | yes | Fixed+tested |
| D1c / R3 | Building outside grid accepted | regression DT-004 R3 | yes | Fixed+tested |
| D1d / R4 | Negative or non-numeric level accepted | regression DT-004 R4 | yes | Fixed+tested |
| D1e / R5 | Non-object tiles accepted | regression DT-004 R5 | yes | Fixed+tested |
| D1f / R6 | Bad `processedEventKeys` / ledger entries accepted | regression DT-004 R6 | yes | Fixed+tested |
| D1g / R7 | `unlockedGridSize` beyond grid accepted | regression DT-004 R7 | yes | Fixed+tested |
| D1h / R8 | Two buildings on one tile accepted | regression DT-004 R8 | yes | Fixed+tested |
| D1i / R9 | Level disagreeing with xp accepted | regression DT-004 R9 | yes | Fixed+tested |
| D2 | Import replaced the town without confirmation | `persistence.store.test.ts`: stages import, cancel leaves town, confirm replaces, rejects malformed. Browser: E2E S08 | not run | Fixed+tested; Verified in browser (S08) |
| D3 | Corrupt save silently became a starter town | `cityRepository.test.ts` (corrupt JSON, schema-invalid, backup key); `persistence.store.test.ts` (recovery, backup, no overwrite, new town keeps backup); `persistence.recovery.test.ts` (backup failure, new-town guard) | not run | Fixed+tested (node, fake storage). **Dialog not verified in a browser** |
| D4 | Save errors swallowed | `cityRepository.test.ts` (unavailable, quota keeps previous save, write failure); `persistence.store.test.ts` (quota banner, retry) | not run | Fixed+tested (node). **Banner not verified in a browser** |
| R10 | Same `externalKey` twice in a batch | `dt002.repro.test.ts` R10 | passed from the start | Verified (rules) |
| R11 | Capped events: keys consumed and persisted, forgone value recorded | `gameRules.test.ts` three `R11` tests; `dt002.repro.test.ts` R11 | 2 of 3 failed before fix | Fixed+tested |
| R12 | Out-of-range placement does not throw | `dt002.repro.test.ts` R12 | passed from the start | Verified (rules) |

## Gameplay scenarios

| Scenario | Browser test | Rules test | Status |
|---|---|---|---|
| Starter city | E2E S01 | rules tests 1-3 | Verified |
| Pan / zoom / keyboard | E2E S02 | iso round trip | Verified |
| Placement valid / invalid | E2E S03 | placement test; build test | Verified |
| Upgrade / rotate / relocate / demolish | E2E S04 | upgrade/relocate/rotate/demolish test | Verified |
| Sync and dedup | E2E S05 | ingestion test | Verified (demo provider only) |
| Territory expansion | E2E S06 | expansion test | Verified |
| Reload persistence | E2E S07 | `cityRepository.test.ts` round trip | Verified |
| Export / import | E2E S08 | persistence validation test | Verified |
| Day / dusk | E2E S09 | none | Verified (visual, screenshots only) |
| Showcase read-only | E2E S10 | none | Verified |

## Architecture audit items (`docs/ARCHITECTURE_AUDIT.md`)

| Item | Summary | Test | Status |
|---|---|---|---|
| 1 | Prototype-key save validation | R2 | Fixed+tested |
| 2 | Shallow import validation | R1 to R9 | Fixed+tested for the listed cases. The final `as CityState` cast was not re-audited in Phase 6. |
| 3 | Silent fallbacks in debit and reward paths | none new | **Open**. R11 work left the unreachable `if (!nextRes) continue;` guard in place. |
| 4 | Client-authoritative economy | none | Open by design (server in Sprint 4) |
| 5 | Hardcoded constants outside `definitions.ts` | none | Open |
| 6 | Ledger capped at 120; `processedEventKeys` unbounded | none | Open |
| 7 | Time-based demolish key | none | Open |
| 8 | `Date.now()` in factory and validator paths | none | Open |
| 9 | Boundary leaks (store to `game/sound`, HUD to `game/pixelArt`, concrete providers) | none | Open |
| 10 | Docs drift (Phaser 3, `progression.ts`, modal files) | none | Docs corrected for Phaser 4 and `progression`; the modal-file list in `ARCHITECTURE.md` is corrected in Phase 6 |
| 11 | `strict` off | `npx tsc --noEmit` exit 0 | Fixed (verified by compiler) |
| 12 | Unsafe casts | none | Open; not re-inventoried under strict |
| 13-16 | Timer cleanup, ledger errors, scene rebuild, cosmetic random | none | Open or accepted (see audit) |
| 17 | Unused `express`, `dotenv`, `@google/genai` | none | Open (owner decision) |

## Required end-to-end scenarios from the thread (section 3)

| ID | Status |
|---|---|
| E2E-01 start, build, upgrade, reload | Partly covered by S03, S04, S07. No single test chains them. |
| E2E-02 restricted/occupied tile | S03 Verified |
| E2E-03 expand, save, reload | S06 and S07 separately. Not chained. |
| E2E-04 tampered save import | S08 (malformed) and R1 to R9. Verified |
| E2E-05 concurrent spending | Not applicable until server (Sprint 4) |
| E2E-06 to E2E-14 | Not started (later sprints) |
