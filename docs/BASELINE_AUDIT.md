# DevTown Baseline Audit (DT-001)

Last updated: 2026-12-24 (Sprint 0 Phase 6). Only measured facts. "Initial" rows are the first audit, before remediation. "Now" rows were re-run in Phase 6 unless a note says otherwise.

## Environment
- Windows, PowerShell, Node v22.16.0, npm 10.9.2, git 2.55.0. `.nvmrc` pins Node; `package.json` `engines.node` is `>=22`.
- Initial: not a git repository, no `package-lock.json`, `bun.lock` present, `node_modules/` absent.
- Now: git repository on branch `main`, initial commit `b446686`, no remote. One lockfile: `package-lock.json` (`bun.lock` removed in the tooling step).

## Setup
| When | Command | Result |
|---|---|---|
| Initial | `npm install --no-package-lock` | FAILED, ERESOLVE: root `esbuild@^0.25.0` vs the peer range of `vite@8` (`^0.27.0 \|\| ^0.28.0`). |
| Initial | `npm install --no-package-lock --legacy-peer-deps` | OK, 180 packages. Workaround only. |
| Tooling step | pinned `esbuild ^0.28.0`, plain `npm install` | OK, no ERESOLVE, no `--legacy-peer-deps`. |
| Tooling step | delete `node_modules`, `npm ci` | OK, 178 packages, 0 vulnerabilities. Only a `node-domexception` deprecation warning. (Reported by the tooling step; the CI step reran it in workflow order with exit 0.) |

Reproducible setup now: `npm ci` (or `npm install`), no extra flags.

## Commands now (Phase 6 run)
| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0, no output. `tsconfig.json` has `"strict": true`. |
| `npm test` | 38 tests, 38 pass, 0 fail (`# tests 38`, `# pass 38`, `# fail 0`). |
| `npx tsx --test src/game-rules/dt002.repro.test.ts` | 3 tests, 3 pass (R10, R11, R12). Not part of `npm test`. |
| `npm run build` | exit 0, built in 1.15 s. JS 1,888.31 kB (gzip 514.43 kB). Warning: chunk > 500 kB. |
| `npm run test:e2e` | 10 of 10 pass in Chromium (1.0 m). See `docs/GAMEPLAY_REPRO.md`. |

Warnings that remain: single JS chunk > 500 kB; `vite.config.ts:22` uses `__dirname`, which `configLoader: 'native'` does not support (harmless today).

## Start commands
- Dev server: `npm run dev` (Vite, port 3000, `--host=0.0.0.0`). In Phase 6 this exact command was not run again. The Playwright config starts `npx vite --port 3100 --strictPort --host 127.0.0.1` with `VITE_E2E=true`, and the app loaded and played in real Chromium in all 10 scenarios. `npm run dev` itself returned HTTP 200 on port 3000 in the Phase DT-006 run recorded in the thread file.
- Production build: `npm run build`, output in `dist/`. Preview: `npm run preview`.
- `npm run clean` uses `rm -rf` and does not work in plain PowerShell. Not run.

## Test inventory (38 unit tests plus 3 repro tests plus 10 browser tests)
| File | Tests | Covers |
|---|---|---|
| `src/game-rules/gameRules.test.ts` | 19 | 7 original rule tests; 9 `regression DT-004 R1..R9` validator tests; 3 `R11` capped-event tests |
| `src/services/cityRepository.test.ts` | 8 | load results (empty/ok/corrupt/storage_unavailable), backup, quota and write failures |
| `src/store/persistence.store.test.ts` | 8 | recovery flow, staged import, cancel, confirm, quota banner and retry |
| `src/store/persistence.recovery.test.ts` | 3 | backup failure, new-town guard, import during recovery |
| `src/game-rules/dt002.repro.test.ts` | 3 | R10 same key twice, R11 approved ruling, R12 out-of-range placement (outside `npm test`) |
| `e2e/gameplay.spec.ts` | 10 | S01 to S10, real Chromium |

Not tested: `src/game` (Phaser scene) beyond what the E2E scenarios touch, and `src/components` beyond E2E. No unit tests for React components.

## Source layout
Initial line counts were taken before remediation and are not repeated here, because they drifted. Current modules:
- `src/contracts/`, `src/game-rules/` (definitions, economy, iso, placement, worldFactory), `src/game/` (DevTownScene, pixelArt, sound), `src/services/` (cityRepository, demoContributionProvider, `testSupport/fakeStorage.ts`), `src/store/useGameStore.ts`, `src/components/` (incl. new `SaveDialogs.tsx`), `src/App.tsx`, `src/main.tsx`, `src/index.css`.
- Other: `prisma/schema.prisma` (blueprint only), `e2e/`, `scripts/perf-baseline.mjs`, `playwright.config.ts`, `.github/workflows/ci.yml`.
- Not game code, added by other Sprint 0 work and not wired into the game: `assets/next/` (candidate art), `tools/asset-pipeline/`, `prototypes/` (art preview, backend contracts, economy simulation), `docs/art/`, `docs/backend/`, `docs/economy/`.
- `src/assets/` does not exist, though `vite.config.ts` copies it if present.

## Feature status
| Reported feature | Status | Evidence |
|---|---|---|
| Starter city, HUD | Implemented | E2E S01 |
| Pan / zoom / keyboard / recenter | Implemented | E2E S02 |
| Placement valid / invalid | Implemented | E2E S03, rules test |
| Upgrade, rotate, relocate, demolish | Implemented | E2E S04, rules test |
| Demo contribution sync + dedup | Implemented, **demo only** | E2E S05; text in provider says "Simulated demo contribution batch" |
| Territory expansion | Implemented | E2E S06 |
| Browser persistence | Implemented (`localStorage`) | E2E S07, `cityRepository.test.ts` |
| Export / import | Implemented, import needs confirmation | E2E S08, `persistence.store.test.ts` |
| Day / dusk | Implemented | E2E S09 |
| Showcase towns | Implemented as **generated, local, read-only** towns | E2E S10 |
| Corrupt-save recovery, storage-failure banner | Implemented | Node tests with fake storage only. Not in the browser. |
| Real GitHub OAuth, NestJS API, PostgreSQL | **Missing** | Only `prisma/schema.prisma` blueprint and design docs |
| Citizens, sound | Present in code | Not individually tested. Sound is Web Audio synthesis (`src/game/sound.ts`). |

## Code facts
- `Math.random()` is used in `src/game/DevTownScene.ts` (particles, citizen pick) and `src/store/useGameStore.ts` (toast and camera nonce ids). Not in `src/game-rules`. `Date.now()` is still used in the starter-city, neighbor-town and validator paths (ARCHITECTURE_AUDIT item 8, open).
- `@google/genai`, `express`, `dotenv` remain in `dependencies` and are not imported under `src/`. `.env.example` holds placeholders only (the only env file tracked by git; `.env*` is ignored).
- No OAuth code or `fetch(` calls in `src/`.
- `git ls-files` matched no `.env` (except `.env.example`), key or secret files.

## Known gaps
- No NestJS API, PostgreSQL or live GitHub OAuth. Economy is client-authoritative in this preview.
- Only Chromium was run. No Firefox or WebKit.
- Performance was measured on a dev machine, not the low-spec target. See `docs/PERFORMANCE_BASELINE.md`.
- Remote CI has not run (no remote).
