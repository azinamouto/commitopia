import { GitHubClient, type FetchLike } from '../src/client';
import { applyObservations } from '../src/ingest';
import { MemoryClaimStore, MemoryJobStore, MemoryVault } from '../src/memory';
import { normalizeSnapshot } from '../src/normalize';
import { syncWindow } from '../src/policy';
import { fetchContributions } from '../src/provider';
import { DEFAULT_REWARD_RULES } from '../src/rules';
import type { RunnerDeps } from '../src/runner';
import type { ResourceBundle } from '../src/types';
import { NOW, baselineData, createFakeGitHub, type FakeData } from '../fixtures/github';

export const ACCOUNT = 'acct-1';

export function zero(): ResourceBundle {
  return { materials: 0, coins: 0, research: 0, xp: 0 };
}

export async function importAll(store: MemoryClaimStore, data: FakeData, now: Date = NOW, hasPrev = false, accountId = ACCOUNT) {
  const { fetch } = createFakeGitHub({ data });
  const client = new GitHubClient({ fetch, token: 'gho_TESTTOKENTESTTOKENTESTTOKENTESTTOKEN12', now: () => now });
  const snapshot = await fetchContributions(client, syncWindow(now, hasPrev));
  const { observations } = normalizeSnapshot(snapshot);
  return applyObservations(store, accountId, observations, DEFAULT_REWARD_RULES);
}

export function runnerSetup(data: FakeData = baselineData(), fetchOverride?: FetchLike) {
  const claims = new MemoryClaimStore();
  const jobs = new MemoryJobStore();
  const vault = new MemoryVault();
  vault.creds.set(ACCOUNT, { accessToken: 'gho_TESTTOKENTESTTOKENTESTTOKENTESTTOKEN12', githubUserId: data.viewer.databaseId, login: data.viewer.login, grantedScopes: ['offline_access'] });
  const fake = createFakeGitHub({ data });
  let clock = new Date(NOW);
  const deps: RunnerDeps = { jobs, claims, vault, fetch: fetchOverride ?? fake.fetch, now: () => new Date(clock) };
  return { claims, jobs, vault, fake, deps, setNow: (d: Date) => { clock = d; }, now: () => new Date(clock) };
}
