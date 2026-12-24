# Commitopia Economy Workstream (Sprint 3 foundation)

Status: proposal and prototype. Sprint 3 is not complete. Final integration depends on the Sprint 0 to 2 gates.

| File | Content |
|---|---|
| `ECONOMY_PROPOSAL.md` | Proposed economy: formulas, recommended values, config rules |
| `BALANCE_FINDINGS.md` | Bottlenecks, inflation, exploits, unfair incentives, doc/code mismatches, limitations |
| `INTEGRATION_PLAN.md` | How and when the proposal moves into `src/game-rules`, save compatibility, test plan, open decisions |
| `SIMULATION_RESULTS.md` | Generated tables. Do not edit by hand |
| `results/*.json` | Raw simulation output (profiles, time series, exploits, team, analysis) |

Code and tests: `prototypes/economy-simulation/` (see its `README.md`).

Scope rule followed: only `docs/economy/` and `prototypes/economy-simulation/` were written. Production rules, dependencies, database schema and shared config are untouched. The only link from the prototype to production is a read-only import in `tests/baseline-drift.test.ts`.

Honest status of what is and is not done:

| Done | Not done |
|---|---|
| Deterministic simulation of 3 legit and 5 other profiles, baseline vs proposal | Real GitHub data (none exists yet) |
| Consumed-capped-event rule implemented and tested | Production code changes |
| Exploit scorecard X1 to X7 | Server (NestJS, PostgreSQL) behavior |
| Team economy rules and scenarios | Team roles, API, UI (Sprint 6) |
| 50 passing tests | Playtesting with people |
