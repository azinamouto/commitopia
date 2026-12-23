# Commitopia Coding Standards

- TypeScript strict mode (`strict: true` target); no `any`, no silent catches, no suppressed errors.
- Pure functions for all deterministic game rules in `src/game-rules/`.
- Centralized constants and versioned building/reward definitions in `src/game-rules/definitions.ts`.
- Descriptive domain identifiers (`placedBuildings`, `unlockedGridSize`, `contributionLedger`).
- Separate rendering (`src/game/`) from business logic (`src/game-rules/`) and UI (`src/components/`).
- Validate external/imported payloads before mutating state.
- Comments explain invariants and non-obvious coordinate math rather than restating code.
