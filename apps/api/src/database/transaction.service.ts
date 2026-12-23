import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainError } from '../common/domain-error';
import type { LockedCityTx, TransactionPort } from '../contracts';
import { PrismaService } from './prisma.service';

export type Db = Prisma.TransactionClient;

/**
 * Concrete lock proof. Created only by TransactionService. `revision` is the city revision visible to
 * the caller; `bump()` raises it by exactly one per transaction, however many writers call it.
 */
export class LockedCityTxImpl implements LockedCityTx {
  private bumped = false;

  constructor(
    readonly db: Db,
    readonly cityId: string,
    public revision: number,
  ) {}

  /** Idempotent within a transaction: the first call increments the stored revision, later calls reuse it. */
  async bump(): Promise<number> {
    if (!this.bumped) {
      const rows = await this.db.$queryRaw<Array<{ revision: number }>>`
        UPDATE "City" SET "revision" = "revision" + 1, "updatedAt" = now() WHERE "id" = ${this.cityId} RETURNING "revision"`;
      this.revision = rows[0]!.revision;
      this.bumped = true;
    }
    return this.revision;
  }

  get hasBumped(): boolean {
    return this.bumped;
  }
}

const MAX_ATTEMPTS = 3;

function pgCode(e: unknown): string | undefined {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    const meta = e.meta as { code?: unknown } | undefined;
    if (typeof meta?.code === 'string') return meta.code;
    if (e.code === 'P2034') return '40001';
  }
  const msg = e instanceof Error ? e.message : '';
  if (msg.includes('55P03') || /lock timeout/i.test(msg)) return '55P03';
  if (msg.includes('40P01') || /deadlock detected/i.test(msg)) return '40P01';
  return undefined;
}

@Injectable()
export class TransactionService implements TransactionPort {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * One READ COMMITTED transaction holding the city row lock. Deadlock and serialization failures are
   * retried (3 attempts, jittered); a lock timeout becomes COMMAND_IN_PROGRESS so the client retries.
   */
  async runLocked<T>(cityId: string, fn: (tx: LockedCityTx) => Promise<T>): Promise<T> {
    return this.withRetry(() =>
      this.prisma.$transaction(
        async (db) => {
          await this.setTimeouts(db);
          const rows = await db.$queryRaw<Array<{ revision: number }>>`SELECT "revision" FROM "City" WHERE "id" = ${cityId} FOR UPDATE`;
          if (rows.length === 0) throw new DomainError('NOT_FOUND', 'Not found.');
          return fn(new LockedCityTxImpl(db, cityId, rows[0]!.revision));
        },
        { timeout: 8000, maxWait: 3000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      ),
    );
  }

  /** Locks several cities in ascending id order (the lock order rule), for treasury transfers. */
  async runLockedMany<T>(cityIds: readonly string[], fn: (txs: Map<string, LockedCityTxImpl>) => Promise<T>): Promise<T> {
    const ordered = [...new Set(cityIds)].sort();
    return this.withRetry(() =>
      this.prisma.$transaction(
        async (db) => {
          await this.setTimeouts(db);
          const txs = new Map<string, LockedCityTxImpl>();
          for (const id of ordered) {
            const rows = await db.$queryRaw<Array<{ revision: number }>>`SELECT "revision" FROM "City" WHERE "id" = ${id} FOR UPDATE`;
            if (rows.length === 0) throw new DomainError('NOT_FOUND', 'Not found.');
            txs.set(id, new LockedCityTxImpl(db, id, rows[0]!.revision));
          }
          return fn(txs);
        },
        { timeout: 8000, maxWait: 3000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      ),
    );
  }

  /** Plain transaction without a city lock (city creation, where the row does not exist yet). */
  async run<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    return this.withRetry(() =>
      this.prisma.$transaction(async (db) => {
        await this.setTimeouts(db);
        return fn(db);
      }, { timeout: 8000, maxWait: 3000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }),
    );
  }

  private async setTimeouts(db: Db): Promise<void> {
    await db.$executeRawUnsafe(`SET LOCAL lock_timeout = '3s'`);
    await db.$executeRawUnsafe(`SET LOCAL statement_timeout = '5s'`);
  }

  private async withRetry<T>(attempt: () => Promise<T>): Promise<T> {
    for (let i = 1; ; i += 1) {
      try {
        return await attempt();
      } catch (e) {
        const code = pgCode(e);
        if ((code === '40P01' || code === '40001') && i < MAX_ATTEMPTS) {
          await new Promise((r) => setTimeout(r, 10 + Math.random() * 40 * i));
          continue;
        }
        if (code === '55P03' || code === '40P01' || code === '40001') {
          throw new DomainError('COMMAND_IN_PROGRESS', 'Another command is running for this city. Retry shortly.', { retryAfterSeconds: 1 });
        }
        throw e;
      }
    }
  }
}
