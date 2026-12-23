# DevTown Architecture Audit (DT-003)

Scope: read-only audit of `src/` against `AGENTS.md` and `/docs`. No source changed. Evidence is from reading code and running `node`/PowerShell greps in this session. Nothing here was verified in a browser (see DT-001/DT-002).

Target architecture (docs) and current code are kept separate below.

## 1. Actual module diagram (current code)

Arrows mean "imports". Resolved from every `import ... from` in `src/` (multi-line imports included).

```
main.tsx -> App.tsx -> components/*
components/GameCanvas ---> game/DevTownScene (Phaser)   ---> game-rules, contracts, game/pixelArt
components/{Toolbar,Inspector} ---> game/pixelArt (Phaser-dependent sprite helpers)
components/* ---> store/useGameStore ---> game-rules, services/*, game/sound
components/HudModals ---> services/demoContributionProvider   (bypasses store)
components/* ---> game-rules (read-only helpers: costs, level, definitions)
services/cityRepository ---> game-rules (validateCityState), contracts
game/pixelArt ---> contracts
game-rules/* ---> contracts (+ internal: index, definitions, economy, placement, iso, worldFactory)
```

No import cycles found (graph above is acyclic). `src/contracts` and `src/game-rules` import no React, Phaser or DOM modules.

State ownership:

| State | Owner | Persisted |
|---|---|---|
| `CityState` (resources, buildings, ledger, dedup keys) | Zustand `useGameStore.city` | `localStorage` key `devtown.city_state.v1` via `LocalCityRepository`, saved after each action |
| UI state (screen, modal, tool, selection, toasts, lighting, camera command) | Zustand | No |
| Neighbor towns | Zustand, built by `createNeighborTowns()` | No (generated, uses `Date.now()`) |
| Sprites, citizens, particles, camera | Phaser scene (private fields) | No |
| Sound on/off | store + `soundFx` singleton | No |

Flow: React/Phaser -> store action -> pure rule fn (`RuleResult`) -> store saves + `set` -> `GameCanvas` effect calls `scene.applySnapshot`. Phaser never writes economy state; it calls `handleTileClick` only.

## 2. Target vs current

| Item | Docs / target | Current code |
|---|---|---|
| Rules location | `src/game-rules` incl. `progression.ts` | No `progression.ts`; progression lives in `economy.ts` (838 lines) |
| Engine | "Phaser 3" in `ARCHITECTURE.md`, AGENTS.md | `package.json` has `phaser ^4.3.0` |
| HUD modals | separate `SyncModal`, `StatsModal`, `NeighborsModal`, `SettingsModal` | One `HudModals.tsx` (618 lines) |
| Provider | `GitHubApiAdapterContract` placeholder | Not present. Only `DemoContributionProvider` |
| Persistence | `CityRepository` -> NestJS/PostgreSQL | `LocalCityRepository` only (localStorage) |
| Authority | Server-authoritative | Client-authoritative (browser holds and mutates balances) |
| Backend | NestJS, Prisma | `prisma/schema.prisma` exists, no server, no NestJS. `express`, `dotenv`, `@google/genai` are installed but unused in `src/` |
| `strict` TS | required | `tsconfig.json` has no `strict` |

NestJS, PostgreSQL and live GitHub OAuth are not implemented. Reported as incomplete production integrations.

## 3. Prioritized defects

P1 = breaks a stated rule or can corrupt/steal data. P2 = rule drift or latent bug. P3 = hygiene.

### P1

1. **Save validation accepts prototype keys.** `validateCityState` checks `b.definitionId in BUILDING_DEFINITIONS` (`economy.ts` ~line 796). `in` matches inherited keys. Verified: `node -e "const o={a:1};console.log('constructor' in o)"` printed `true`. A save with `definitionId: "constructor"` passes, then `BUILDING_DEFINITIONS[id]` is not a definition and later code (`def.isPath`, `def.footprint`) throws. Breaks AGENTS.md Security #5. Use `Object.hasOwn`.
2. **Import validation is shallow.** `validateCityState` checks only the top-level shape, `tiles.length`, and four resource numbers. It does not check: NaN/Infinity, per-tile fields, building coordinates/bounds/overlap, `level`, `status`, `rotation`, ledger entries, `processedEventKeys` item types, `unlockedGridSize` range (any number accepted), or `rulesVersion` compatibility. It ends with `as CityState` (unsafe cast, `economy.ts` ~line 837). A hand-edited save can grant balances, since resources are only checked for `>= 0`. Client-side this cannot be fixed fully (see item 4); it must be mirrored in NestJS.
3. **Silent fallbacks in debits and rewards.** `demolishBuilding` uses `applyResourceDelta(...) ?? state.resources`, so a failed delta is swallowed. `ingestContributions` does `if (!nextRes) continue;`: the event is neither rewarded, nor marked processed, nor reported in `details`. `withLevelCheck` skips a level reward on `!updated`. Violates Code Quality #5.
4. **Client-authoritative economy.** All balances, rewards, and the ledger are computed in the browser and saved to `localStorage`. Any user can edit `devtown.city_state.v1` or call the store. This is expected for the demo preview, but it conflicts with the server-authoritative target and is the largest gap to the API contract (section 5). Demo mode is labeled in the UI (`HudModals`: "Demo Mode"), which satisfies "never present demo data as real".

### P2

5. **Hardcoded economy values outside `definitions.ts`** (Code Quality #2, GAME_ECONOMY):
   - Demolish refund: `0.5` materials, `0.4` coins (`economy.ts` demolishBuilding). Ledger reason text says "50% materials refund"; coin refund is 40% and appears in no doc (`GAME_ECONOMY.md` has no refund rule).
   - Ledger cap `slice(0, 120)` in `appendTransaction`.
   - Happiness base `42`, power penalty `-20` / `x2` / `0.85`, roads bonus `>= 8` -> `+4`, in `computeCityMetrics`.
   - Defaults `12` for `unlockedGridSize`, `'my-town'`, `'Developer'` in `validateCityState`; `7.5` camera center in `DevTownScene`.
   - UI strings repeat rules: `BuildToolbar` "50% materials refund", `HudModals` "Full Island Unlocked (16x16)".
6. **Ledger truncation weakens auditability.** `appendTransaction` keeps 120 entries. Idempotency is kept in `processedEventKeys`, so dedup still works, but ledger history is lost and `processedEventKeys` grows without bound (stored whole in localStorage).
7. **Non-idempotent game-action keys.** Demolish key is `demolish_${id}_${nowMs}`; it contains time, so a replay produces a new key. Fine locally, wrong for the server contract, where retries must be safe.
8. **Time and randomness inside rules paths.** `createStarterCityState`, `createNeighborTowns`, and `validateCityState` call `Date.now()` / `new Date()`. Rule functions that take `nowMs` are deterministic. These three are not. Pass `nowMs` in.
9. **Boundary leaks.**
   - `store` imports `game/sound` (store -> rendering-layer module; audio side effects inside actions).
   - `components/BuildToolbar` and `BuildingInspector` import `game/pixelArt`, which imports Phaser. React HUD depends on the Phaser module.
   - `HudModals` imports `demoContributionProvider` directly, skipping the store. Only the count is read, but it ties the HUD to the concrete demo class.
   - `store` imports concrete `localCityRepository` and `demoContributionProvider` singletons. Providers cannot be swapped without editing the store. The interfaces exist in `contracts` but are not injected.
10. **Docs drift.** `ARCHITECTURE.md` names Phaser 3, `progression.ts`, separate modal files and `GitHubApiAdapterContract`, none of which match the code (section 2).
11. **`strict` not enabled** (`tsconfig.json`). Unsafe/untyped code can hide. Cast inventory below is therefore a lower bound.

### P3

12. Unsafe or loose casts found: `economy.ts` ~785 `raw as Partial<CityState>`, ~837 `as CityState`; `sound.ts:16` `window as unknown as {...}`; `DevTownScene.ts:148` `as typeof this.keys`. No `any` and no `@ts-` suppressions found.
13. `store.pushToast` uses `setTimeout` with no cleanup (harmless in a singleton store; leaks only under tests/HMR). `soundFx` uses un-cancelled `setTimeout` chains.
14. `LocalCityRepository.save/clear` swallow storage errors silently ("UI remains functional in-memory"); the player is never told the save failed. `load` returns `null` on corrupt data, so a corrupt save silently becomes a fresh starter city (the old data is then overwritten on the next save). This is a data-loss path: sprint rule says never erase a player's city without confirmation.
15. `DevTownScene` rebuilds all sprites when the city key changes (`rebuildWorld`, destroys and recreates). Cleanup of sprites is present (`clearWorldSprites`). Performance, not a leak. Input listeners (`input.on`) are registered once in `create`; scene lifetime equals game lifetime and `game.destroy(true)` is called on unmount, so no leak found.
16. `Math.random` in scene (particles, citizen picks) is cosmetic and outside rules. Acceptable. Store uses it only for toast/camera nonce ids.
17. Dead/unused: `express`, `dotenv`, `@google/genai` dependencies and `.env.example` `GEMINI_API_KEY` are unused by `src/`. AGENTS.md Architecture #4 forbids generative AI in gameplay; none is used, but the dependency and env key invite it. `vite.config.ts` has no `define` exposing the key (no leak found).

## 4. Duplicate-logic check (Phaser vs React)

- Placement validity: React toolbar and Phaser both call `validateFootprintPlacement` / `hasEnoughResources` from `game-rules`. No re-implementation found.
- Cost display strings are formatted separately in `BuildToolbar`, `BuildingInspector`, `HudModals` (same M/C/R formatting repeated three times). Presentation duplication only; candidate for one helper.
- No economy math found in `src/game` or `src/components`.

## 5. Interfaces mapped to future API contract

| API route (`API_CONTRACT.md`) | Current store action -> rule fn |
|---|---|
| `GET /city` | `loadInitialCity` -> `CityRepository.load` |
| `POST /contributions/sync` | `syncDemoBatch` -> `ContributionProvider.fetchBatch` + `ingestContributions` |
| `POST /city/buildings` | `performBuild` -> `placeBuilding` |
| `PATCH /city/buildings/:id/move` | `handleTileClick` (relocate) -> `relocateBuilding` |
| `PATCH .../rotate` | `performRotate` -> `rotateBuilding` |
| `POST .../upgrade` | `performUpgrade` -> `upgradeBuilding` |
| `DELETE /city/buildings/:id` | `performDemolish` -> `demolishBuilding` |
| `POST /city/expand` | `performExpandTerritory` -> `expandTerritory` |
| `GET /towns/:slug` | `visitNeighbor` -> `createNeighborTowns` (generated locally) |
| `GET /ledger` | `city.ledger` (capped at 120, no pagination) |

Gaps: the store has no async repository/provider calls except sync; `CityRepository` is `load/save/clear` of a whole `CityState`, whereas the API is command-based. Rule functions already return `RuleResult` and take `nowMs`, so they can move to NestJS with a thin command layer. Needs: stable command ids for idempotency, `rulesVersion` checks, the refund constants moved to `definitions.ts`, and `Date.now()` removed from the three factory/validate paths.

## 6. Decisions recorded

1. Keep the current layering. It matches `AGENTS.md`; defects are leaks, not a wrong design.
2. Treat demo/localStorage as a preview, not a trust boundary. Server enforcement is the real fix for items 2 and 4.
3. Fix order proposed for later tickets (not started here): items 1, 3, 14 first (data safety); then 5, 7, 8 (rules purity and constants); then 9 (inject provider/repository, move `pixelArt` helpers that React needs out of the Phaser module); then 10, 11, 17 (docs, `strict`, unused deps).

## 7. Limitations

- Static read of source plus greps. Runtime behavior (e.g. item 1 crash, item 14 data loss) was not reproduced in a browser or test run here; item 1's `in` semantics were confirmed with node only.
- `dt002.repro.test.ts` (from DT-002) exists in `src/game-rules` and was not reviewed.
- The folder is not a git repository, so branch/commit rules cannot be followed.
- Line numbers are approximate and will drift.

## Classification of remaining items (2026-12-24)

| Item | Severity | Disposition | Owner ticket |
|---|---|---|---|
| 3 Silent fallbacks in debits and rewards | High (ledger integrity) | Deferred. Not exploitable in the demo beyond what the client-authoritative economy already allows. The ledger rewrite replaces these paths with typed results. | DT-302 |
| 5 Hardcoded economy constants outside `definitions.ts` | Medium | Deferred. Moves into the versioned catalog. | DT-301 |
| 6 Ledger truncation and unbounded `processedEventKeys` | Medium | Deferred. Server ledger is append-only; local ledger gets bounded compaction with retained keys. | DT-302, DT-405 |
| 7 Time-based demolish idempotency key | Medium (server contract) | Deferred. Commands carry client-generated idempotency keys. | DT-303, DT-404 |
| 8 `Date.now()` in factory and validator | Low | Deferred. `nowMs` injected with the catalog work. | DT-101, DT-301 |
| 9 Boundary leaks (store imports providers and `game/sound`; HUD imports `game/pixelArt`) | Medium | Deferred. Provider and repository injection with the server provider split. | DT-301, DT-406 |
| 17 Unused dependencies and `GEMINI_API_KEY` | Low | **Resolved.** D-19. | DT-006 |
