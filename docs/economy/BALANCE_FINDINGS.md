# Commitopia Balance Findings

Evidence: `SIMULATION_RESULTS.md` and `results/*.json`, produced by `prototypes/economy-simulation`. "Baseline" is production rules v1.0.0. "Proposed" is `proposed-1.1.0-alpha`. All values are value units (materials 1, coins 1.2, research 2, xp 1.5) unless stated.

Confidence: the numbers are exact for the model, not predictions for real people. The simulated player is a deterministic cost-efficiency bot, and the activity profiles are synthetic (see Limitations). Treat the shape of each finding as reliable and the exact day counts as a starting point for tuning.

## 1. Progression bottlenecks

| # | Finding (baseline) | Evidence | Proposed fix | Result |
|---|---|---|---|---|
| B1 | Population, happiness and productivity have no economic effect. They only feed achievements and the HUD. | `economy.ts` `computeCityMetrics` is read nowhere in `ingestContributions`, `placeBuilding` or `upgradeBuilding` | Dividends and staffing use them (section 3.7, 3.8 of the proposal) | Metrics now drive income, bounded by caps |
| B2 | Developers who mostly commit are starved of coins. Commits pay materials only, and every building costs coins. | Casual: blocked by coins on 340 of 365 days. Regular: 118 days. | Secondary resources on every type, plus the capped dividend | Casual blocked 203 days, regular 173 days (still the scarcest resource, see B6) |
| B3 | A player with zero activity is stuck almost at once. | Zero profile: blocked by materials 364 days, 0.4 value per day. It reaches L2 from build XP (194 XP, farmable, see X1) and then stops | Dividend 17.8 value/day, level 2 at 75 XP | Zero reaches L2 on day 0 and has a playable L1/L2 city. Level 3 needs contributions, by design |
| B4 | Levels end too fast for active players. | High reaches L7 on day 5, regular on day 10. The last baseline level is L7. | XP thresholds rescaled, levels 8 to 10 added | High L7 day 10, L10 day 38. Regular L7 day 25, L10 day 124. Casual L7 day 184 |
| B5 | The mid-game gap between L3 and L5 is long for casual players with the first thresholds I tried (L4 took 58 days). | Tuning run, fixed before the final results | L3 250, L4 500, L5 900 | Casual L3 day 4, L5 day 70 |
| B6 | In the proposal, coins are the scarcest resource for a regular developer (blocked 173 days) and materials for casual (266 days). | `SIMULATION_RESULTS.md` "Blocked by" column | None yet. This is healthy scarcity, but the split should be re-tuned from real data | Open |
| B7 | Upgrades never pay back compared with building new. L1 to L2 costs 104% to 124% of a new building for +50% to +60% output. | Building efficiency table, "Upgrade efficiency vs new" 0.4 to 0.5 | Cost scale 45%, level gates, research from L3 | 64% to 74% of new cost, efficiency 0.7 to 0.9. Upgrades are now a real choice when land is short |

## 2. Inflation

| # | Finding | Evidence | Proposed fix | Result |
|---|---|---|---|---|
| I1 | No late-game sink. Income keeps growing after the city is complete. | Baseline stock at day 365: regular holds 199 days of income, high 240 days. City complete on day 136 (regular) and day 37 (high). | Level 4 and 5 upgrades, 10 cosmetic civic projects, team donations | Regular holds 45 days, casual 17. High holds 102 days and completes on day 256. High is still the weakest case. |
| I2 | Level rewards feed XP back into resources. | Baseline pays 1.2 to 1.4 value per XP, so every level is a small mint. Bounded, because levels are finite. | Kept, but the XP source was fixed (X1) so the loop cannot be farmed | Reward per XP falls from 2.1 at L2 to 0.7 at L10 |
| I3 | The passive dividend can swamp contributions if uncapped. | A first tuning pass gave casual 70% passive income | Caps per level, 14-day catch-up | Casual 47%, regular 20%, high 9%. A test fails the build if casual goes above 50% |
| I4 | Reward ceiling per day is roughly unchanged. | One full-cap day: baseline 1210, proposed 1326 | Tiers reshaped, not raised | High averages 62% of the ceiling |

Remaining risk: a very active player still ends with a large unspent stock after about day 250. More sinks are needed (see Integration Plan, open decisions).

## 3. Exploits

Scorecard from `results/exploits.json`.

| ID | Exploit | Baseline | Proposed | Closed by |
|---|---|---|---|---|
| X1 | Build and demolish a building in a loop to farm build XP | 9,600 XP from 400 loops (level 7 needs 1,900) | 24 XP | Build and upgrade XP once per type and level; demolish refunds less than the cost |
| X2 | One day with all caps full | 1,210 | 1,326 | Not an exploit. This is the ceiling |
| X3 | Send 10x the cap every day instead of exactly the cap | ratio 1.00 | ratio 1.00 | Already safe in v1.0.0: capped events are consumed |
| X4 | Replay capped events on later days | 0 | 0 | Already safe. This is the approved rule. Spammer profile: 2.4 million replays of capped events, none rewarded |
| X5 | Send forged `active_day_bonus` events on days with no activity | 29,711 value in a year | 0 | Server derives the bonus; client events of that type are rejected |
| X6 | Link an account with 365 days of history | 414,275 value at once | 18,524 | 14-day backfill window; older events are expired |
| X7 | Send events dated in the future (each fake day gets fresh caps) | 414,275 value | 1,308 | Future skew 1 day; the server derives dayKey from the provider timestamp |

Adversary profiles over 365 days (proposed): the spammer earns 1,422 per day in total (contributions, dividends and level rewards), 1.7x a high developer. Its contribution income alone stays under the 1,326 ceiling (tested). The ceiling is the same for everyone who fills every cap, so spam adds nothing beyond it. Replayer (re-sends all history daily) earns the same as a regular developer. Forger earns the same as a zero-activity account.

Two items rely on the server, not on the economy numbers:

1. The server must derive `dayKey` from the provider timestamp (X7).
2. "Eligible commit" rules (default branch, not empty, distinct SHA, not a bot) belong to the GitHub integration (DT-5xx). The economy only limits damage: at most 9 commit events pay out per day, 139 value.

## 4. Unfair incentives

| # | Finding | Evidence | Action |
|---|---|---|---|
| U1 | The baseline active-day bonus is worth 100 value. A day with one commit pays 20 for the commit and 100 for the bonus. Touching the repo daily beats real work. | `GAME_ECONOMY.md` and `definitions.ts`: bonus 20/25/10/20 | Bonus is 10/12/4/15 (about 55 value), needs a day worth at least 40 value, and is derived on the server |
| U2 | Volume advantage. High earns 14.1x casual in the baseline. | 651 vs 46 value per day | Proposed 8.9x (828 vs 93). A test caps the ratio at 12 |
| U3 | Penalty for gaps. A streak that resets on a missed day punishes vacations. | Design choice | The bonus scales by active days in a rolling 7 days, never resets, never removes anything. Zero-activity days only miss that day's income. The simulated 21-day casual vacation loses no level and no building (tested) |
| U4 | Team ship-week bonus is a fixed amount, so it matters most to tiny teams. | Two casual members: team mints 4.3x what they donate | Accepted for alpha (232 value per week). Revisit if teams of 2 appear to farm it |
| U5 | Throwaway accounts can qualify a team for ship-week with one commit on 3 to 4 days. | alt-farm team: 24 of 25 weeks paid | Bounded: the weekly amount is fixed, so 7 extra accounts add nothing to that bonus. Each account still has its own personal daily caps, so identity checks (real GitHub OAuth, DT-5xx) are the real defense |
| U6 | Free riding. | free-riders team (1 high, 3 zero): 100% of donations come from one member | No economic penalty (a team is a shared, non-competitive space). Roles and visibility belong to DT-603 |
| U7 | Donating should not slow a member's own level. | Donation sensitivity: members reach the same levels at 0%, 10%, 20% and 40% donated | OK. Donation spends resources, never XP |

## 5. Documentation and code mismatches found

| # | Item | Where |
|---|---|---|
| M1 | `GAME_ECONOMY.md` says a commit pays 18 materials. The code pays 20. | `docs/GAME_ECONOMY.md` vs `definitions.ts` |
| M2 | `unlockResearchCost: 30` on Research Lab is defined but no rule reads it. `unlockedTechnologies` is never written. | `definitions.ts`, `economy.ts` |
| M3 | The ledger keeps only the newest 120 entries, so balances cannot be reconciled from it. DT-302 requires a reconciling ledger. | `economy.ts` `appendTransaction` |
| M4 | The demolish idempotency key includes `nowMs`, so a retry makes a new key. | already in `ARCHITECTURE_AUDIT.md` |
| M5 | Demolish refunds (50% materials, 40% coins) are not documented in `GAME_ECONOMY.md`. | `economy.ts` `demolishBuilding` |
| M6 | `GAME_ECONOMY.md` says the active-day bonus is "bounded", but production takes it from the client event list. | `ingestContributions` |

## 6. Capped events are consumed: what it costs

The rule is already how production behaves (`gameplay repro` item R11) and the prototype keeps it and tests it (`tests/contributions.test.ts`, 3 tests).

Consequences to plan for:

1. Storage grows by one key per distinct event, including capped ones. The spammer profile re-sends 2.5 million capped events but creates only 56,940 distinct capped keys in a year. In the proposal, keys older than the 14-day window can be archived, because the window rejects those events anyway.
2. A developer who lost an event to a cap never gets it back, even on a quiet day. The proposal softens this with 3 to 4 tiers, so most developers never reach a cap (casual and regular: 0 capped events in a year; high: about 2,000).
3. The provider must send a stable key per event. A key that changes between syncs would let one event be rewarded twice.

## Limitations

1. The simulated player is greedy by cost-efficiency. Real players build for looks and make mistakes. The bot also does not build bridges and uses a fixed road lattice.
2. Activity profiles are synthetic and random with fixed seeds. They have no work weeks, no time zones and no review bursts. Three seeds are used for each of casual, regular and high.
3. Utility weights in the bot are fixed constants, not tuned to real preference.
4. `dayKey` is an integer day, not a calendar date. Time zones are not modeled.
5. Construction time (seconds) is ignored.
6. Calendar aggregate events (`github_calendar`) are not modeled. The prototype matches production for the `demo` source and the plain event path only.
7. No real GitHub data. Nothing here claims real contribution behavior.

