# DevTown

**Every contribution builds something.**

DevTown is a browser-based isometric pixel-art city-building game powered by software development activity. Eligible commits, pull requests, reviews, resolved issues, releases, and consistent active days earn resources to construct, upgrade, and expand your town.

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

Real GitHub OAuth, server-side token storage, PostgreSQL persistence, and scheduled synchronization require the NestJS backend and GitHub OAuth credentials. In this preview, DevTown uses:

- **`DemoContributionProvider`** — explicitly labeled deterministic demo contribution batches (never presented as real GitHub data).
- **`LocalCityRepository`** — browser `localStorage` persistence with schema validation and JSON export/import.

## Setup and scripts

Requires Node >= 22 (`.nvmrc`). There is no `package-lock.json` (only `bun.lock`). A plain `npm install` fails with ERESOLVE (root `esbuild@^0.25` vs the `vite` peer range), so use:

```
npm install --legacy-peer-deps
```

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on port 3000 (`http://localhost:3000`) |
| `npm run build` | Production build to `dist/` (warns: single JS chunk > 500 kB) |
| `npm run lint` / `npm run typecheck` | `tsc --noEmit` (same command; tsconfig is not `strict`) |
| `npm test` | `tsx --test src/game-rules/gameRules.test.ts` (16 tests) |
| `npm run check` | lint, then test, then build |

`src/game-rules/dt002.repro.test.ts` is not in `npm test`: R11 fails on purpose until the economy owner rules on it.
`npm run clean` uses `rm -rf` and does not work in plain PowerShell.

## CI

`.github/workflows/ci.yml` runs `npm install --legacy-peer-deps`, `npm run lint`, `npm test`, `npm run build` on pull requests and pushes to `main`. It has never run: the workspace is not a git repository yet. Its `cache: npm` setting needs a lockfile, so the first run may fail.

## Not implemented

NestJS, PostgreSQL and live GitHub OAuth do not exist. The store holds authoritative state in the browser. No Prettier, ESLint or E2E (Playwright) tooling is installed. Known open defects: see `docs/ARCHITECTURE_AUDIT.md` and the DT-004 record in `docs/DEVTOWN_SPRINT_0_TO_7.md`.
## Documentation

See `/AGENTS.md` and `/docs/` for full product, architecture, economy, security, database, API, and roadmap specifications.
