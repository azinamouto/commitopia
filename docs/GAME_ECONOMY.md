# Commitopia Game Economy

Rules version: `1.0.0` (defined in `src/game-rules/definitions.ts`).

## Resources

- **Materials** — Construction and infrastructure.
- **Coins** — Construction costs, upgrades, and territory expansion.
- **Research** — Advanced buildings and technology upgrades.
- **XP** — City level progression and unlocks.

## Contribution Reward Mapping

| Activity | Primary Reward | Daily Cap (Full/Soft) | Diminishing Factor |
|---|---|---|---|
| Eligible commits | Materials (20 base; owner-approved baseline) | 6/day full, 12/day max | 50% after 6, 0% after 12 |
| Opened pull requests | XP (35 base) | 4/day max | 60% after 2 |
| Merged pull requests | Coins (55) + XP (45) | 4/day max | 75% after 2 |
| Verified issues resolved | Coins (40 base) | 5/day max | 60% after 3 |
| Pull request reviews | Research (25 base) | 5/day max | 60% after 3 |
| Repository releases | Research (45) + XP (65) | 2/day max | 100% |
| Consistent active day | Bonus (20 Mat, 25 Coin, 10 Res, 20 XP) | 1/day | Bounded, never stacks endlessly |

## Invariants

1. **No negative balances**: Every debit checks affordability atomically.
2. **Idempotency**: Every contribution event carries a stable `externalKey`; duplicate keys are recorded as deduplicated and grant `0` rewards.
2a. **Capped events are consumed**: an eligible event over the daily cap earns nothing, but its key is stored in `processedEventKeys` (persisted), so replaying it on a later day never rewards. The forgone value is recorded apart from awarded rewards (`SyncSummary.cappedForgone`, per-detail `forgone`, per-day `CityState.dailyCappedCounts`). Tests: three `R11` tests in `gameRules.test.ts`.
3. **No spam incentive**: Raw commit counts hit diminishing returns quickly and cap daily.
4. **No decay punishment**: Missing days never destroys buildings or reduces city level.
5. **No real-money mechanics**: Zero monetization, loot boxes, or randomized reward boxes.
6. **Distinct sources**: Calendar aggregate counts and individual event records use separate namespaces and never double-reward the same day/activity.
