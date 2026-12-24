# Commitopia

**Every contribution builds something.**

Commitopia is a browser-based isometric pixel-art city-building game powered by software development activity. Eligible commits, pull requests, reviews, resolved issues, releases, and consistent active days earn resources to construct, upgrade, and expand your town.

Built with React, TypeScript, Vite, Phaser 4 (`phaser ^4.3.0`), Tailwind CSS, and Zustand. Prepared for NestJS + PostgreSQL + Prisma + GitHub OAuth/GraphQL backend integration.

## Architectural Note (AI Studio Preview)

AI Studio runs a single Vite + React application at the repository root rather than a `pnpm` + Turborepo monorepo with a running PostgreSQL/NestJS server. Module boundaries mirror the target monorepo directly inside `src/`:

| Target Monorepo Package | Current Location | Purpose |
|---|---|---|
| `packages/contracts` | `src/contracts/` | Shared domain & API interfaces |
| `packages/game-rules` | `src/game-rules/` | Pure deterministic rules, economy, iso math & tests |
| `packages/game` | `src/game/` | Phaser 4 renderer, pixel-art assets, camera, citizens |
| `apps/api` (interfaces) | `src/services/` | Provider & repository interfaces + clearly labeled Demo mode |
| `packages/database` | `prisma/schema.prisma` | Normalized PostgreSQL + Prisma schema blueprint |
| `apps/web` | `src/components/`, `src/store/` | React + Tailwind HUD & Zustand state |

### Demo Mode Disclosure

Real GitHub OAuth, server-side token storage, PostgreSQL persistence, and scheduled synchronization require the NestJS backend and GitHub OAuth credentials. In this preview, Commitopia uses:

- **`DemoContributionProvider`** — explicitly labeled deterministic demo contribution batches (never presented as real GitHub data).
- **`LocalCityRepository`** — browser `localStorage` persistence with schema validation and JSON export/import.

## Setup and scripts

Requires Node >= 22 (`.nvmrc`). The only lockfile is `package-lock.json`. No extra flags are needed:

```
npm ci
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on `127.0.0.1:3000` |
| `npm run build` | Production build to `dist/` (warns: single JS chunk > 500 kB) |
| `npm run lint` / `npm run typecheck` | `tsc --noEmit`. `tsconfig.json` has `strict: true` |
| `npm test` | 42 unit tests: game rules, `LocalCityRepository`, store persistence and recovery |
| `npm run test:e2e` | 15 Playwright scenarios in Chromium (S01-S10 gameplay, P01-P05 persistence) on port 3100 (first run: `npx playwright install chromium`) |
| `npm run check` | typecheck, unit tests, build (does not run E2E) |

`src/game-rules/dt002.repro.test.ts` (3 tests) is not in `npm test`. Run it with `npx tsx --test src/game-rules/dt002.repro.test.ts`.
`npm run clean` uses `rm -rf` and does not work in plain PowerShell.
The E2E run sets `VITE_E2E=true`, which exposes a test-only tile-geometry bridge (`window.__COMMITOPIA_E2E__`). Production builds do not contain it.

## Saves

Progress is stored in `localStorage` under `commitopia.city_state.v1`. Import asks for confirmation before it replaces your town. Saves from the DevTown era (`devtown.city_state.v1`) are copied to the new key on first load; the old copy is kept. A damaged save is never reset silently: the app copies it to `commitopia.city_state.v1.corrupt_backup.<timestamp>`, pauses autosave, and offers download, import or a new town. Storage failures show an error and a "Retry save" banner. The recovery, migration and storage-failure flows are tested in node and in Chromium (`e2e/persistence.spec.ts`).

## CI

`.github/workflows/ci.yml` runs `npm ci`, typecheck, `npm test`, `npm run build`, Playwright browser install and `npm run test:e2e`. Every command was run locally in that order. CI results are recorded in `docs/DECISION_LOG.md` and the ticket thread only after a real run on GitHub. `actionlint` was not available, so only YAML syntax was checked.

## Status and limits

- Demo mode only. NestJS, PostgreSQL and live GitHub OAuth do not exist. The store holds authoritative state in the browser, so the economy can be edited by the player.
- Asset licenses and authorship are not confirmed: see `docs/ASSET_PROVENANCE.md`. There is no `LICENSE` file.
- Sprint 0 performance gate is not met: the baseline in `docs/PERFORMANCE_BASELINE.md` is from a dev machine, not the low-spec target.
- E2E runs in Chromium only.
- Open defects and risks: `docs/ARCHITECTURE_AUDIT.md`, `docs/ISSUE_TEST_MATRIX.md`, `docs/DECISION_LOG.md`.

## Documentation

See `/AGENTS.md` and `/docs/`. Sprint 0 evidence: `docs/BASELINE_AUDIT.md`, `docs/GAMEPLAY_REPRO.md`, `docs/PERFORMANCE_BASELINE.md`, `docs/DEVTOWN_SPRINT_0_TO_7.md` (task thread). Product, architecture, economy, security, database, API and roadmap specifications are in the other files under `/docs/`.