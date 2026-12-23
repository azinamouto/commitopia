# Commitopia Architecture

## System Overview

Commitopia follows a modular monolith design with strict separation between rendering, pure game rules, data contracts, persistence providers, and UI presentation.

## Executable Adaptation in AI Studio

In this preview environment, the repository runs as a single Vite + React + TypeScript application. Every logical package boundary from the target `pnpm` + Turborepo monorepo is preserved under `src/`:

- `src/contracts/` — Shared TypeScript types for world state, economy, ledger, contributions, achievements, and service interfaces.
- `src/game-rules/` — Pure deterministic functions (`iso.ts`, `definitions.ts`, `placement.ts`, `economy.ts` (also holds progression), `worldFactory.ts`). Zero React, Phaser, or DOM dependencies.
- `src/game/` — Phaser 4 engine integration: `pixelArt.ts` procedural isometric sprite atlas generator, `CommitopiaScene.ts` rendering/input/camera/citizens, and `sound.ts` procedural Web Audio synthesizer.
- `src/services/` — `ContributionProvider` (`DemoContributionProvider` active in preview, no `GitHubApiAdapterContract` exists in code yet) and `CityRepository` (`LocalCityRepository` using validated `localStorage`; `load()` returns `empty`, `ok`, `corrupt` or `storage_unavailable`, and `save`/`clear` return typed failures).
- `src/store/` — Zustand store (`useGameStore.ts`) connecting pure rules, repository persistence, notifications, and React HUD state.
- `src/components/` — Focused HUD panels (`TitleOverlay`, `TopResourceBar`, `BuildToolbar`, `BuildingInspector`, `HudModals` (sync, stats, neighbors and settings modals in one file), `SaveDialogs` (import confirmation, corrupt-save recovery, storage-failure banner), `ToastStack`).

## State Authority Flow

1. User action originates in Phaser canvas (tile click) or React HUD (sync, upgrade, demolish).
2. Store delegates validation and state mutation to pure functions in `src/game-rules/`.
3. Pure rule functions return either a new immutable snapshot + transaction ledger entries or a typed rejection reason.
4. Store commits validated state, persists via `CityRepository`, and emits discrete UI updates.
5. Phaser scene receives the committed world state via callback subscription and updates sprites/particles smoothly without owning balances or rewards.
