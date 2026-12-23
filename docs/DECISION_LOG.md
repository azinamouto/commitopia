# DevTown Decision Log (Sprint 0)

Format: ID, decision, reason, evidence, status. Dates are 2026-12-24 unless noted. "Approved" means stated in the Sprint 0 remediation brief.

| ID | Decision | Reason | Evidence | Status |
|---|---|---|---|---|
| D-01 | Keep npm. | Brief decision 2. | `package-lock.json` is the only lockfile. | Approved |
| D-02 | Pin `esbuild ^0.28.0` to fix the vite peer conflict. Remove `bun.lock`. | Root `esbuild ^0.25` conflicted with vite 8's peer `^0.27 \|\| ^0.28`. Two lockfiles invite drift. | Plain `npm install` and `npm ci` succeed with no `--legacy-peer-deps`. Tooling step report. | Done |
| D-03 | Enable `"strict": true`. | AGENTS.md Code Quality 1. | `npx tsc --noEmit` exit 0 (Phase 6). | Done |
| D-04 | `git init -b main`, extend `.gitignore`, one initial commit, **no remote**. | Brief decision 4. | Commit `b446686`. `git remote -v` empty. | Done |
| D-05 | `.aistudio/` untracked and ignored. | Held stray screenshot artifacts, not source. | `.gitignore`. | Done |
| D-06 | R11: consume and persist capped event keys. Record awarded and forgone amounts separately (`SyncSummary.cappedForgone`, `CityState.dailyCappedCounts`). Older saves default `dailyCappedCounts` to `{}`. | Brief decision 1. Replay on a later day must never reward. | Three `R11` tests in `gameRules.test.ts`. | Approved, done |
| D-07 | Import is staged (`requestImport`) and applied only by `confirmImport`. | Never erase a city without confirmation (thread rule 6). | `persistence.store.test.ts`; E2E S08. | Done |
| D-08 | A corrupt save becomes an explicit `recovery` state. The raw payload is copied to `devtown.city_state.v1.corrupt_backup.<timestamp>`. Autosave is suspended. "New town" is refused if no backup exists and the data was not downloaded. | No silent reset; keep the last valid data. | `cityRepository.test.ts`, `persistence.*.test.ts`. | Done; not browser-verified |
| D-09 | `LocalCityRepository` returns typed results (`empty`, `ok`, `corrupt`, `storage_unavailable`; save errors `unavailable`, `quota_exceeded`, `write_failed`). | Surface failures, no silent fallbacks (AGENTS.md Code Quality 5). | Same tests. | Done |
| D-10 | Playwright (Chromium only) for E2E. A test-only bridge `window.__DEVTOWN_E2E__` is enabled only when `VITE_E2E=true`. | Canvas tiles cannot be clicked by DOM selectors. | Absent from `npm run build` output (E2E step). Playwright config sets the flag for the dev server. | Done |
| D-11 | E2E runs in CI after build. `.github/workflows/ci.yml` uses `npm ci`, read-only permissions, concurrency group, 30-minute timeout. | Brief DT-005. | Every command run locally. YAML parsed with yaml-lint. | Workflow **never run on GitHub** |
| D-12 | Performance baseline taken in headless Chromium with software WebGL on a dev machine. | Target low-spec laptop not available. | `docs/PERFORMANCE_BASELINE.md`. | Gate **not** satisfied |
| D-13 | Asset pipeline output (`assets/next/`) is a candidate set, not wired into the game. The running game still draws procedural sprites from `src/game/pixelArt.ts`. | Integration belongs to DT-201 to DT-203. | `assets/next/README.md`: "Not referenced by the game". | Open for Sprint 2 |
| D-14 | `npm test` runs the four unit/persistence files. `dt002.repro.test.ts` stays out of `npm test`. | Kept as a separate repro file. R10 to R12 now all pass. | Run in Phase 6: 3 pass. | Open: could be folded into `gameRules.test.ts` |
| D-15 | Docs treat demo mode and `localStorage` as a preview, not a trust boundary. Server enforcement is the real fix. | ARCHITECTURE_AUDIT decision 2. | `docs/ARCHITECTURE_AUDIT.md`. | Standing |

## Owner decisions still needed
1. Copyright holder and license for the repository and generated art. There is no `LICENSE` file. `docs/art/PROVENANCE.md` assumes ALZA.Net IT Solutions.
2. A target low-spec hardware definition, plus access to it, for the Sprint 0 performance gate.
3. A GitHub repository and remote, with permission to push, so CI can run.
4. Whether to remove unused dependencies `express`, `dotenv`, `@google/genai` (AGENTS.md forbids generative AI in gameplay; `.env.example` still lists `GEMINI_API_KEY`).
5. Whether Firefox and WebKit join the E2E matrix.
6. Font hosting: fonts load from Google Fonts at runtime (see `docs/ASSET_PROVENANCE.md`). Decide whether to self-host.
7. Public product name clearance (DT-705; not Sprint 0).

## Open risks
- Client-authoritative economy: anyone can edit `devtown.city_state.v1` in `localStorage`. Accepted for the demo; fixed only by the server in Sprint 4.
- Open items from `docs/ARCHITECTURE_AUDIT.md` not fixed in Sprint 0: hardcoded refund and metric constants (item 5), ledger capped at 120 entries and unbounded `processedEventKeys` (6), time-based demolish key (7), `Date.now()` in factory and validator paths (8), store importing concrete providers and `game/sound`, HUD importing `game/pixelArt` (9), unused dependencies (17).
- Single 1.88 MB JS chunk.
