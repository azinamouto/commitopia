# Integration Plan: Economy Proposal into Production

Status: PLAN ONLY. Sprint 3 is not complete and this work does not claim it. Integration starts only after the earlier gates pass.

## 1. Preconditions (gates this plan waits for)

| Gate | Why the economy needs it |
|---|---|
| Sprint 0 gate (audited demo, CI green) | The `validateCityState` defects D1 to D4 in `GAMEPLAY_REPRO.md` must be fixed first. Imported saves are an economy attack path. |
| Sprint 1 gate (terrain, placement, expansion, saves) | Placement and expansion rules must be final. The simulation copies the river layout and unlock bounds from `worldFactory.ts`. |
| Sprint 2 gate (assets, HUD) | The inspector must be able to explain connectivity, coverage and dividends (DT-304 acceptance). |
| TypeScript strictness (AGENTS.md Code Quality Rule 1) | New rules code must be strict. The prototype already compiles under `--strict`. |

Nothing in this plan changes behavior before those gates. Each step below is a separate, reviewable change.

## 2. What moves where

| Prototype file | Production destination | Notes |
|---|---|---|
| `src/config/proposed.ts` | `src/game-rules/definitions.ts` | New `GAME_RULES_VERSION` (suggest `1.1.0`). Keep v1.0.0 definitions loadable by version for old saves. |
| `src/config/validate.ts` | `src/game-rules/validateCatalog.ts` | DT-301 acceptance: "catalog validators reject bad entries". Run in tests and at startup. |
| `src/contributions.ts` | `src/game-rules/contributions.ts` | Replaces the body of `ingestContributions`. Same function boundary, same result shape. |
| `src/ledger.ts` | `src/game-rules/ledger.ts` and later the NestJS ledger service | Replaces the 120-entry cap (M3). Server version uses one DB transaction per call. |
| `src/city.ts#computeMetrics`, `dailyDividend` | `src/game-rules/economy.ts` | Replaces `computeCityMetrics`. Keep the old return fields. Add the new ones. |
| `src/player.ts` rules (`upgradeCost`, level gates, XP policy, civic) | `src/game-rules/economy.ts` | Counters for first-time XP become part of `CityState`. |
| `src/team.ts` | Sprint 6 (DT-603/604) | Only the rules. The roles and the API are Sprint 6 work. |
| `src/bot.ts`, `src/profiles.ts`, `src/simulate.ts`, `src/exploits.ts`, `tests/` | stay in `prototypes/` or move to `src/game-rules/__sim__/` | They become the DT-308 regression suite. |

The prototype uses its own types, so the move is a port, not a copy. The drift test already shows how to compare against production: `tests/baseline-drift.test.ts` proves that the prototype baseline reproduces production `ingestContributions`, `getUpgradeCost` and the full catalog.

## 3. Steps

Each step ships with tests and leaves `npm run check` green.

| Step | Ticket | Change | Exit test |
|---|---|---|---|
| 1 | DT-301 | Port the config types and `validateConfig`. Fold the proposed catalog values into `definitions.ts` behind a version constant. Add jobs. Do not change any rule yet. | Validator rejects the 16 bad-entry cases. Existing 1.0.0 tests still pass. |
| 2 | DT-302 | Port the ledger: unique key, no negative balance, reconcile. Stop trimming at 120 entries (archive instead). Fix the demolish key (M4). | Replay no-op, failed spend leaves state, fuzz reconcile. |
| 3 | DT-302 | Port `ingest` rules: tiers, consumed capped keys, 14-day window, 1-day future skew, derived bonus, minimum day value. Provider stops sending `active_day_bonus`. | The contribution test file and the production parity test pass. |
| 4 | DT-303 | Build and upgrade XP once per type and level. Upgrade gates by city level. Max building level 5. | X1 exploit test: XP from 400 build/demolish loops at most 30. |
| 5 | DT-304 | Port the coverage metrics: connectivity, service radius, power, jobs. Inspector shows each term. | Bounds fuzz test. Removing a road changes capacity predictably. |
| 6 | DT-304, DT-306 | Daily dividend with caps and 14-day catch-up. Idempotent key per day. Levels 8 to 10 and level table. Civic projects. | Dividend share under 50% for casual, pacing test. |
| 7 | DT-306 | Onboarding: the guided first builds must reach level 2 (81 XP available, 75 needed). | Zero-activity test: level 2 by day 5. |
| 8 | DT-308 | Move the profile simulations into the regression suite. Record the final tuning values. | All pacing, inflation and exploit tests green. |
| 9 | Sprint 6 | Team treasury, donations, ship-week. | Conservation and bounded-bonus tests. |

## 4. Save compatibility

| Case | Handling |
|---|---|
| Existing v1.0.0 save | Loads with its `rulesVersion`. A migration function adds the new fields with safe defaults: first-time XP counters set from the buildings present, `civicBuilt` 0, `lastDividendDay` set to the load day (no back pay). |
| Level on old save | Derived from XP with the new table. If it would fall, keep the old level. **Never remove earned buildings or levels** (DT-306). |
| Buildings above the new unlock level | Stay. Rules gate new placement only. |
| Upgrade levels above 3 | New. Old saves start with all buildings at their current level. |
| Old ledger | Imported as an opening-balance entry. It cannot be reconciled retroactively because only 120 entries were kept (M3). |
| Imported JSON | Never trusted for balances, XP, counters or keys (SECURITY.md, DT-406). |

## 5. API and database impact (no changes made)

| Area | Impact | Where to decide |
|---|---|---|
| `POST /contributions/sync` | `dayKey` is server-derived. The request carries provider event ids, not days. Response adds status `expired` and `rejected_type`. | `API_CONTRACT.md`, DT-401 |
| Ledger table | Needs category (`contribution`, `dividend`, `level_reward`, `refund`, `donation`, ...) and a unique key column. | `DATABASE_SCHEMA.md`, DT-402 |
| Consumed events | A `contribution_events` row per provider event with status `rewarded` or `capped`. Unique on (user, provider event id). This is the approved consumed-key rule. | DT-402, DT-405 |
| Catalog versions | A `catalog_versions` row per rules version, so old cities keep their rules. | DT-402 |
| Dividend job | One idempotent job per city per day (`dividend:<day>`), or settlement on load for the offline game. | DT-404 |
| Counters | First-time XP counters per city per building type and level. | DT-402 |

No schema file was edited. These are inputs for the Sprint 4 design.

## 6. Test plan

| Layer | What | Where |
|---|---|---|
| Unit | caps, tiers, consumed capped keys, window, bonus, ledger, validators, formulas | `prototypes/economy-simulation/tests/` (50 tests today) |
| Parity | prototype baseline equals production on catalog, upgrade cost and ingestion | `tests/baseline-drift.test.ts` |
| Property | 5,000 random ledger operations never go negative. 40 random cities keep every metric bounded and integer. | `tests/config-ledger.test.ts`, `tests/city-player.test.ts` |
| Simulation | determinism, ledger reconcile, pacing targets, inflation bounds, exploit scorecard, team conservation | `tests/simulation.test.ts` |
| Integration (Sprint 4) | same rules against PostgreSQL with concurrent spends and retried syncs | DT-405 |
| E2E (Sprint 7) | real GitHub account earns exactly once | E2E suite in `DEVTOWN_SPRINT_0_TO_7.md` |

How to run the prototype tests today:

```
node node_modules/tsx/dist/cli.mjs --test prototypes/economy-simulation/tests/baseline-drift.test.ts prototypes/economy-simulation/tests/config-ledger.test.ts prototypes/economy-simulation/tests/contributions.test.ts prototypes/economy-simulation/tests/city-player.test.ts prototypes/economy-simulation/tests/simulation.test.ts
```

The full run takes about 100 seconds. Results regenerate with `node node_modules/tsx/dist/cli.mjs prototypes/economy-simulation/src/run.ts`.

## 7. Acceptance targets to adopt in DT-308

| Target | Value from the current proposal |
|---|---|
| Casual developer reaches city level 5 within 180 days, level 7 within 365 | day 70, day 184 |
| Regular developer reaches level 7 within 90 days | day 25 |
| Highly active developer: level 10 not before day 30, not after day 90 | day 38 |
| Passive dividend share of income | casual at most 50%, regular at most 30%, high at most 15% |
| Unspent stock at day 365 | casual at most 60 days of income, regular 90, high 140 |
| High to casual income ratio | at most 12 |
| Capped, duplicate and replayed events earn | exactly 0 |
| Zero-activity account | reaches level 2, loses nothing, earns no contribution reward |

## 8. Risks and open decisions

| # | Risk or decision | Owner |
|---|---|---|
| R1 | Real activity differs from the synthetic profiles. Re-run with anonymized, consented samples before the alpha (Sprint 7). | Economy owner |
| R2 | Endgame sink for highly active players. The 10 civic projects absorb about half. Decide on more sinks (more civic projects, team projects, cosmetic unlocks) before alpha. | Product |
| R3 | Dividend needs a settlement time. UTC midnight is assumed. Time zones are a product decision. | Product |
| R4 | The provider must emit stable event ids and the server must derive the day. Without it X5 to X7 reopen. | GitHub integration (Sprint 5) |
| R5 | Removing the client `active_day_bonus` event changes the demo provider. Demo batches must stop sending it, or the server ignores it (rejected_type). | DT-306 |
| R6 | Value weights are placeholders for reporting. | Economy owner |
| R7 | Whether level rewards remain once real data exists. | Product |
| R8 | Team numbers (ship-week 232 value, donation XP) are alpha guesses. Re-tune in Sprint 6 with real teams. | Economy owner |
| R9 | The prototype does not model decorative building, bridges or construction timers. | DT-303 |
