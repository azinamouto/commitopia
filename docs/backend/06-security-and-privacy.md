# 06. Authorization, Privacy and Security Requirements

Status: PROPOSED. Requirements below are testable; section 9 maps them to tests. Extends `docs/SECURITY.md` without replacing it.

## 1. Assets and trust boundaries

| Asset | Where | Who may read | Who may write |
|---|---|---|---|
| GitHub access and refresh tokens | `GitHubAccount` (encrypted) | `github` module at sync time only | `auth`, `github` |
| Session tokens | Cookie; DB stores SHA-256 | `auth` | `auth` |
| Balances, ledger | `ResourceBalance`, `Ledger*` | Owner (via API) | `ledger` module only |
| GitHub identity (login, numeric id) | `GitHubAccount` | Owner; never public | `auth` |
| Contribution history | `ContributionEvent` | Owner | `contributions` |
| City layout | `City*` | Owner; public projection if `isPublic` | `city` |

Trust boundaries: browser to API (untrusted input), API to GitHub (untrusted responses), API to database (trusted but constrained by role and constraints). Everything from the browser is intent only.

## 2. Authentication and sessions

- Session cookie `__Host-commitopia_session`: `HttpOnly; Secure; SameSite=Lax; Path=/`; no `Domain`. Value is 32 random bytes (base64url). DB stores SHA-256 only, so a database read cannot be replayed as a cookie.
- Idle timeout 7 days, absolute lifetime 30 days. Each request updates `lastSeenAt` at most once a minute. Logout and account unlink revoke; credential reauth rotates the id.
- CSRF: SameSite=Lax plus `Origin` check against `PUBLIC_ORIGIN` plus `X-CSRF-Token` (HMAC of the session id with `Session.csrfSecret`) on all non-GET requests. State-changing GETs do not exist (the OAuth callback changes state but is protected by the single-use `state` bound to a flow cookie).
- OAuth: `state` and PKCE as in 05. Fixed `redirect_uri`. `returnTo` allow-list: relative path only.
- Test identities (`/test/session`) are a separate Nest module imported only when `AUTH_TEST_IDENTITY_ENABLED=true`; config validation fails the boot in production if it is set. Test sessions are flagged in the session row and `SessionDto.testIdentity`; they cannot link a real GitHub account and never receive contribution rewards from a real provider.

## 3. Authorization

- Deny by default. Controllers are public only when explicitly decorated `@Public()` (health, catalog, session probe, OAuth start and callback, public town).
- Ownership is derived from the session, not the request. City routes carry no city id. Building routes carry a building id, loaded with `WHERE id = $id AND cityId = $sessionCityId`. A miss is `404`.
- Public town reads use a dedicated query that selects only whitelisted columns (`PublicTownDto`). They never `include` relations that contain owner data. A snapshot test asserts the serialized key set.
- No admin API in alpha. Operational changes go through migrations and scripts run by operators with a different database role.
- Sprint 6 (teams) adds roles on a city (owner, builder, viewer). The `city` module takes a `CityAccess` object from a guard (`{ cityId, role }`) so adding roles does not touch handlers; alpha always supplies `owner`.

## 4. Privacy and data minimization

### What is collected and why

| Data | Purpose | Retention |
|---|---|---|
| GitHub numeric id, login, avatar URL, display name | Identity, UI | Until account deletion |
| Encrypted tokens | Run syncs | Until unlink, reauth failure, or deletion |
| Granted scopes | Show what the app can do | Same |
| Per-claim record: type, UTC day, quantity, public repo full name (for public repos), generated summary | Explain rewards, dedupe | Until account deletion (keyed hash survives, section 6) |
| Daily usage counters | Caps | Until account deletion |
| Session: user agent (truncated), timestamps | Security | Until expiry, then deleted |
| Request logs: request id, internal user id, route, status | Operations | 30 days |

### What is never collected

Email address, commit messages, SHAs, diffs, file paths, PR or issue titles and bodies, repository contents, private repository names, IP addresses in the database, organization membership, followers, or anything else not listed above.

### Private activity

Private contribution counts (if the player enabled the optional `read:user` scope and shares private counts on GitHub) are stored as anonymous per-day values only, and only affect the active-day bonus. They are never itemized, never named, and never shown on a public town.

### Public towns

Opt-in (`isPublic` defaults to false). Public payload: slug, city name, display name, level, grid, tiles, buildings. It contains no GitHub login, repository, balance, ledger, contribution counts, timestamps of syncs, or achievements tied to repositories. Setting the city private takes effect on the next request; there is no caching beyond 30 seconds.

### Consent surface

Before sign-in the UI shows the permission summary (`GitHubPermissionSummary`): "Commitopia reads your public GitHub activity counts. It cannot read your code or private repositories. Optional: allow reading private contribution counts (numbers only)." The optional step is separate and can be revoked at any time by unlinking.

## 5. Secrets and cryptography

- Secrets only from environment or the host's secret store. `.env.example` has names, no values. A CI check fails on committed strings matching `ghp_`, `gho_`, `ghu_`, `ghr_`, `github_pat_`, and PEM headers.
- Token encryption: AES-256-GCM, random 96-bit IV per value, key version prefix, authenticated; keys are 32 random bytes. Key rotation procedure in 07. Decryption failures are errors, never silently ignored.
- Logging: a redaction list (`authorization`, `cookie`, `set-cookie`, `access_token`, `refresh_token`, `client_secret`, `code`, `code_verifier`, `state`). A test logs a request containing each and asserts the output contains none.
- Database roles: `commitopia_migrate` (DDL, used only by the migrate step) and `commitopia_app` (DML only, no DDL, no TRUNCATE). Created in the provisioning script, not in migrations.
- Transport: HTTPS only in production, HSTS, `helmet` defaults, a strict `Content-Security-Policy` for the API's JSON responses. The static client's CSP is a client concern.

## 6. Unlink and deletion

| Action | Effect | Kept |
|---|---|---|
| Logout | Session revoked | Everything else |
| Unlink GitHub (`DELETE /auth/github/link`) | Grant deleted at GitHub (best effort), tokens deleted, link removed, scheduled syncs stop | City, ledger, claims (needed so relinking cannot re-earn), user |
| Delete account (`DELETE /account`, typed confirmation) | See below | `ClaimTombstone` hashes only |

Delete procedure, one transaction (after revoking the GitHub grant):

1. Re-check the confirmation text. Mark `User.deletedAt`.
2. Insert `ClaimTombstone` for each claim: `HMAC-SHA256(CLAIM_TOMBSTONE_SECRET, githubUserId || ':' || claimKey)`. The hash cannot be reversed to a GitHub account without the secret.
3. `SET LOCAL commitopia.allow_ledger_delete = 'on'`; delete the user (cascades to sessions, GitHub account, city and children, ledger, events, usage, achievements).
4. Commit. Append a non-identifying log line (`account_deleted`, random id).

Before applying a new claim, the sync also checks `ClaimTombstone` for the same HMAC, so a deleted-and-recreated account cannot re-earn old activity. Backups age out per the backup retention policy (DT-407 states the period); deletion in the live database is immediate. This is stated honestly in the privacy text.

## 7. Abuse and denial-of-service controls

- Request body limit 100 KB (import-layout up to 100 KB; 400 placements fit).
- All list endpoints have `limit` max 100 and keyset cursors.
- Per-route throttling (03). Account creation is rate-limited by the sign-in start limit.
- GitHub calls: bounded pages, bounded observations per sync, circuit breaker after 5 consecutive failures (job `FAILED`, 15 minute pause for new jobs).
- Statement timeouts and lock timeouts (04). A slow query cannot hold a city lock indefinitely.
- Sync coalescing prevents a user from multiplying GitHub load.

## 8. Threat model summary (STRIDE-ish, alpha scope)

| Threat | Control | Test |
|---|---|---|
| Forged balance or reward (client sends totals) | No such fields; `forbidNonWhitelisted`; grants only inside server modules | Request with extra fields returns 400; import-layout with `resources` returns 400 |
| Replay of a reward | High-water mark, ledger key, unique constraint | Replay sync twice: second pays 0 |
| Double spend by parallel requests | City row lock, guarded UPDATE, CHECK | 50 parallel builds with funds for 3: exactly 3 succeed |
| IDOR on buildings or ledger | Session-derived city, 404 on miss | User B requests A's building id: 404 |
| CSRF on commands | Origin check, CSRF header, SameSite | Cross-origin request: 403 |
| OAuth login CSRF / code injection | Single-use hashed `state`, PKCE, fixed redirect, flow cookie | Tampered state: `GITHUB_STATE_MISMATCH` |
| Open redirect via `returnTo` | Relative-path allow-list | `//evil.example` becomes `/` |
| Token theft from DB | AES-GCM with key outside DB; refresh rotation | Dump contains no plaintext token |
| Token leakage in logs/errors | Redaction, no raw upstream bodies | Log capture test |
| Session theft from DB | Only hash stored | Hash cannot be used as cookie |
| Public town leaks private data | Whitelist projection | Key-set snapshot |
| Enumeration of private towns | Same 404 for missing and private | Response equality test |
| Test identity left on in production | Boot check, separate module | Boot test with flag and production env fails |
| SQL injection | Prisma parameterization; raw queries only with tagged templates | Lint rule bans `$queryRawUnsafe`/`$executeRawUnsafe` |
| GitHub rate-limit ban | Sequential, backoff, `retry-after` | Fake gateway returns 403 with `retry-after`; job reschedules |
| Malicious GitHub data (huge strings, odd ids) | Key regexes, length caps, enum checks | Fuzz fixtures through `claimKey` and normalizer |

## 9. Requirement IDs (for acceptance mapping)

`SEC-01` cookie flags. `SEC-02` CSRF. `SEC-03` deny-by-default. `SEC-04` ownership from session. `SEC-05` public projection whitelist. `SEC-06` token encryption. `SEC-07` log redaction. `SEC-08` test identity isolation. `SEC-09` no negative balance. `SEC-10` idempotent grants. `SEC-11` least-privilege scopes. `SEC-12` data minimization (no titles, messages, SHAs). `SEC-13` unlink and deletion behavior. `SEC-14` DB role separation. `SEC-15` rate limiting. `SEC-16` secrets scan in CI. 08 attaches each to a ticket.
