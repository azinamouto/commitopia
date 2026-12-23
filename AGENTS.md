# Commitopia — Engineering & Agent Rules

Authoritative instruction file for human engineers and coding agents working on **Commitopia** (ALZA.Net IT Solutions).

Read the relevant specification documents under `/docs` before modifying architecture, game economy, persistence, or GitHub integration.

## Specification Index

- `/docs/PRODUCT_SPEC.md` — Product vision, MVP scope, and acceptance criteria
- `/docs/ARCHITECTURE.md` — Module boundaries, AI Studio executable adaptation, and NestJS target migration
- `/docs/GAME_DESIGN.md` — World rules, isometric grid, buildings, citizens, and progression loop
- `/docs/GAME_ECONOMY.md` — Versioned reward tables, caps, diminishing returns, and ledger invariants
- `/docs/UI_GUIDELINES.md` — Pixel-art direction, HUD layout, accessibility, and anti-slop rules
- `/docs/CODING_STANDARDS.md` — TypeScript strictness, naming, pure functions, and error handling
- `/docs/GITHUB_INTEGRATION.md` — Contribution provider interface, OAuth scopes, deduplication, and demo separation
- `/docs/DATABASE_SCHEMA.md` — Normalized relational schema (`prisma/schema.prisma`)
- `/docs/API_CONTRACT.md` — Shared request/response contracts for NestJS migration
- `/docs/SECURITY.md` — Least-privilege auth, server authority, replay protection, and validation
- `/docs/TESTING.md` — Unit, integration, and E2E testing strategy
- `/docs/ROADMAP.md` — Phased delivery plan

## Commands (verified)

- Install: `npm ci` (one lockfile, `package-lock.json`; never use `--legacy-peer-deps` or `--force`).
- Dev: `npm run dev` (port 3000). Build: `npm run build`. Typecheck: `npm run lint` or `npm run typecheck` (`tsconfig.json` is `strict`).
- Unit tests: `npm test` (42 tests: game rules, repository, store persistence). Gate without browser: `npm run check` (typecheck, test, build).
- E2E: `npm run test:e2e` (Playwright, Chromium, port 3100; first run `npx playwright install chromium`). It sets `VITE_E2E=true`, which exposes `window.__COMMITOPIA_E2E__`; never enable that flag in a shipped build.
- CI: `.github/workflows/ci.yml` (npm ci, typecheck, test, build, E2E). Remote: `https://github.com/azinamouto/commitopia`. Claim CI green only after reading the actual Actions run.
- Not available: ESLint, Prettier, Firefox/WebKit E2E, `actionlint`.
- Owner-pending: LICENSE and asset authorship (`docs/ASSET_PROVENANCE.md`), low-spec performance gate (`docs/PERFORMANCE_BASELINE.md`) (remote exists).

## Working rules learned in Sprint 0

- Persistence results are typed (`LocalCityRepository`). Never turn a `corrupt` or failed-save result back into a silent default.
- Imports are staged and need `confirmImport`. Autosave is suspended in `recovery`.
- Capped contribution events are consumed (key stored in `processedEventKeys`) and the forgone value is recorded apart from `rewarded`.
- Record every decision in `docs/DECISION_LOG.md`, every fixed issue in `docs/ISSUE_TEST_MATRIX.md`, and every new asset in `docs/ASSET_PROVENANCE.md` before it ships. Use "UNKNOWN" for unverified licenses.
- Tick a ticket in `docs/DEVTOWN_SPRINT_0_TO_7.md` only with a cited test, command output or screenshot.
- Other processes may write to this repo (`tools/`, `prototypes/`, `docs/backend/`). Do not overwrite files you did not make.

## Architecture Rules

1. **Strict domain separation**:
   - `src/contracts/` — Typed API, domain, and provider interfaces (no React or Phaser imports).
   - `src/game-rules/` — Pure deterministic game economy, isometric math, placement validation, progression, and contribution reward functions (no DOM, React, or Phaser imports).
   - `src/game/` — Phaser 4 scene, procedural pixel-art isometric sprite generator, camera controller, citizen pathing, and animations (renders state; never owns authoritative economy logic).
   - `src/services/` — Typed `ContributionProvider` and `CityRepository` interfaces with explicitly labeled `DemoContributionProvider` and `LocalCityRepository` implementations.
   - `src/store/` — Zustand store coordinating game rules, persistence, and UI state.
   - `src/components/` — Compact React HUD, toolbar, inspector, and modals.
2. **Single responsibility & no circular dependencies**: Dependencies flow inward toward `src/contracts` and `src/game-rules`.
3. **Server-authoritative target**: Production balances, rewards, placement validation, upgrades, unlocks, and ledger entries are designed to move verbatim from `src/game-rules` into the NestJS API.
4. **No generative AI during gameplay**: Never require Gemini API or any LLM for gameplay, rewards, or assets.

## Code Quality Rules

1. Strict TypeScript; avoid `any`, unsafe casting, and suppressed compiler errors.
2. Centralize all economy constants, building definitions, and progression thresholds in `src/game-rules/definitions.ts` with a `GAME_RULES_VERSION`.
3. Never duplicate business logic between Phaser and React.
4. Comments explain constraints, invariants, or non-obvious math—never restate code.
5. Never hide errors behind silent fallbacks; surface invalid actions with explicit feedback.
6. Remove dead code, unused imports, and abandoned implementations.

## Security Rules

1. Never expose OAuth secrets, client secrets, or raw GitHub access tokens in client code.
2. Never invent GitHub activity or present demo data as real GitHub contributions.
3. Prevent duplicate rewards via idempotent `externalEventId` / `eventKey` tracking inside the transaction ledger.
4. Prevent negative resource balances in every debit operation.
5. Validate all imported or external JSON state before applying it.

## Agent Behavior

1. Inspect existing code and `/docs` before changing architecture.
2. Preserve working features and never replace real rule logic with mocks.
3. Report incomplete production integrations (NestJS backend, PostgreSQL, live GitHub OAuth) honestly.
4. Never claim a feature or test passed without executing and verifying it.
