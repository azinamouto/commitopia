# 04. Server-Authoritative City Commands, Atomic Ledger, Concurrency

Status: PROPOSED. Arithmetic oracle: `prototypes/backend-contracts/src/ledger.ts` (tested). SQL backstops: `sql/0001_invariants.sql` (26 checks pass on PGlite). The row-lock and transaction behavior below is **not yet executed** against a real PostgreSQL server; DT-404/405 must prove it with the tests in 07.

## Authority model

The client sends an intent and the revision it saw. The server loads state, runs the same pure rule functions the client uses, writes the result in one transaction, and returns the new facts. The server never accepts balances, costs, XP, timestamps, building levels or ledger data from the client.

## Reusing `src/game-rules`

Verified in the source: the rule functions are pure, take `nowMs` as an argument, and `placeBuilding` accepts an optional `buildingInstanceId`. That is what makes server reuse possible. Gaps to close in DT-404 (each is small and must be done without changing client behavior, and is outside this task):

| Gap | Why it matters | Proposed fix |
|---|---|---|
| Rules take and return a whole `CityState` including `ledger`, `processedEventKeys`, `dailyEventCounts` | The server stores these in other tables | Server builds a `CityState` projection from rows with those fields empty, runs the rule, then extracts the diff (buildings added, changed or removed; resource delta; level, XP and grid changes). Ledger lines come from `balanceAfter - before`, not from the in-state ledger |
| Building id is optional input | Server must issue ids | Server passes a `cuid` as `buildingInstanceId` |
| `nowMs` is a number | Server clock is authoritative | Pass `Date.now()` taken once at the start of the transaction. Never a client time |
| `ingestContributions` mixes event keys, caps and ledger writing | The server needs the caps and rewarding without the client's key sets | Extract the per-unit arithmetic (`rewardForUnit` in the prototype matches it) into `game-rules` and have both sides call it. Until then the server uses `planClaims` from the prototype, which is tested against the real `CONTRIBUTION_REWARD_RULES` |
| Calendar conflict rule (`calendar_conflict`) | Server uses the namespace rule in 05 | Client change: calendar events may only be `active_day_bonus` |

A parity test (07) runs the same command sequence through the pure rules in memory and through the API against PostgreSQL, and requires identical resulting buildings, balances and level.

## Command transaction

One command is one database transaction at `READ COMMITTED` with an explicit city row lock. `SERIALIZABLE` is not used: a single lock per city is simpler to reason about and cannot produce retry storms on the hot path.

```
POST /city/buildings
 1. Validate headers and body (no DB).                      -> 400
 2. BEGIN
 3. SELECT id, revision, rulesVersion, ... FROM "City"
      WHERE id = $cityId AND "ownerId" = $userId FOR UPDATE   -- serializes all commands for this city
      (0 rows -> 404 NOT_FOUND)
 4. SELECT from CommandRecord WHERE (cityId, idempotencyKey)
      same hash    -> COMMIT; return stored response with Idempotent-Replay: true
      other hash   -> ROLLBACK; 422 IDEMPOTENCY_KEY_REUSED
 5. If city.revision <> expectedRevision -> ROLLBACK; 409 REVISION_CONFLICT (currentRevision)
 6. Load tiles, buildings (+cells), balances, level, xp, grid into a CityState projection.
 7. now = clock(); run completeFinishedConstructions(state, now)   (lazy construction finish)
 8. result = placeBuilding(state, definitionId, x, y, now, newId)
      ok:false -> store rejection in CommandRecord; COMMIT (no revision change); return error
 9. delta = result.resources - state.resources
    plan  = planLedger(balancesBefore, delta)           -- INSUFFICIENT_RESOURCES / BALANCE_OVERFLOW
10. INSERT PlacedBuilding, BuildingCell rows (PK collision -> OCCUPIED, treated as rule failure)
11. For each changed resource, in fixed order (MATERIALS, COINS, RESEARCH, XP):
      UPDATE "ResourceBalance" SET amount = amount + $delta
        WHERE "cityId" = $c AND resource = $r AND amount + $delta >= 0
        RETURNING amount                                  -- 0 rows -> ROLLBACK; INSUFFICIENT_RESOURCES
12. INSERT LedgerEntry (idempotencyKey = 'cmd:' || $idempotencyKey, cityRevision = revision + 1)
    INSERT LedgerLine per changed resource (delta, balanceAfter = RETURNING amount)
13. UPDATE "City" SET revision = revision + 1, level, xp, unlockedGridSize, updatedAt
14. INSERT CommandRecord (cityId, idempotencyKey, requestHash, status, responseJson)
15. COMMIT
16. Return CommandResultDto.
```

Why each guard exists:

- Step 3 is the serialization point. Two commands on one city run one after the other, so the rule engine always sees a consistent state, and a stale client always hits step 5.
- Step 11's guarded `UPDATE` plus the `CHECK` constraint mean a bug in steps 6 to 9 still cannot create a negative balance.
- Steps 10 and 12 have unique keys, so even if the lock were bypassed by a bug, a duplicate cell or duplicate idempotency key fails the transaction.
- The `CommandRecord` insert is in the same transaction as the effects. A crash before commit leaves neither. A crash after commit leaves both, so the retry replays.

Statement and lock timeouts: `SET LOCAL lock_timeout = '3s'`, `statement_timeout = '5s'`. A lock timeout maps to `409 COMMAND_IN_PROGRESS` (the client retries). Prisma interactive transactions get `{ timeout: 8000, maxWait: 3000 }`.

## What each command writes

| Command | Buildings | Balances (ledger kind) | City |
|---|---|---|---|
| place | + building (status `CONSTRUCTING`, `buildEndsAt`), + cells | - cost, + `xpOnBuild` at placement (rule decides) (`BUILD`) | revision, level/xp |
| move | x, y updated; cells replaced (delete old, insert new, one statement order inside the lock) | per `relocateBuilding` | revision |
| rotate | rotation | none, no ledger entry | revision |
| upgrade | level + 1 | - upgrade cost, + `xpOnUpgrade` (`UPGRADE`) | revision, level/xp |
| demolish | - building, - cells | + partial refund (`DEMOLISH_REFUND`) | revision |
| expand | none | - tier cost (`EXPAND`) | revision, grid |
| import-layout | + many | - sum of costs, one entry per placement (`BUILD`) | revision once, at the end |

Level-up rewards (`LEVEL_REWARD`) are written in the same transaction as the XP gain that crosses a threshold, with `idempotencyKey = level:<cityId>:<level>`, so a level reward cannot pay twice.

## Lazy construction completion

No timer or job. Construction finishes when the city is next read or commanded: step 7 flips due buildings to `ACTIVE` inside the transaction. `GET /city` does the same in a short transaction (it takes the city lock only if there is something to finish, found with the `(cityId, status, buildEndsAt)` index). A building's effect on metrics starts at its `buildEndsAt`, because metrics are computed from state at command time, not from when someone looked. The client may show a countdown from `buildEndsAt`; the server is the only place that decides it is done.

## Concurrency scenarios and expected outcome

| Scenario | Mechanism | Result |
|---|---|---|
| Two tabs place on the same tile at once | City row lock; second sees first's revision | One `201`; the other `409 REVISION_CONFLICT` (or `409 OCCUPIED` if it carried the new revision) |
| Same request retried after a timeout | `CommandRecord` replay | Same response; one charge |
| Same idempotency key, edited body | Hash compare | `422 IDEMPOTENCY_KEY_REUSED` |
| Same key sent twice in parallel | Second waits on the city lock, then replays | One execution |
| Two builds that each fit the balance but not both | Serialized; second re-reads balance | Second gets `INSUFFICIENT_RESOURCES` |
| Build while a sync grants rewards | Both lock the same city row | Serialized; balances reconcile |
| Demolish while the same building is being upgraded | Serialized | Second gets `BUILDING_NOT_FOUND` |
| Two syncs for one user | Partial unique index; job lease | Second request coalesces into the first job |
| Worker dies mid-sync | Transaction rolls back; lease expires; retry | No partial grant (grants are one transaction per chunk) |
| Client sends stale snapshot revision | Step 5 | `409` with `currentRevision`; no side effects |
| Deadlock | Single lock order: city row first, then balances in fixed resource order | Not expected. If PostgreSQL raises `40P01` or `40001`, the service retries the whole transaction up to 3 times with jitter, then returns `409 COMMAND_IN_PROGRESS` |

Lock order rule: **always `City` row first, then child rows.** Sprint 6 team cities keep this rule (the shared city is the lock; members lock nothing else).

## Client reconciliation contract

1. Keep a queue; send one command at a time per city.
2. On success, replace local `revision`, `balances`, `level`, `xp`; upsert and remove buildings from the result.
3. On `REVISION_CONFLICT`, `GET /city`, discard queued commands that were based on the old view, and tell the player what changed.
4. On a network error with no response, resend with the **same** `Idempotency-Key`.
5. On a rule error, show the specific message for the `code`; local state is unchanged.
6. Optimistic rendering is allowed in the scene, but the store state is the server's. Rollback is "apply the server snapshot".

## Ledger rules

- Only `LedgerService` writes `ResourceBalance`, `LedgerEntry`, `LedgerLine`. Its API takes a typed intent (`spend`, `grant`, `refund`) plus an idempotency key and returns the lines or a typed failure. Grants are not exposed to controllers; only `contributions`, level rewards and city creation call `grant`.
- `idempotencyKey` formats: `cmd:<uuid>`, `claim:<eventId>:<consumedQuantity>`, `level:<cityId>:<level>`, `starter:<cityId>`.
- Integer arithmetic only. `MAX_BALANCE = 2,000,000,000`. A grant that would exceed it is **rejected as `BALANCE_OVERFLOW` and logged**; it is not clamped, because silent clamping hides a bug. At the current economy (daily caps) reaching it would take longer than the project's life; the check exists for corruption.
- Reconciliation: the view `commitopia_ledger_drift` returns rows where balance differs from the line sum. It must be empty after every integration test and in a nightly check that alerts on any row.
- Reading the ledger never locks the city.

## Not proposed

- Event sourcing, CQRS, a message bus, or a distributed lock. A row lock in the database that already holds the data is enough for one city per user.
- Per-tile locks. The cost of locking the city is one short transaction; contention is one player against themselves.
