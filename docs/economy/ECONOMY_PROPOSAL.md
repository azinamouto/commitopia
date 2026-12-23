# Commitopia Proposed Economy (Sprint 3 foundation)

Status: PROPOSAL. Not applied to production. Nothing under `src/`, `prisma/`, `package.json` or shared config was changed.
Config source of truth: `prototypes/economy-simulation/src/config/proposed.ts` (id `proposed-1.1.0-alpha`).
Baseline for every comparison: production `GAME_RULES_VERSION` 1.0.0, snapshotted in `src/config/baseline.ts` and kept honest by `tests/baseline-drift.test.ts`.
Numbers below come from `SIMULATION_RESULTS.md` (generated). Findings that motivate each change are in `BALANCE_FINDINGS.md`.

## 1. What the simulation covers

| Area | Where it lives in the prototype |
|---|---|
| Earn and spend | `contributions.ts` (earn), `player.ts` (build, upgrade, demolish, expand, civic), `ledger.ts` (every change is one idempotent entry) |
| Construction and upgrade cost, requirements | `config/*.ts` building table, `player.ts#upgradeCost`, `canUpgrade` |
| City level progression | `levels` table, XP from contributions and first-time builds |
| Population, happiness, productivity | `city.ts#computeMetrics` (coverage model) |
| Road connectivity, service coverage | `city.ts#connectedRoadSet`, service radius coverage |
| Daily caps, diminishing returns, anti-spam | `contributions.ts#ingest` tiers, consumed keys, window, derived bonus |
| Team city | `team.ts` (treasury, donations, ship-week bonus) |

Approved rule, implemented and tested: **a capped event is consumed.** Its key is stored, it earns 0, and no later sync, day or batch can reward it. Caps are charged to the day the activity happened, not the day it arrived.

## 2. Resources

Same four resources as v1.0.0: materials, coins, research, xp. XP is never spent. For comparisons only, value weights are materials 1, coins 1.2, research 2, xp 1.5.

### Earning

| Source | Frequency | Bounded by |
|---|---|---|
| Contribution events | per event | per-type daily tiers, then cap (event consumed) |
| Active-day bonus | once per qualifying day | derived on the server, needs a day worth at least 40 value, scales up to +30% over the last 7 days |
| City dividend (passive) | once per calendar day | capped per city level, 14-day catch-up |
| Level-up reward | once per level | idempotent key per level |
| Demolish refund | per demolish | 50% materials, 40% coins, 0 research, always a net loss |
| Team ship-week bonus | once per week per team | fixed amount, needs half the team active 3+ days |

### Spending

| Sink | Notes |
|---|---|
| Building construction | catalog costs, unchanged from v1.0.0 |
| Upgrades | cost scale 45% (was 75%), research added from level 3, gated by city level, max level 5 (was 3) |
| Territory expansion | unchanged (12 to 14 at city L3, 14 to 16 at city L5) |
| Civic projects (new, cosmetic) | 10 monuments, base 600/600/150, each 1.35x the last, from city L6, no yield |
| Team donations | member to team treasury, 1:1, no fee, no bonus |

## 3. Recommended values

### 3.1 Contribution rewards (per day, per type)

Tier means: events 1..upTo pay `pct` of base. The last `upTo` is the hard cap. Events past it are consumed.

| Type | Base | Tiers (upTo : pct) | v1.0.0 |
|---|---|---|---|
| commit | 20 mat, 4 coin, 1 xp | 3:100, 6:50, 9:25 | 20 mat, 6:100, 12:50 |
| pr_opened | 24 xp, 10 mat | 2:100, 3:50, 4:25 | 35 xp, 2:100, 4:60 |
| pr_merged | 45 coin, 15 mat, 30 xp | 2:100, 3:60, 4:30 | 55 coin, 45 xp, 2:100, 4:75 |
| issue_resolved | 30 coin, 12 mat, 8 xp | 2:100, 4:50, 5:25 | 40 coin, 3:100, 5:60 |
| pr_review | 20 research, 6 xp | 3:100, 5:50 | 25 research, 3:100, 5:60 |
| release | 40 research, 30 coin, 40 xp | 1:100, 2:50 | 45 research, 65 xp, 2:100 |
| active_day (derived) | 10 mat, 12 coin, 4 research, 15 xp | once per day, +10% per extra active day in last 6, max 130% | 20/25/10/20 as a client event |

One day with every cap full pays 1326 value (v1.0.0: 1210). A highly active developer averages 828 per day, 62% of that ceiling.

### 3.2 Ingestion rules (server side)

| Rule | Value | Why |
|---|---|---|
| dayKey | derived by the server from the provider timestamp | clients must not pick the day |
| Backfill window | 14 days | a first sync of 365 days of history must not mint a year of capped days |
| Future skew | 1 day | blocks fake future days, each of which would get fresh caps |
| `active_day_bonus` from clients | rejected | the server derives it |
| Capped events | consumed, no replay | approved rule |
| Expired and future events | rejected, not consumed | they can never become valid, so storing them adds nothing |

### 3.3 Level table

| Level | XP | Reward (mat / coin / research) |
|---|---|---|
| 2 | 75 | 60 / 80 / 0 |
| 3 | 250 | 90 / 120 / 25 |
| 4 | 500 | 120 / 160 / 40 |
| 5 | 900 | 160 / 220 / 60 |
| 6 | 1500 | 200 / 300 / 90 |
| 7 | 2300 | 260 / 380 / 120 |
| 8 | 3500 | 320 / 450 / 150 |
| 9 | 5200 | 380 / 520 / 180 |
| 10 | 7500 | 450 / 600 / 220 |

Level 2 at 75 XP is chosen so that the guided first builds alone reach it (81 XP from first-time build XP on level-1 buildings). Levels 8 to 10 are new and exist so that active developers keep progressing.

### 3.4 XP from construction

| Rule | v1.0.0 | Proposed |
|---|---|---|
| Build XP | every build | first build of each building type only |
| Upgrade XP | every upgrade | first upgrade to each (type, level) only |

### 3.5 Upgrades

| Item | v1.0.0 | Proposed |
|---|---|---|
| Cost scale | 75% of base times multiplier^level | 45% |
| Research cost | only if base has research | plus 15% of the coin cost from target level 3 |
| Max building level | 3 | 5 (Town Hall also 5) |
| Required city level for target level 2, 3, 4, 5 | none | 2, 4, 6, 9 |
| Town Hall required city level for target 2, 3, 4, 5 | none | 3, 5, 7, 10 |

Upgrade L1 to L2 now costs 64% to 74% of a new building for 50% to 60% of its output. In v1.0.0 it cost 104% to 124% of a new building for the same gain, so building new was always better.

### 3.6 Building catalog changes

| Building | Change | Reason |
|---|---|---|
| Town Park | prosperity 6 to 2, productivity 2 to 0 | it was the cheapest source of every flat stat (12.8 prosperity per 100 cost, next best 8.5) |
| Library | prosperity 12 to 8, productivity 9 to 6 | keeps it below workshops per cost |
| All buildings | add `jobs` (Town Hall 6, Workshop 6, Studio 14, Lab 16, Tech HQ 30, Library 3, Community 4, Solar 2, Park 1) | population without jobs is idle, so housing and tech must be balanced |
| All non-road buildings | max level 5 | longer progression and a spend path for active players |

Costs, footprints, unlock levels and terrain stay as in v1.0.0.

### 3.7 City simulation formulas (all integer-safe, all bounded)

```
connected(building)  = touches the Town Hall or a road tile linked to it (4-neighbour)
effect(building)     = base * (1 + (level-1) * upgradeEffectMultiplier), halved if not connected
coverage(kind)       = share of housing capacity within radius of a connected service of that kind
                       radius: park 4, library 5, community/Town Hall 6, +1 per service level above 1
happiness            = clamp(0..100, 30 + 20*park + 15*library + 20*community
                                      + 10*powerSatisfaction + 5*connectedShare
                                      - 10*unemploymentShare)
population           = floor(capacity * (60% + 40% * happiness/100))
workforce            = 60% of population
staffing             = min(1, workforce / jobs)
productivity         = floor(sum(prod) * staffing * powerFactor * happinessMult)
prosperity           = floor(sum(prosp) * (0.5 + 0.5*employment) * happinessMult)
happinessMult        = 0.8 .. 1.2        powerFactor = 0.6 .. 1.0
```

Every term is clamped, so indicators cannot go negative or overflow. Removing a road or a service changes the result by a predictable, testable amount (see `tests/city-player.test.ts`).

### 3.8 City dividend (passive yield)

```
coins/day     = min(cap[level], floor(prosperity   * 25%))
materials/day = min(cap[level], floor(productivity * 35%))
research/day  = min(cap[level], floor(productivity *  6%))
```

| City level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| materials and coins cap | 5 | 7 | 9 | 11 | 14 | 18 | 21 | 25 | 28 | 32 |
| research cap | 0 | 1 | 1 | 1 | 2 | 2 | 3 | 3 | 4 | 4 |

Purpose: no player is dead-ended. A developer who commits but rarely merges would otherwise never get coins. Accrual is per calendar day with the key `dividend:<day>`, so it never needs a login and cannot be paid twice. At most 14 missed days are paid in one catch-up. Share of income in simulation: casual 47%, regular 20%, high 9%.

### 3.9 Team city

| Rule | Value |
|---|---|
| Treasury input | explicit member donations, 1:1, no fee, no bonus (matches DT-604: no minting, no automatic diversion) |
| Donation XP to team | 10 XP per 100 donated value, max 30 per member per day |
| Ship-week bonus | 60 mat, 60 coin, 20 research, 40 xp once per week when 2+ members exist and 50% of them were active 3+ days |
| Team level thresholds | 150% of personal thresholds |
| Team dividend | on, same formula and caps |
| Withdrawals | not supported (DT-604) |

Team XP comes only from donation XP, first-time builds in the team city, and ship-week bonuses. Personal XP is never moved.

## 4. Configuration

Everything above is data. `validateConfig()` (`src/config/validate.ts`) rejects: negative or fractional costs, non-ascending levels, XP level rewards, unreachable unlock or upgrade levels, rising tier percentages, refunds above 100%, team pass-through above 100%, wrong dividend table length, shrinking caps. The 16 negative cases are in `tests/config-ledger.test.ts`.

## 5. Not decided here

| Item | Why open |
|---|---|
| Value weights | only used for reporting and the optional daily budget; `dailyValueBudget` is implemented but off |
| Whether level rewards stay | they work as designed, but they give 1.2 to 2.1 value per XP at low levels; revisit after real play data |
| Civic project effects | proposed as cosmetic only, so they cannot snowball |
| Construction time | seconds today (1.5 to 5 s). The economy does not use it. A real timer would need DT-303 decisions |
