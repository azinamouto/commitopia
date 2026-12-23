# DevTown Baseline Audit (DT-001)

Date: 2026-12-24. Only measured facts. Features not exercised in a browser are marked UNVERIFIED (DT-002 scope).

## Environment
- Windows, PowerShell, Node v22.16.0, npm 10.9.2, git 2.55.0.
- Workspace is NOT a git repository (`git status` -> "fatal: not a git repository"). No branches or commits exist, so feature-branch/commit workflow cannot be used yet.
- `node_modules/` was absent at start. `package-lock.json` absent; `bun.lock` present.

## Setup
| Command | Result |
|---|---|
| `npm install --no-package-lock` | FAILED, ERESOLVE: root `esbuild@^0.25.0` conflicts with optional peer `esbuild@^0.27 \|\| ^0.28` of `vite@8.4.5`. |
| `npm install --no-package-lock --legacy-peer-deps` | OK: added 180 packages, 0 vulnerabilities. |

Reproducible setup on this machine requires `--legacy-peer-deps` (or fixing the esbuild range). No manifest was changed.

## Commands before install (node_modules absent)
- `npm run build` -> FAIL: `'vite' is not recognized`.
- `npm run lint` -> FAIL: `'tsc' is not recognized`.
- `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> PASS (tests need no installed deps): tests 7, pass 7, fail 0.

## Commands after install
| Command | Result |
|---|---|
| `npm run build` (vite build) | OK. vite v8.4.5, 1683 modules transformed, built in 2.01s. Output: `dist/index.html` 1.34 kB, CSS 20.00 kB, JS 1,879.03 kB (gzip 512.00 kB). |
| `npm run lint` (tsc --noEmit) | OK, no output, exit 0. |
| `npx --yes tsx --test src/game-rules/gameRules.test.ts` | OK: tests 7, pass 7, fail 0, cancelled 0, skipped 0. |

Warnings seen in build:
- Chunk larger than 500 kB after minification (single 1,879 kB JS chunk).
- `vite.config.ts:22` uses `__dirname`, unsupported by `configLoader: 'native'`.

`npm run dev` was NOT run in DT-001; start command is documented in package.json only (`vite --port=3000 --host=0.0.0.0`), unverified.

## Test inventory (7 tests, all in `src/game-rules/gameRules.test.ts`, 194 lines)
1. isometric coordinate conversion round-trips
2. placement validates boundaries, locked territory, terrain, collisions
3. building placement debits resources, constructs, prevents negative balance
4. upgrade, relocate, rotate, demolish enforce requirements
5. contribution ingestion dedupes keys, daily caps, diminishing returns
6. territory expansion requires city level and resources
7. persistence validation accepts valid snapshot, rejects tampered data

All tests cover `src/game-rules` only. No tests exist for `src/store`, `src/services`, `src/game`, `src/components`.

## Source layout (lines)
- `src/contracts/index.ts` 263
- `src/game-rules/`: definitions.ts 516, economy.ts 838, iso.ts 83, placement.ts 122, worldFactory.ts 249, index.ts 5, gameRules.test.ts 194
- `src/game/`: DevTownScene.ts 760, pixelArt.ts 1071, sound.ts 78
- `src/services/`: cityRepository.ts 39, demoContributionProvider.ts 279
- `src/store/useGameStore.ts` 435
- `src/components/`: BuildingInspector 185, BuildToolbar 244, GameCanvas 105, HudModals 618, TitleOverlay 99, ToastStack 44, TopResourceBar 183
- `src/App.tsx` 29, `src/main.tsx` 5, `src/index.css` 137
- Other: `prisma/schema.prisma`, `docs/` (12 files), `.aistudio/`, `vite.config.ts`, `tsconfig.json`, `.env.example`
- `src/assets/` does not exist, though `vite.config.ts` copies it if present.

## Tooling
Present: Vite 8, TypeScript (`tsc --noEmit` as `lint`), tsx (devDependency, used by tests via npx), Tailwind 4, `.gitignore`.
Missing: `test` script in package.json, ESLint, Prettier, CI config (no `.github`), git repository, Playwright (named in docs/TESTING.md gates), package-lock.
`npm run clean` uses `rm -rf`, which does not exist in PowerShell.

## Code facts (grep results)
- `tsconfig.json` has no `"strict": true`. Strict mode is not enabled, which conflicts with AGENTS.md "Strict TypeScript".
- `Math.random()` is used in `src/game/DevTownScene.ts` (lines 286-291, 672: particles and citizen pick) and `src/store/useGameStore.ts` (lines 44, 159: toast id, camera nonce). Not in `src/game-rules`.
- Persistence: `src/services/cityRepository.ts` uses browser `localStorage` (labeled preview/demo).
- Demo contributions: `src/services/demoContributionProvider.ts` text says "Simulated demo contribution batch".
- `@google/genai` is in dependencies and `.env.example` defines GEMINI_API_KEY; no `genai`/`GEMINI` reference found under `src/` or `vite.config.ts`. Unused dependency.
- `fetch(` and OAuth code: none found in `src/` (only comments/UI text).

## Known gaps
- No NestJS API, no PostgreSQL, no live GitHub OAuth. Only `prisma/schema.prisma` blueprint and a demo provider exist.
- Gameplay (starter city, pan/zoom, placement, upgrade, demo sync, save/export/import, reload, malformed import) NOT verified in a browser. UNVERIFIED until DT-002.
- Rule-boundary and duplication audit NOT done. Reserved for DT-003.
- Dependency conflict needs `--legacy-peer-deps`.
- No git history.
