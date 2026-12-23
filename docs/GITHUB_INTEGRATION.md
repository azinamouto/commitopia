# Commitopia GitHub Integration

## Provider Interface

All contribution sources implement `ContributionProvider` (`src/contracts/index.ts`).

### Production Provider (NestJS backend target)
- OAuth scopes: `read:user` (and optional public `repo:status` only if explicitly authorized; never request private source-code access by default).
- Tokens encrypted and stored exclusively server-side in `GitHubAccount.encryptedToken`.
- GraphQL `contributionsCollection` for aggregate daily calendar counts (`GITHUB_CALENDAR`).
- REST/GraphQL event ingestion for individually identifiable PRs, reviews, issues, and releases (`GITHUB_EVENT`).
- Never reward the same day/activity from both calendar aggregate and event streams simultaneously.
- Respect `X-RateLimit-Remaining` and `Retry-After` headers with exponential backoff.

### Demo Provider (AI Studio Preview)
- `DemoContributionProvider` supplies deterministic, labeled sample developer activity batches.
- Clearly marked as `DEMO MODE` in UI and `source: 'DEMO'` in ledger records.
- Status: no production provider, OAuth flow or GitHub API call exists in `src/`. Everything above under "Production Provider" is a target, not implemented.
- Exercises the exact same reward calculation, daily caps, diminishing returns, and deduplication pipeline used by production.
