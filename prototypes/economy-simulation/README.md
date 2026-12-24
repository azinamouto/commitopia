# Economy Simulation Prototype

Isolated, deterministic simulation of the Commitopia economy. Not wired into the game. It adds no dependency and no package script.

## Run

From the repository root. This workspace has no `node_modules/.bin`, so the commands call `tsx` directly. `npx tsx` works where `.bin` exists.

```
# tests (about 100 s)
node node_modules/tsx/dist/cli.mjs --test prototypes/economy-simulation/tests/baseline-drift.test.ts prototypes/economy-simulation/tests/config-ledger.test.ts prototypes/economy-simulation/tests/contributions.test.ts prototypes/economy-simulation/tests/city-player.test.ts prototypes/economy-simulation/tests/simulation.test.ts

# regenerate docs/economy/results/*.json and docs/economy/SIMULATION_RESULTS.md (about 2 min)
node node_modules/tsx/dist/cli.mjs prototypes/economy-simulation/src/run.ts
```

Output is deterministic: the same code gives byte-identical files. Seeds are fixed in `src/run.ts`.

## Layout

| Path | Role |
|---|---|
| `src/types.ts`, `src/bundle.ts`, `src/rng.ts` | types, integer resource math, seeded PRNG (mulberry32) |
| `src/config/baseline.ts` | snapshot of production rules 1.0.0 |
| `src/config/proposed.ts` | proposed economy. Every value is a tunable |
| `src/config/validate.ts` | catalog and config validator |
| `src/ledger.ts` | idempotent ledger, reconcile |
| `src/contributions.ts` | daily tiers, caps, consumed capped events, window, derived bonus |
| `src/city.ts` | grid, roads, coverage, population, happiness, productivity, dividend |
| `src/player.ts` | build, upgrade, demolish, expand, civic, levels, XP policy |
| `src/bot.ts` | deterministic cost-efficiency player |
| `src/profiles.ts` | casual, regular, high, zero and adversary event feeds (duplicates, late events, replays, vacations) |
| `src/simulate.ts`, `src/team.ts`, `src/exploits.ts`, `src/analysis.ts` | runners and analysis |
| `src/run.ts`, `src/report.ts` | writes results into `docs/economy/` |
| `tests/` | 50 tests |

## Change a value and see the effect

Edit `src/config/proposed.ts`, then run the tests. The pacing, inflation, exploit and fairness tests state the targets in `docs/economy/INTEGRATION_PLAN.md` section 7. Then regenerate the results.

## Model assumptions (short)

1. The player is a bot that buys the best utility per cost. Utility weights are fixed constants shared by both configs, so differences come from the rules.
2. Roads sit on a lattice (every 4th row and column) so buildings cannot block road growth.
3. Terrain, river, unlock bounds and Town Hall position come from `worldFactory.ts`. Bridges are never built.
4. Days are integers. Construction time is ignored.
5. Value weights are for reporting only.

Full list: `docs/economy/BALANCE_FINDINGS.md`, section Limitations.

## Production touch points

Only `tests/baseline-drift.test.ts` imports from `src/`, read-only, to prove the baseline snapshot still matches production. If production rules change, that test fails and tells you what moved.
