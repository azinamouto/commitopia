# DevTown — Development Task Thread (Sprint 0–7)

**Owner:** ALZA.Net IT Solutions  
**Working title:** DevTown (public product name pending clearance)  
**Target:** A closed-alpha, persistent, GitHub-powered isometric city-building game  
**Execution:** Kiro / Codex / human developers working in the existing repository

## 1. Starting point and scope

The AI Studio prototype is reported to use Phaser, React, TypeScript, Tailwind CSS and Zustand, with browser saves, demo contribution batches, original-looking isometric buildings, citizen movement, placement and upgrades, territory expansion, showcase towns, a Prisma schema blueprint, AGENTS.md and specification files. The screenshots show a starter map, resource HUD and construction toolbar.

These are reported capabilities, not independently verified repository facts. Sprint 0 must establish the actual baseline. Do not assume that documented, mocked or visually represented features are complete.

The target is **Sprint 7 completion**, not merely documentation or a frontend refresh. The final alpha must connect actual authorized GitHub activity to an authoritative game economy, persist cities, support safe social play and be deployable and testable.

### Scope boundaries

- Keep the existing stack: React, Vite, TypeScript, Phaser, Tailwind, Zustand; NestJS, PostgreSQL and Prisma for production.
- Preserve the compact dark/gold game interface and the full-screen isometric world; improve the artwork and usability without copying existing games.
- Use a modular monolith. Add infrastructure only when a measured requirement justifies it.
- No generative AI service, payment system, loot boxes, private messaging, unrestricted live world editing or monetization in this alpha.
- Desktop browser first; support workable touch interaction on supported mobile browsers where practical. Do not promise native mobile apps.
- Social scope: read-only visits, opt-in discovery and one shared team town per team, with serialized building actions and role-based access. No real-time MMO simulation required.
- Sprint dates and estimates are deliberately omitted: assign them after the audit.

## 2. Execution contract for engineering agents

1. Read the root AGENTS.md and relevant /docs before editing. Inspect actual files and commands; do not invent paths, packages, endpoints or successful test results.
2. Execute tickets in dependency order. Work on a small, coherent ticket at a time; avoid rebuilding functioning code unnecessarily.
3. For every ticket, record changed files, implementation decisions, tests run, results, limitations and remaining dependencies. Update this thread and relevant specification files.
4. Each ticket is complete only when its acceptance criteria are evidenced. Mark blocked work explicitly; do not silently swap production features for demo implementations.
5. Maintain a working build after every ticket. Use feature branches and focused commits/PRs, following repository conventions.
6. Preserve existing saves or provide an explicit, tested migration for incompatible changes. Never erase a player's city without confirmation.
7. Use strict TypeScript, typed contracts, clear ownership boundaries, validated inputs, pure testable game rules, centralized game definitions and accessible controls. Avoid duplicate business logic, hardcoded secrets, fake buttons and unnecessary dependencies.
8. The game engine renders the scene and handles interaction; state and rules live outside Phaser. The production API is authoritative for persistent gameplay and reward decisions.
9. Security, correctness and privacy are requirements throughout, not optional final-phase polish. Protect credentials, redact identifiers/tokens where appropriate, enforce ownership and validate all mutations.
10. Escalate major product changes, destructive migrations, credentials, paid services or unresolved licensing to the project owner. Continue independent work while blocked.

### Thread conventions

- [ ] Open
- [x] Done (with evidence)
- **Blocked:** reason and next action
- IDs are stable and may be copied into GitHub issues.
- P0 = alpha blocker; P1 = required enhancement before the sprint gate; P2 = optional after gate. All listed P0/P1 tickets are in scope.
- Dependencies are minimum prerequisites; each sprint gate also depends on the previous sprint gate unless explicitly noted.

### Global definition of done

- Acceptance criteria pass and relevant tests are added or updated.
- Typecheck, lint, tests and build pass using the repository's documented commands.
- Main gameplay path is manually checked; UI changes include screenshots or reproducible evidence.
- No critical console/network errors, undisclosed mock behavior, secret exposure or known critical security defects.
- Docs and migration notes reflect actual behavior.
- PR includes a short summary, evidence, risks and rollback notes where relevant.

---

## Sprint 0 — Audit and stabilize the prototype

**Goal:** Establish a trustworthy baseline before further development.

- [x] **DT-001 — Repository inventory and baseline (P0)**  
  Inspect AGENTS.md, docs, dependency manifests, source layout, asset origins, persistence, game rules and tests. Record which reported features are implemented, partial, mock or missing in `docs/BASELINE_AUDIT.md`.  
  **Acceptance:** Reproducible setup and start commands; inventory includes source paths and actual test/build outcomes.

- [x] **DT-002 — Reproduce core gameplay (P0; depends DT-001)**  
  Verify starter city, pan/zoom, input, valid/invalid placement, upgrade, demolition/relocation if available, demo sync, deduplication, territory, save/export/import, showcase visits and day/dusk. Test browser reload and malformed imports.  
  **Acceptance:** Written scenario matrix with pass/fail evidence and reproduction steps for every failure.

- [x] **DT-003 — Architecture and rule audit (P0; DT-001)**  
  Trace state ownership between Phaser, React, Zustand and persistence. Identify duplicate logic, unsafe casts, mutable global state, memory leaks, hardcoded economy values and broken boundaries. Map existing interfaces to future API contracts.  
  **Acceptance:** Actual module diagram, prioritized defects and documented decisions; distinguish target architecture from current code.

- [x] **DT-004 — Repair critical baseline defects (P0; DT-002, DT-003)**  
  Fix crashes, invalid grid selection, state inconsistencies, duplicate rewards, negative balances, invalid save restoration and broken controls discovered in the audit.  
  **Acceptance:** All P0 baseline scenarios pass; regression tests cover corrected defects.

- [x] **DT-005 — Engineering tooling and CI (P0; DT-001)**  
  Establish repeatable install, dev, typecheck, lint, unit test, E2E and production build scripts. Pin dependencies and runtime; configure CI with a clean install and required checks. Add repository hygiene and environment examples.  
  **Acceptance:** Clean checkout builds with documented prerequisites; CI is green; no secrets or generated dependencies committed.

- [x] **DT-006 — Documentation and alpha backlog (P0; DT-003, DT-004, DT-005)**  
  Align root/scoped AGENTS.md, README and existing /docs. Maintain a decision log, task status and issue-to-test mapping. Validate asset provenance and flag missing licenses.  
  **Acceptance:** Docs match working code; unresolved risks and owner decisions are listed; future-agent rules are actionable.

**Sprint 0 gate:** The audited demo is reproducible, critical gameplay is stable and CI passes. Establish a performance baseline on the target low-spec laptop or a documented equivalent before optimization.

---

## Sprint 1 — Terrain, map and interaction

**Goal:** Turn the square prototype world into a coherent, expandable landscape without breaking isometric gameplay.

- [ ] **DT-101 — World representation and seed (P0; DT-006)**  
  Formalize coordinates, bounds, terrain tags, elevation rules (visual-only where necessary), buildable footprints and ownership. Introduce deterministic seeded terrain and versioned map data.  
  **Acceptance:** Same seed/version gives same terrain; old saves preserve valid placements or migrate explicitly.

- [ ] **DT-102 — Organic terrain generation (P0; DT-101)**  
  Add coherent coastlines, connected rivers, land/water transitions, sand, grass variation and trees. Ensure starter area is buildable and expansion has reachable space.  
  **Acceptance:** Seed-sweep tests validate traversability and starter area; no overlaps, gaps or disconnected mandatory access.

- [ ] **DT-103 — Isometric render order and tile transitions (P0; DT-101, DT-102)**  
  Correct depth sorting for multi-tile buildings, decorations, citizens and bridges. Render consistent shoreline and road transitions. Show grid only in relevant tools.  
  **Acceptance:** Overlapping footprints and tall sprites render in correct order at supported zooms; tile selection stays aligned after pan/zoom.

- [ ] **DT-104 — Camera and input tools (P0; DT-103)**  
  Improve pan, zoom-to-cursor, recenter, bounds, keyboard controls and touch gestures. Prevent UI taps or drag operations from unintentionally placing buildings.  
  **Acceptance:** Select/build/cancel work across supported inputs; camera remains within useful bounds; keyboard and touch controls documented.

- [ ] **DT-105 — Territory expansion and map persistence (P0; DT-102, DT-103)**  
  Define adjacency, expansion costs and unlocked tile rules. Preserve structures, terrain and ownership across expansion and reload.  
  **Acceptance:** Invalid expansion is rejected without resource loss; valid expansion persists and charges once.

- [ ] **DT-106 — Rendering performance (P1; DT-103, DT-104, DT-105)**  
  Profile culling, batched sprites, object counts, texture reuse, React re-renders and cleanup. Test starter and expanded maps on defined hardware.  
  **Acceptance:** Establish measurable frame-time and memory targets based on baseline; meet agreed targets; repeated scene mounts do not leak listeners or canvases.

**Sprint 1 gate:** Seeded terrain, accurate placement, camera tools, expansion and saves work together; documented performance tests pass.

---

## Sprint 2 — Original assets and game-native interface

**Goal:** Deliver cohesive indie-game quality while retaining the recognizable interface.

- [ ] **DT-201 — Art direction and licensed asset pipeline (P0; DT-006, DT-103)**  
  Define tile size, projection, palette, pixel density, anchors, outlines, light direction, sprite sheets and export process. Record author/license/source per asset; commission or create original assets where needed.  
  **Acceptance:** Art guide and asset manifest exist; every shipped asset has documented usage rights and matches the projection.

- [ ] **DT-202 — Terrain and infrastructure sprite set (P0; DT-201, DT-102)**  
  Deliver ground transitions, roads, intersections, bridges, trees, water edges, decorations and parks with coherent scale.  
  **Acceptance:** Atlas previews and in-game checks show seamless joins and correct edges; replace placeholder art intentionally.

- [ ] **DT-203 — Buildings and visual upgrades (P0; DT-201)**  
  Create distinct residential, technology, infrastructure and civic structures, with upgrade variants and footprint metadata aligned to definitions.  
  **Acceptance:** Every purchasable building has a distinct valid sprite and visible supported upgrades; no missing assets or mismatched collision bounds.

- [ ] **DT-204 — Citizens, atmosphere and feedback (P1; DT-201, DT-203)**  
  Introduce citizen sprite animation, construction effects, water movement, optional ambient audio, day/dusk lighting, and reduced-motion/mute settings. Use licensed or original audio only.  
  **Acceptance:** Effects are cancellable and do not corrupt game state; settings persist; no intrusive autoplay or excess resource use.

- [ ] **DT-205 — HUD and construction UI refinement (P0; DT-203, DT-104)**  
  Preserve dark/gold identity while improving readable text, resource names, cost comparisons, locked requirements, selected building state, alerts and tooltips. Use compact panels, keyboard focus, accessible contrast and responsive layouts.  
  **Acceptance:** No fake controls, clipped text, obscured important map actions or redundant copy; invalid actions give specific feedback.

- [ ] **DT-206 — Asset/UI QA and performance regression (P0; DT-202–DT-205)**  
  Review the starter, expanded and densely built worlds at supported zooms, viewport sizes and lighting conditions. Atlas optimization and resource budgets follow DT-106.  
  **Acceptance:** Screenshots reviewed at actual sizes; all visual defects classified; no P0 defects or performance regression beyond the agreed budget.

**Sprint 2 gate:** A consistent, original visual identity, readable functional HUD, complete alpha sprite set and reliable rendering are ready.

---

## Sprint 3 — Meaningful city simulation and game economy

**Goal:** Make construction decisions matter; complete a testable offline game before integrating real rewards.

- [ ] **DT-301 — Shared rules and versioned game catalog (P0; DT-006)**  
  Consolidate building costs, footprints, unlocks, upgrade rules, construction duration, refunds and effects into versioned definitions. Extract pure rules for placement, progression and command validation.  
  **Acceptance:** No duplicated economy constants; catalog validators reject bad entries; existing saves have compatibility paths.

- [ ] **DT-302 — Economy and transaction ledger (P0; DT-301)**  
  Implement resource grant/spend/refund transactions, stable idempotency keys, caps, bounded bonus rules and sufficient-funds checks. Local transactions support deterministic testing; future server uses atomic DB transactions.  
  **Acceptance:** Replayed events never grant twice; failed actions do not alter balance; ledger reconciles; cap and boundary tests pass.

- [ ] **DT-303 — Construction lifecycle and upgrades (P0; DT-301, DT-302)**  
  Support validated place, build, finish, relocate, upgrade and demolish commands. Define cancellation/refunds, footprints, construction timing, and completion behavior during reload.  
  **Acceptance:** Costs are charged exactly once; occupied or restricted cells reject commands; timed jobs resume correctly without double completion.

- [ ] **DT-304 — Population, roads and service coverage (P0; DT-301, DT-303)**  
  Define housing capacity, jobs, power/service reach, road connectivity, happiness and productivity. Use bounded deterministic formulas and explain effects in inspector UI.  
  **Acceptance:** Adding/removing services or disconnected roads produces predictable city changes; indicators cannot become invalid or overflow.

- [ ] **DT-305 — Citizen pathfinding and lightweight simulation (P1; DT-304)**  
  Route citizens along connected road graphs; update paths when topology changes. Separate decorative NPC movement from authoritative city metrics; cap active agents.  
  **Acceptance:** No walking through water/buildings without valid routes; removed roads trigger safe rerouting; expanded cities meet performance target.

- [ ] **DT-306 — Progression and onboarding (P0; DT-302, DT-304)**  
  Implement city levels, technology unlocks, bounded daily bonuses, initial resources and a short guided first build. Never remove earned buildings due to inactivity.  
  **Acceptance:** New player can construct, expand and upgrade using documented demo grants; progression is neither blocked by inaccessible items nor dependent on spam.

- [ ] **DT-307 — Developer identity and showcase (P1; DT-306)**  
  Introduce town names, optional repository-themed district labels, and achievements for varied contribution activities. Keep demo showcase towns clearly labeled.  
  **Acceptance:** Names are validated; district labels do not invent GitHub access; showcases cannot be modified by visitors.

- [ ] **DT-308 — Simulation regression and balancing (P0; DT-302–DT-307)**  
  Simulate new, regular and high-activity players using synthetic profiles including duplicate and zero-activity days. Test save round trips and deterministic rules. Review balance for exploitation and inactivity penalties.  
  **Acceptance:** No unbounded reward inflation or dead-end progression in agreed test scenarios; record alpha economy tuning values and limitations.

**Sprint 3 gate:** Offline/demo game is meaningfully playable and testable. No production identity or GitHub access claims yet.

---

## Sprint 4 — Production backend, PostgreSQL and persistence

**Goal:** Move the game from browser-only persistence to a server-authoritative application.

- [ ] **DT-401 — NestJS API foundation and contracts (P0; DT-301, DT-308)**  
  Initialize or complete modular API with environment validation, health, structured error responses, validation pipes, logging, versioned endpoints and shared contracts/OpenAPI. Keep demo adapters isolated.  
  **Acceptance:** API builds and starts independently; documented health and contract tests pass; frontend can select explicit demo/server providers.

- [ ] **DT-402 — PostgreSQL/Prisma schema and migrations (P0; DT-401)**  
  Implement reviewed schema for users, sessions, GitHub account linkage, cities, tiles, placed buildings/jobs, catalog versions, balances, immutable transactions, contribution records/syncs, achievements and team ownership. Add constraints, indexes and migration/seed workflows.  
  **Acceptance:** Fresh database migrates and seeds; upgrade path is tested; uniqueness and referential integrity enforce core invariants.

- [ ] **DT-403 — Session and authorization foundation (P0; DT-401, DT-402)**  
  Implement server-owned identity/session interfaces, secure cookie/session handling, expiration/revocation, authorization guards and city ownership checks. Use test-only identities behind isolated test configuration until OAuth is implemented.  
  **Acceptance:** Tests reject unauthenticated, expired and cross-user actions; no production demo bypass; credentials never logged.

- [ ] **DT-404 — Authoritative city commands (P0; DT-403, DT-303, DT-304)**  
  Implement city create/read and validated placement, upgrade, relocation, demolition, expansion and construction completion endpoints. Share pure rules with the client; serialize conflicting mutations via transactional locking or revision checks.  
  **Acceptance:** Concurrent conflicting commands cannot occupy same tile or overspend; server rejects manipulated client state; stable error codes return.

- [ ] **DT-405 — Atomic resource ledger (P0; DT-402, DT-404)**  
  Implement database-backed grants/spends/refunds with unique idempotency keys, integer-safe arithmetic and transactional balance updates. Restrict grant operations to trusted internal paths.  
  **Acceptance:** Concurrent spending and retry tests pass against PostgreSQL; balances reconcile against ledger; arbitrary client grants are impossible.

- [ ] **DT-406 — Frontend server integration and save lifecycle (P0; DT-404, DT-405)**  
  Load server snapshots, send intent commands, reconcile server responses, handle conflicts/loading/offline states. Keep existing local demo isolated. Allow demo city layout import only through server-validated rules; never import demo balances, XP or contribution rewards as trusted data.  
  **Acceptance:** Real-mode city reloads across sessions; unauthorized/tampered imports cannot mint resources; failed requests recover safely.

- [ ] **DT-407 — Security, reliability and operations baseline (P0; DT-403–DT-406)**  
  Configure least-privilege database credentials, rate limiting, CORS/CSRF protections as appropriate, secret management, redacted logs and database backup/restore checks. Add CI integration tests with temporary PostgreSQL.  
  **Acceptance:** Threat model updated; restore drill passes; no known critical defects; all unauthorized and race scenarios covered.

**Sprint 4 gate:** Server mode persists authoritative cities and economy against PostgreSQL. Test authentication is isolated and clearly non-production. Real public login remains blocked until Sprint 5.

---

## Sprint 5 — GitHub authentication and real contribution rewards

**Goal:** Connect authorized developer activity to the production economy safely and accurately.

- [ ] **DT-501 — GitHub data and permission contract (P0; DT-407)**  
  Review current official GitHub auth/API docs. Choose minimal-permission OAuth or GitHub App flow based on required event access. Document public/authorized private contribution visibility, reward categories, available event IDs, eligibility and limits.  
  **Acceptance:** Permission matrix explains exactly what is fetched, stored and rewarded; no private code or unnecessary write permissions.

- [ ] **DT-502 — Real sign-in, linking and disconnect (P0; DT-501, DT-403)**  
  Implement server-side OAuth callback, verified state and PKCE where supported, stable account identity, secure token storage, session issuance, logout and disconnect/revocation handling. Configure callback URLs and secrets without committing them.  
  **Acceptance:** Authorized account login and logout verified against a test GitHub account; replay/state mismatch rejected; tokens absent from browser and logs.

- [ ] **DT-503 — Contribution provider and ingestion (P0; DT-501, DT-502)**  
  Implement paginated and bounded queries for supported real contributions. Normalize data with stable source identifiers or versioned aggregate-date keys; retain enough provenance to reconcile rewards. Handle unavailable data without fabricating events.  
  **Acceptance:** Fixtures cover commits, PRs, reviews, issues and releases when supported; distinguish calendar aggregates from individual events; no double-counting across sources.

- [ ] **DT-504 — Reward policy and attribution (P0; DT-503, DT-405)**  
  Decide import lookback, attribution of historical activity, UTC/day-boundary policy, dedupe keys, handling of revised/deleted counts, daily caps and anti-abuse rules. Grant via authoritative ledger in one transaction. Prefer non-punitive bounded policies for corrected data; document decisions.  
  **Acceptance:** Repeat imports, overlapping fetch windows, parallel requests and changed counts do not grant duplicates; users cannot supply their own event totals; reward history is explainable.

- [ ] **DT-505 — Manual and scheduled sync reliability (P0; DT-503, DT-504)**  
  Implement manual sync and scheduled jobs with backoff, pagination, rate-limit awareness, one active job per account and observable outcomes. Store durable job state in PostgreSQL if needed; no new queue stack without justification.  
  **Acceptance:** Retry and restart recover safely; concurrent requests coalesce; rate limits/auth failures are visible and recoverable.

- [ ] **DT-506 — Real-mode player experience (P0; DT-502, DT-505)**  
  Add sign-in, clear permission summary, sync status/time, actual earned rewards and ledger details. Keep demo mode visibly separate with no production reward pathway.  
  **Acceptance:** Player signs in, syncs an available contribution, earns permitted resources, places building and sees it after reload; repeat sync cannot duplicate rewards.

- [ ] **DT-507 — Privacy and integration QA (P0; DT-502–DT-506)**  
  Test limited visibility, token revocation, unavailable API, disconnected accounts, zero activity, duplicate accounts, time boundaries and data deletion. Document what persists after unlinking and implement game-data deletion flow with explicit confirmation.  
  **Acceptance:** Automated fixtures and controlled live-account smoke test pass; no sensitive GitHub data exposed in public town payloads; privacy controls and failure states are verified.

**Sprint 5 gate:** A real authorized GitHub account can securely sign in, earn exactly-once eligible rewards and construct a persistent city. Missing credentials or unavailable live access block this gate; fixtures alone are not proof of live integration.

---

## Sprint 6 — Social towns and team collaboration

**Goal:** Differentiate DevTown through real developer-team collaboration while preserving privacy and economy integrity.

- [ ] **DT-601 — Public profiles and town visibility (P0; DT-407, DT-507)**  
  Implement friend/share links and private/public visibility (private by default). Return sanitized read-only snapshots and stable share URLs. User can withdraw sharing.  
  **Acceptance:** Private towns and unshared accounts cannot be enumerated or fetched by unauthorized users; public payload excludes tokens, private repository names and personal ledgers.

- [ ] **DT-602 — Read-only visits and discovery (P0; DT-601)**  
  Implement town browser and visit mode with clear owner identity, sanitized summaries, pagination and report mechanism for inappropriate public names. Remove editing affordances in visitor mode.  
  **Acceptance:** Two real accounts can visit shared cities; visitor mutations fail server-side; private changes are respected on refresh.

- [ ] **DT-603 — Teams and membership (P0; DT-403, DT-601)**  
  Implement team creation, invitation acceptance, membership and roles (owner, builder, viewer); one shared city per team for alpha. Define owner transfer and removal behavior.  
  **Acceptance:** Role matrix is tested; invitation expiry/revocation works; unauthorized memberships or edits cannot be forged.

- [ ] **DT-604 — Shared city treasury and collaborative commands (P0; DT-603, DT-405, DT-504)**  
  Implement explicit player-to-team resource donations (no duplicate minting or automatic diversion of personal rewards); shared city access and atomic treasury/building changes. Add command attribution and team activity log. Use snapshot refresh or bounded polling; real-time transport optional.  
  **Acceptance:** Two authorized builders can safely grow the same team town; simultaneous conflicting actions are rejected or reconciled; withdrawals not supported unless separately designed; ledger balances reconcile.

- [ ] **DT-605 — Team districts and non-competitive achievements (P1; DT-604)**  
  Support project-themed labels and team milestones, without implying external organization access. Add achievements for collaboration, varied work and completed city goals.  
  **Acceptance:** Achievements are idempotent and do not reward exposing private repositories; labels respect visibility and membership.

- [ ] **DT-606 — Optional opt-in rankings and abuse controls (P1; DT-601, DT-604)**  
  Rank opted-in towns by transparent bounded city progression rather than raw commits. Implement deterministic tie-breaking, pagination and report/admin review workflow.  
  **Acceptance:** Private and opted-out towns excluded; ranking rules documented; seeded abuse cases do not award duplicated activity.

- [ ] **DT-607 — Multi-user E2E and security review (P0; DT-601–DT-606)**  
  Test visits, role changes, invitation replay, concurrent treasury spends, membership removal, visibility changes, stale snapshots and account deletion/owner transfer behavior.  
  **Acceptance:** Multi-user tests pass against actual server/DB; no cross-tenant data leakage or privilege escalation; shared town recovery is demonstrated.

**Sprint 6 gate:** Personal and shared towns work between multiple real authorized accounts, with tested role boundaries, privacy and concurrent game commands. No MMO requirement.

---

## Sprint 7 — Closed alpha release and operational readiness

**Goal:** Ship a controlled, usable alpha to the ALZA team and validate real gameplay in the deployed environment.

- [ ] **DT-701 — Release environment and deployment (P0; DT-607)**  
  Choose owner-approved hosting, deploy frontend/API/PostgreSQL with HTTPS, environment-specific config, migration execution, health checks and persistent storage. Document staging versus alpha environments.  
  **Acceptance:** Clean deployment and redeploy succeed; production does not enable test/demo auth or reward grants; verified HTTPS OAuth callbacks and health checks.

- [ ] **DT-702 — Release hardening (P0; DT-701)**  
  Audit dependencies, authorization and token handling; configure security headers, log redaction, request limits, DB permissions and abuse handling. Prioritize actual risks, not blanket configuration.  
  **Acceptance:** No unresolved critical/high release-blocking security issues; explicit remediation or approved mitigation for remaining lower-risk issues.

- [ ] **DT-703 — Backup, monitoring and rollback (P0; DT-701)**  
  Establish error/latency/sync-failure visibility, backup schedule, restore instructions and alerts. Test restore in isolated environment and application rollback/schema compatibility. Document incident response.  
  **Acceptance:** Backup restore verified; deployment rollback tested; maintainer can identify and respond to failed sync/DB incidents without secrets in logs.

- [ ] **DT-704 — Release QA and compatibility (P0; DT-701, DT-702)**  
  Run complete E2E scenarios on supported browsers and target low-spec hardware, including new login, real sync, duplicate sync, construction, expansion, upgrades, resume, visits and shared town actions. Test slow network/errors and touch where supported.  
  **Acceptance:** All alpha critical paths pass; UI screenshots reviewed; performance meets documented budget; no known P0 regressions.

- [ ] **DT-705 — Branding, onboarding and release documentation (P0; DT-701)**  
  Resolve public naming and asset usage questions before wider release; no claim that a brainstormed name is available. Prepare simple onboarding, consent/privacy notice, game controls, feedback channel, known limitations, changelog and maintainer runbook.  
  **Acceptance:** Working name is clearly labeled where clearance is pending; user-facing copy is minimal and accurate; public launch remains gated on name/asset approval.

- [ ] **DT-706 — ALZA closed-alpha session (P0; DT-703, DT-704, DT-705)**  
  Invite the four intended team participants with their consent. Verify each participating account can sign in, sync real eligible data, construct a persistent city, visit another shared city and contribute to the team town. Gather gameplay feedback and evidence without sharing private activity.  
  **Acceptance:** At least two independent authorized accounts pass cross-user and collaborative scenarios; strive for all four team members; document participant count, feedback and blockers accurately.

- [ ] **DT-707 — Alpha defect triage and fixes (P0; DT-706)**  
  Categorize issues by severity, reproduce and prioritize blockers, fix regressions, re-run failed test scenarios and update known issues. Assess economy fairness and whether city management is engaging without more contribution volume.  
  **Acceptance:** No unresolved critical alpha blockers; all fixes evidenced; deferred features separated into post-alpha backlog.

- [ ] **DT-708 — Release sign-off and tagged milestone (P0; DT-707)**  
  Prepare release summary, architecture diagram, test results, migration/rollback details, build reference and remaining limitations. Obtain project-owner sign-off before tagging/publishing the alpha.  
  **Acceptance:** Owner approves release; immutable version/tag and deployment reference recorded; final status distinguishes working features, limitations and future plans.

**Sprint 7 gate:** Controlled alpha is deployed, recoverable, secure enough for the agreed pilot, and verified with real GitHub accounts and collaborative gameplay. Do not claim a public production launch, scale validation or complete security assurance.

---

## 3. Required end-to-end acceptance scenarios

| ID | Scenario | Expected result | Gate |
|---|---|---|---|
| E2E-01 | Start demo, build, upgrade, reload | Layout and valid resources restore; explicit demo label | 3 |
| E2E-02 | Click restricted/occupied tile | Clear rejection; no resource deduction | 3 |
| E2E-03 | Expand territory, save, reload | Correct ownership and existing buildings persist | 3 |
| E2E-04 | Import malformed/tampered save | Rejected with no partial state mutation | 4 |
| E2E-05 | Concurrent spending and placement | No overspending, overlaps or duplicate transaction | 4 |
| E2E-06 | OAuth sign-in and callback replay | Valid session; replay/invalid state rejected | 5 |
| E2E-07 | Real sync twice and overlapping windows | Rewards granted only once | 5 |
| E2E-08 | Unavailable GitHub/token revocation | Honest status; retry/reconnect; no invented rewards | 5 |
| E2E-09 | Sign in again on supported second browser | Same authoritative city restored | 5 |
| E2E-10 | Public/private town access | Only explicitly shared sanitized snapshots visible | 6 |
| E2E-11 | Two builders update team town | Authorized commands persist; conflicts safe | 6 |
| E2E-12 | Remove member and replay stale request | Revoked access rejected server-side | 6 |
| E2E-13 | Restore backup to isolated database | Expected recovered cities and reconciled ledger | 7 |
| E2E-14 | Full alpha player journey | Real login → sync → build → reload → visit → team contribution | 7 |

## 4. Ownership suggestion (confirm internally)

- **AJ / CTO:** architecture, backend, economy, GitHub integration, security and release gates.
- **Lead developer:** Phaser/game rules integration, terrain, gameplay and technical QA.
- **CEO / marketing:** alpha coordination, brand direction, player feedback, product sign-off.
- **Sales and marketing:** community feedback, onboarding, user testing and positioning.

These assignments are proposals, not confirmed staff commitments. Distribute frontend/art production or QA separately as capacity requires.

## 5. Sprint handoff template

Use this template after every sprint:

```markdown
### Sprint N — Handoff
- Status: Open / In progress / Blocked / Complete
- Tickets completed:
- Tickets remaining:
- Changed modules:
- Tests and build commands:
- Actual test results:
- Screenshots/demo:
- Known limitations:
- Security/privacy review:
- Architecture or scope decisions:
- Migration/rollback notes:
- Next sprint blockers:
- Reviewer approval:
```

## 6. Completion directive

Start with Sprint 0 on the existing codebase. Do not reinitialize the game unless the audit establishes a clear necessity and the owner approves. Do not mark tickets complete because they appear in documentation or because a screen exists.

Finish the current required sprint gate before advancing to the next sprint; independent exploratory work may proceed without prematurely closing dependent gates. In a blocked state, report the precise missing information, credential or decision and continue only work that does not depend on it.

The successful result is an original, reliable, fun city-building game where eligible development activity funds meaningful personal and collaborative progression.

**Every contribution builds something.**

---

## DT-001 record (2026-12-24)
- Changed files: `docs/BASELINE_AUDIT.md` (new), `docs/DEVTOWN_SPRINT_0_TO_7.md` (this record). Installed `node_modules/` (gitignored); no source or manifest changes.
- Decisions: used `npm install --no-package-lock --legacy-peer-deps` because plain install fails with ERESOLVE (esbuild vs vite peer). Checkbox NOT ticked: `npm run dev` was not run and feature status (implemented/partial/mock) is unverified, so acceptance is only partly met.
- Tests run: `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> tests 7, pass 7, fail 0 (before and after install). `npm run build` -> OK, 1683 modules, 2.01s. `npm run lint` -> exit 0.
- Before install: build and lint failed (vite/tsc not found).
- Limitations: not a git repo; no browser run; no strict TS; no CI/ESLint/test script.
- Remaining dependencies: DT-002 (gameplay), DT-003 (architecture), DT-005 (tooling).

## DT-002 record (2026-12-24)
- Status: partial. Checkbox NOT ticked: acceptance needs pass/fail evidence for every scenario, but no browser scenario was run (starter city, pan/zoom, input, UI placement, demo sync button, showcase visits, day/dusk, reload, file-dialog import are UNVERIFIED).
- Changed files (verified to exist): `docs/GAMEPLAY_REPRO.md` (new, scenario matrix and repro steps), `src/game-rules/dt002.repro.test.ts` (new, 12 tests). No other file edited.
- Decisions: rules-level reproduction only. 10 of 12 repro tests fail on purpose. Nine show `validateCityState` (economy.ts) accepting malformed saves: Infinity balance, prototype-key definitionId, out-of-grid building, negative level, null tiles, non-string event keys, oversized unlockedGridSize, overlapping buildings, level disagreeing with xp. R11 (capped events burn their event keys) is labelled a design question, not a defect. Three more defects come from static reading only: import replaces the city without confirmation, a corrupt save is silently replaced by a starter city, `save()` swallows storage errors. No defects fixed.
- Tests run: `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> tests 7, pass 7, fail 0. `npx --yes tsx --test src/game-rules/dt002.repro.test.ts` -> tests 12, pass 2, fail 10 (expected; R10 and R12 pass). `npm run lint` -> tsc --noEmit, exit 0 (after repro file added). `npm run build` -> vite build OK, 1.42s (run before the repro file was added; not re-run for this ticket).
- Limitations: repro test is not in the documented test command; not a git repo, so no branch or commit; D2, D3, D4 not reproduced at runtime.
- Remaining dependencies: browser run of the UNVERIFIED scenarios; economy-owner ruling on R11; DT-004 moves the cases into `gameRules.test.ts` after fixes.

## DT-003 record (2026-12-24)
- Status: done. Checkbox ticked: `docs/ARCHITECTURE_AUDIT.md` exists and holds the module diagram (from all imports, no cycles found), state-ownership table, target-vs-current table, 17 prioritized defects, Phaser/React duplication check, store-to-API-route mapping, decisions and limitations.
- Changed files (verified to exist): `docs/ARCHITECTURE_AUDIT.md` (new). No source changed.
- Decisions: static audit. Top defects: `validateCityState` accepts prototype keys such as `constructor` and ends in an `as CityState` cast; debit and reward paths swallow failures silently; economy is client-authoritative; demolish refund (0.5 materials, 0.4 coins) and other constants are hardcoded outside `definitions.ts`; a corrupt save silently becomes a fresh city.
- Tests run: `npm run build` -> passed, "built in 1.11s", chunk-size warning. `npm run lint` -> passed, tsc --noEmit exit 0. `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> 7 tests, 7 pass, 0 fail.
- Limitations: no runtime behavior covered; P1 prototype-key crash and corrupt-save data loss not reproduced in browser or test; `dt002.repro.test.ts` not reviewed here; tsconfig has no strict mode, so the cast inventory is a lower bound; not a git repo. NestJS, PostgreSQL and live GitHub OAuth are not implemented.
- Remaining dependencies: DT-004 (fixes), DT-006 (docs and backlog).

  ## DT-004 record (2026-12-24)
  - Status: partial. Checkbox NOT ticked: browser P0 scenarios were never run, and D2-D4 are not fixed.
  - Changed files: `src/game-rules/economy.ts` (validateCityState hardened: finite balances, own-property definitionId, tile shape and terrain/decor, building bounds/level/overlap/unique id, unlockedGridSize <= gridSize, string event keys, ledger entry shape, level must match xp), `src/game-rules/gameRules.test.ts` (+9 regression tests, named `regression DT-004 R1..R9`), `src/game-rules/dt002.repro.test.ts` (R1-R9 moved out; R10-R12 remain).
  - Before fix: `npx --yes tsx --test src/game-rules/gameRules.test.ts src/game-rules/dt002.repro.test.ts` -> R1-R9 failed (10 fail incl. R11). After: R1-R9 pass.
  - After: `npx --yes tsx --test src/game-rules/gameRules.test.ts` -> 16 tests, 16 pass, 0 fail. `npm run lint` -> exit 0. `npm run build` -> see result in report.
  - Not fixed: D2 import without confirmation, D3 corrupt save silently replaced by starter city, D4 save() swallows storage errors (need store/UI work and a decision); R11 awaits economy-owner ruling (still fails in repro file, by design).
  - Limitations: no browser run; not a git repo; tsconfig not strict.


### DT-005 record - Engineering tooling and CI (PARTIAL, checkbox NOT ticked)
- Changed files: package.json (scripts typecheck, test, check; engines node >=22), .nvmrc (new), .github/workflows/ci.yml (new, lint/test/build), docs/DEVTOWN_SPRINT_0_TO_7.md.
- Decisions: test script runs only gameRules.test.ts (documented command); dt002.repro.test.ts excluded because R11 fails by design. CI uses `npm install --legacy-peer-deps` because there is no package-lock.json (only bun.lock) and peer conflicts exist.
- Tests run locally: `npm run lint` exit 0; `npm test` 16 pass / 0 fail; `npm run build` exit 0; `npm run check` exit 0.
- Limitations: CI workflow never executed (no push, not a git repo), so "CI is green" is unverified. No format tool (Prettier) or ESLint added (needs new dependencies; not installed). No E2E script. Dependencies not pinned (no lockfile; caret ranges). `clean` script uses rm -rf (not Windows-portable). No clean-checkout build performed.
- Remaining: add lockfile + pin, format/ESLint, E2E (Playwright), run CI remotely.


### DT-006 record - Docs alignment (PARTIAL, checkbox NOT ticked)
- Changed files: README.md (setup, script table, CI, "Not implemented", Phaser 4), AGENTS.md (verified Commands section, Phaser 4), docs/ARCHITECTURE.md (Phaser 4; progression lives in economy.ts, no progression.ts), docs/TESTING.md (npm test, real gates, Playwright not installed, coverage scope), docs/DEVTOWN_SPRINT_0_TO_7.md (this record).
- Commands run to verify: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 16 pass / 0 fail; `npx --yes tsx --test src/game-rules/gameRules.test.ts` 16 pass / 0 fail; `npm run build` exit 0 (1.21s, chunk warning); `npm run check` exit 0; `npm run dev` served HTTP 200 on http://localhost:3000 (Vite 8.4.5). Installed phaser is 4.3.0.
- Not verified: `npm run clean` (rm -rf, not run, documented as non-portable); CI workflow (never ran).
- Limitations / open risks: no decision log, issue-to-test map or asset-provenance check was produced (acceptance not fully met); `ci.yml` uses `cache: npm` without a lockfile and may fail on first run; GITHUB_INTEGRATION, SECURITY, GAME_ECONOMY and other docs were not re-audited against code; unused deps express, dotenv, @google/genai remain; D2-D4 and R11 still open; not a git repo; tsconfig not strict.
- Owner decisions needed: R11 ruling; whether to add a lockfile; whether to enable strict TS.


### DT-004 persistence addendum (Phase 3, 2026-12-24)
- Fixed D2 (import now stages via `requestImport`, replaced only after `confirmImport`; `cancelImport` leaves town and save untouched), D3 (`LocalCityRepository.load()` returns `corrupt` with the raw payload; the store backs it up under `devtown.city_state.v1.corrupt_backup.<ts>`, suspends autosave, and shows a blocking recovery dialog: download damaged data / import JSON / start new town), D4 (`save()` returns a typed result; failures raise an error toast plus a persistent banner with "Retry save").
- Rules: autosave never writes while recovery is active; starting a new town is refused if no backup was stored and the damaged data was not downloaded; importing during recovery skips confirmation (no progress to overwrite).
- Files: `src/contracts/index.ts`, `src/services/cityRepository.ts`, `src/store/useGameStore.ts`, `src/components/SaveDialogs.tsx` (new), `src/components/HudModals.tsx`, `src/App.tsx`, tests `src/services/cityRepository.test.ts`, `src/store/persistence.store.test.ts`, `src/store/persistence.recovery.test.ts`, helper `src/services/testSupport/fakeStorage.ts`, `package.json` (test script).
- Limitations: verified with node tests and a fake localStorage only. The dialogs were not exercised in a real browser (Playwright is a later phase).


---

## Sprint 0 remediation close-out (Phase 6, 2026-12-24)

Evidence run in Phase 6: `npx tsc --noEmit` exit 0 (strict). `npm test` 38 tests, 38 pass. `npx tsx --test src/game-rules/dt002.repro.test.ts` 3 pass. `npm run build` exit 0, 1.15 s, chunk warning. `npm run test:e2e` 10 passed (1.0 m), Chromium.

### Ticket status (ticked only with cited evidence)
| Ticket | Status | Evidence | Open items |
|---|---|---|---|
| DT-001 | **Done** (ticked) | `docs/BASELINE_AUDIT.md`: `npm ci` clean (tooling step), build, typecheck, tests, E2E reached the app in Chromium. Commit `b446686`. | `npm run dev` on port 3000 not re-run in Phase 6 (E2E uses Vite on port 3100). |
| DT-002 | **Done** (ticked) | `docs/GAMEPLAY_REPRO.md`: S01 to S10 pass, 27 screenshots in `docs/screenshots/`, failures reproduced and tracked (D1 to D4, R11). | Chromium only. Corrupt-save dialog and storage banner not in the browser. |
| DT-003 | Done (ticked earlier) | `docs/ARCHITECTURE_AUDIT.md` | Many audit items remain open; see `docs/ISSUE_TEST_MATRIX.md`. |
| DT-004 | **Done** (ticked) | Regression tests `regression DT-004 R1..R9`, `R11` x3, `cityRepository.test.ts`, `persistence.*.test.ts` (38/38); E2E S01 to S10 (P0 baseline scenarios). | Persistence tests not run against old code. Recovery UI not browser-verified. Audit items 3, 5 to 9, 17 open (non-P0 here). |
| DT-005 | **Not ticked** | Every CI command ran locally; `ci.yml` YAML passes yaml-lint. | **Blocked:** "CI is green" needs a GitHub remote; none exists. `actionlint`, `act`, docker unavailable. |
| DT-006 | **Not ticked** | Written: `docs/DECISION_LOG.md`, `docs/ISSUE_TEST_MATRIX.md`, `docs/ASSET_PROVENANCE.md`; updated README, AGENTS.md, ARCHITECTURE, TESTING, GAME_ECONOMY, SECURITY, GITHUB_INTEGRATION. | Depends on DT-005. Asset licenses and authorship UNKNOWN. `GAME_DESIGN`, `API_CONTRACT`, `DATABASE_SCHEMA`, `UI_GUIDELINES`, `PRODUCT_SPEC`, `ROADMAP` not re-audited. |

### Sprint 0 gate
| Requirement | Result |
|---|---|
| Audited demo reproducible | Pass (local, Chromium). |
| Critical gameplay stable | Pass for the 10 scenarios. |
| CI passes | **Not verified. Blocked: no remote.** |
| Performance baseline on target low-spec laptop or documented equivalent | **Not met.** Dev machine, headless software WebGL (`docs/PERFORMANCE_BASELINE.md`). |

### Blockers and owner decisions
See `docs/DECISION_LOG.md` "Owner decisions still needed": LICENSE and authorship, low-spec hardware, GitHub remote, unused dependencies, browsers, font hosting.

### Handoff
- Status: Blocked (gate items above). Sprint 1 not started. No remote added, nothing pushed.
- Changed modules this phase: docs and `AGENTS.md`/`README.md` only.
- Known limitations: demo mode, client-authoritative economy, Chromium only, 1.88 MB single chunk.

## Sprint 0 conditional close (Commitopia, 2026-12-24)

Product renamed to Commitopia (D-16). Ticket IDs unchanged. Evidence from branch `feature/sprint0-close-rebrand`, PR #1, commit `cfc470a`:

- Local: `npm ci` clean; `npm run typecheck` exit 0 (strict); `npm test` 42/42; `npm run build` exit 0; `npm run test:e2e` 15 passed in Chromium (S01-S10 and P01-P05).
- GitHub Actions run 51400210439 (pull_request): every step success (npm ci, typecheck, test, build, Playwright install, test:e2e).
- Regression check against defective behavior: with `LocalCityRepository.load()` mutated to turn invalid JSON into `empty`, `npm test` failed 8 tests and E2E P01 failed. The mutation was reverted.
- `npm run dev` (`vite --port=3000 --host=127.0.0.1`) returned HTTP 200 with the Commitopia title.
- Secrets scan of tracked files and all history: no matches except `.env.example`.

| Ticket | Status | Basis |
|---|---|---|
| DT-005 | **Done** [x] | Clean install, strict typecheck, tests, build, E2E and a real green GitHub Actions run. Lint is `tsc --noEmit` only: ESLint is not configured (not claimed). |
| DT-006 | **Done, conditional** [x] | Specs re-audited (GAME_ECONOMY 18 -> 20 materials, TESTING counts, ROADMAP status); decision log, issue matrix, audit classification written. Asset provenance stays UNKNOWN where unverifiable (D-22). |

| Gate requirement | Result |
|---|---|
| Reproducible demo, stable gameplay, CI | **Completed** |
| Corrupt-save and storage-failure behavior in a browser | **Completed** (P01-P05) |
| Performance on target low-spec hardware | **Deferred to Sprint 7** by owner (D-21). Not validated. |
| LICENSE file and asset authorship | **Externally blocked** (owner). UNKNOWN assets must not ship publicly. |
| Firefox/WebKit E2E, ESLint, actionlint | Not available; not claimed. |
