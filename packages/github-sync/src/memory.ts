// In-memory reference implementations of the ports. They exist for tests and as an executable
// statement of each port's contract (per-account lock, rollback on error, unique ledger key,
// one active job per account, compare-and-set job updates). S4 implements the real ones on PostgreSQL.

import type {
  AuthFlowRecord, AuthFlowStorePort, ClaimStorePort, ClaimTx, GitHubCredentials, LedgerGrantResult,
  SyncJobStorePort, TokenVaultPort,
} from './ports';
import { isActive, leaseJob, type SyncJob } from './syncJob';
import type { ClaimDecision, ContributionType, DailyUsage, LedgerGrantRequest, Observation, ResourceBundle } from './types';

interface ClaimRow {
  observedQuantity: number;
  consumedQuantity: number;
  rewardedUnits: number;
  cappedUnits: number;
  type: ContributionType;
  dayKey: string;
  source: string;
  summary: string | null;
}

interface AccountState {
  claims: Map<string, ClaimRow>;
  usage: Record<string, Partial<Record<ContributionType, number>>>;
  ledger: Map<string, LedgerGrantRequest>;
  balance: ResourceBundle;
  lastSyncAt: Date | null;
}

const clone = <T>(v: T): T => structuredClone(v);

export class MemoryClaimStore implements ClaimStorePort {
  private readonly accounts = new Map<string, AccountState>();
  private readonly locks = new Map<string, Promise<unknown>>();
  /** Test hook: throw inside a transaction after N grants to simulate a crash. */
  failAfterGrants: number | null = null;
  maxConcurrentTx = 0;
  private activeTx = 0;

  state(accountId: string): AccountState {
    let s = this.accounts.get(accountId);
    if (!s) {
      s = { claims: new Map(), usage: {}, ledger: new Map(), balance: { materials: 0, coins: 0, research: 0, xp: 0 }, lastSyncAt: null };
      this.accounts.set(accountId, s);
    }
    return s;
  }

  setLastSync(accountId: string, at: Date | null): void {
    this.state(accountId).lastSyncAt = at;
  }

  async lastSuccessfulSyncAt(accountId: string): Promise<Date | null> {
    return this.state(accountId).lastSyncAt;
  }

  async transaction<T>(accountId: string, fn: (tx: ClaimTx) => Promise<T>): Promise<T> {
    const prev = this.locks.get(accountId) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(async () => {
      this.activeTx += 1;
      this.maxConcurrentTx = Math.max(this.maxConcurrentTx, this.activeTx);
      const live = this.state(accountId);
      const working = clone(live); // rollback = discard the copy
      let grants = 0;
      try {
        const tx: ClaimTx = {
          loadConsumed: async (keys) => new Map(keys.map((k) => [k, working.claims.get(k)?.consumedQuantity ?? 0])),
          loadDailyUsage: async (days) => {
            const out: Record<string, Partial<Record<ContributionType, number>>> = {};
            for (const d of days) if (working.usage[d]) out[d] = { ...working.usage[d] };
            return out;
          },
          grant: async (req: LedgerGrantRequest): Promise<LedgerGrantResult> => {
            if (this.failAfterGrants !== null && grants >= this.failAfterGrants) throw new Error('simulated crash');
            grants += 1;
            const existing = working.ledger.get(req.idempotencyKey);
            if (existing) return { status: 'duplicate', ledgerEntryId: req.idempotencyKey };
            working.ledger.set(req.idempotencyKey, req);
            for (const k of ['materials', 'coins', 'research', 'xp'] as const) working.balance[k] += req.reward[k] ?? 0;
            return { status: 'granted', ledgerEntryId: req.idempotencyKey };
          },
          recordDecisions: async (decisions: readonly ClaimDecision[], usageAfter: DailyUsage, observations: readonly Observation[]) => {
            const byKey = new Map(observations.map((o) => [o.claimKey, o]));
            for (const d of decisions) {
              const prev = working.claims.get(d.claimKey);
              const o = byKey.get(d.claimKey);
              working.claims.set(d.claimKey, {
                observedQuantity: Math.max(prev?.observedQuantity ?? 0, d.observedQuantity),
                consumedQuantity: Math.max(prev?.consumedQuantity ?? 0, d.consumedQuantity),
                rewardedUnits: (prev?.rewardedUnits ?? 0) + d.rewardedUnits,
                cappedUnits: (prev?.cappedUnits ?? 0) + d.cappedUnits,
                type: d.type, dayKey: d.dayKey, source: d.source, summary: o?.summary ?? prev?.summary ?? null,
              });
            }
            for (const [day, byType] of Object.entries(usageAfter)) working.usage[day] = { ...byType };
          },
        };
        const result = await fn(tx);
        this.accounts.set(accountId, working); // commit
        return result;
      } finally {
        this.activeTx -= 1;
      }
    });
    this.locks.set(accountId, run);
    return run;
  }
}

export class MemoryJobStore implements SyncJobStorePort {
  readonly jobs = new Map<string, SyncJob>();

  async findActive(accountId: string): Promise<SyncJob | null> {
    for (const j of this.jobs.values()) if (j.accountId === accountId && isActive(j)) return clone(j);
    return null;
  }
  async insert(job: SyncJob): Promise<boolean> {
    for (const j of this.jobs.values()) if (j.accountId === job.accountId && isActive(j)) return false;
    this.jobs.set(job.id, clone({ ...job, version: 1 }));
    return true;
  }
  async update(job: SyncJob): Promise<SyncJob | null> {
    const cur = this.jobs.get(job.id);
    if (!cur || cur.version !== job.version) return null;
    const next = clone({ ...job, version: job.version + 1 });
    this.jobs.set(job.id, next);
    return clone(next);
  }
  async claimDue(now: Date, owner: string, leaseMs: number): Promise<SyncJob | null> {
    const sorted = [...this.jobs.values()].sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
    for (const j of sorted) {
      const leased = leaseJob(j, owner, now, leaseMs);
      if (leased) {
        const next = { ...leased, version: j.version + 1 };
        this.jobs.set(j.id, clone(next));
        return clone(next);
      }
    }
    return null;
  }
  async latest(accountId: string): Promise<SyncJob | null> {
    const mine = [...this.jobs.values()].filter((j) => j.accountId === accountId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return mine[0] ? clone(mine[0]) : null;
  }
}

export class MemoryVault implements TokenVaultPort {
  readonly creds = new Map<string, GitHubCredentials>();
  readonly reauth = new Set<string>();
  async getCredentials(accountId: string): Promise<GitHubCredentials | null> {
    if (this.reauth.has(accountId)) return null;
    return this.creds.get(accountId) ?? null;
  }
  async markReauthRequired(accountId: string): Promise<void> {
    this.reauth.add(accountId);
  }
}

export class MemoryAuthFlowStore implements AuthFlowStorePort {
  readonly flows = new Map<string, AuthFlowRecord>();
  async save(flow: AuthFlowRecord): Promise<void> {
    this.flows.set(flow.stateHash, flow);
  }
  async take(stateHash: string): Promise<AuthFlowRecord | null> {
    const f = this.flows.get(stateHash) ?? null;
    this.flows.delete(stateHash);
    return f;
  }
}
