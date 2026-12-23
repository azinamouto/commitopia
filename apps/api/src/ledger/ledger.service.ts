import { Inject, Injectable } from '@nestjs/common';
import type { LedgerEntryKind as DbKind, Prisma } from '@prisma/client';
import { DomainError } from '../common/domain-error';
import {
  MAX_BALANCE,
  planLedger,
  type GrantResult,
  type LedgerEntryDto,
  type LedgerEntryKind,
  type LedgerGrantPort,
  type LockedCityTx,
  type TrustedGrantCaller,
  type TrustedGrantKind,
  type TrustedGrantRequest,
} from '../contracts';
import { LockedCityTxImpl, type Db } from '../database/transaction.service';
import type { ContributionType, ResourceBundle } from '../shared/domain-types';
import { bundleFromRows, emptyBundle, fromDbResource, RESOURCE_ORDER, toDbResource } from './resources';

export interface ApplyInput {
  kind: LedgerEntryKind;
  idempotencyKey: string;
  reason: string;
  /** Signed integer delta per resource. Zero entries are ignored. */
  delta: Partial<ResourceBundle>;
  transferId?: string;
  contribution?: { eventId: string; rewardedUnits: number };
}

export type ApplyResult =
  | { ok: true; replayed: boolean; entryId: string | null; balances: ResourceBundle; cityRevision: number; entry: LedgerEntryDto | null }
  | { ok: false; code: 'INSUFFICIENT_RESOURCES' | 'BALANCE_OVERFLOW' | 'INVALID_DELTA' | 'IDEMPOTENCY_CONFLICT'; resource?: string };

const CALLER_KIND: Record<TrustedGrantCaller, TrustedGrantKind> = {
  contributions: 'CONTRIBUTION_REWARD',
  'level-rewards': 'LEVEL_REWARD',
  'city-creation': 'STARTER_GRANT',
};

const KEY_FORMAT: Record<TrustedGrantKind, (cityId: string) => RegExp> = {
  CONTRIBUTION_REWARD: () => /^claim:[A-Za-z0-9_-]{1,64}:\d{1,9}$/,
  LEVEL_REWARD: (cityId) => new RegExp(`^level:${escapeRe(cityId)}:\\d{1,3}$`),
  STARTER_GRANT: (cityId) => new RegExp(`^starter:${escapeRe(cityId)}$`),
};

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type EntryWithLines = Prisma.LedgerEntryGetPayload<{ include: { lines: true; event: true } }>;

export function toLedgerEntryDto(e: EntryWithLines): LedgerEntryDto {
  return {
    id: e.id,
    createdAt: e.createdAt.toISOString(),
    kind: e.kind as LedgerEntryKind,
    reason: e.reason,
    lines: RESOURCE_ORDER.flatMap((r) => {
      const l = e.lines.find((x) => fromDbResource(x.resource) === r);
      return l ? [{ resource: r, delta: l.delta, balanceAfter: l.balanceAfter }] : [];
    }),
    ...(e.event
      ? { contribution: { type: e.event.type.toLowerCase() as ContributionType, dayKey: e.event.dayKey, units: e.rewardedUnits ?? 0 } }
      : {}),
  };
}

/**
 * The ONLY writer of ResourceBalance, LedgerEntry and LedgerLine (enforced by an architecture test).
 * Every method runs inside a transaction the caller already holds the city lock for.
 */
@Injectable()
export class LedgerService implements LedgerGrantPort {
  constructor() {}

  /** Creates the four zero balance rows for a new city. Called by city creation only. */
  async initBalances(db: Db, cityId: string): Promise<void> {
    await db.resourceBalance.createMany({
      data: RESOURCE_ORDER.map((r) => ({ cityId, resource: toDbResource(r), amount: 0 })),
    });
  }

  async balances(db: Db, cityId: string): Promise<ResourceBundle> {
    const rows = await db.resourceBalance.findMany({ where: { cityId } });
    return bundleFromRows(rows);
  }

  /**
   * Atomic debit/credit with a unique idempotency key and integer-safe arithmetic. All-or-nothing across
   * resources. Reads balances under the city lock, plans the result, then applies each change with a
   * guarded UPDATE so the CHECK constraint is never the first line of defence.
   * Does not decide game rules and never checks who the caller is: use `grant` for trusted credits.
   */
  async apply(tx: LockedCityTx, input: ApplyInput): Promise<ApplyResult> {
    const t = this.own(tx);
    const db = t.db;

    for (const r of RESOURCE_ORDER) {
      const d = input.delta[r] ?? 0;
      if (!Number.isSafeInteger(d) || Math.abs(d) > MAX_BALANCE) return { ok: false, code: 'INVALID_DELTA', resource: r };
    }

    const existing = await db.ledgerEntry.findUnique({
      where: { cityId_idempotencyKey: { cityId: t.cityId, idempotencyKey: input.idempotencyKey } },
      include: { lines: true, event: true },
    });
    if (existing) {
      const same = RESOURCE_ORDER.every((r) => {
        const line = existing.lines.find((l) => fromDbResource(l.resource) === r);
        return (line?.delta ?? 0) === (input.delta[r] ?? 0);
      }) && existing.kind === input.kind;
      if (!same) return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
      return { ok: true, replayed: true, entryId: existing.id, balances: await this.balances(db, t.cityId), cityRevision: existing.cityRevision, entry: toLedgerEntryDto(existing) };
    }

    const before = await this.balances(db, t.cityId);
    const plan = planLedger(before, input.delta);
    if (!plan.ok) return { ok: false, code: plan.code, ...(plan.resource ? { resource: plan.resource } : {}) };
    if (plan.lines.length === 0) return { ok: true, replayed: false, entryId: null, balances: before, cityRevision: t.revision, entry: null };

    const cityRevision = await t.bump();
    const lines: Array<{ resource: ReturnType<typeof toDbResource>; delta: number; balanceAfter: number }> = [];
    for (const l of plan.lines) {
      const res = toDbResource(l.resource);
      const rows = await db.$queryRaw<Array<{ amount: number }>>`
        UPDATE "ResourceBalance" SET "amount" = "amount" + ${l.delta}::integer
        WHERE "cityId" = ${t.cityId} AND "resource" = ${res}::"ResourceType"
          AND "amount" + ${l.delta}::integer >= 0 AND "amount" + ${l.delta}::integer <= ${MAX_BALANCE}::integer
        RETURNING "amount"`;
      if (rows.length === 0) {
        // Unreachable while the city lock is held; fail loudly rather than write a partial entry.
        throw new DomainError('INTERNAL_ERROR', 'Balance update rejected after planning.');
      }
      lines.push({ resource: res, delta: l.delta, balanceAfter: rows[0]!.amount });
    }

    const created = await db.ledgerEntry.create({
      data: {
        cityId: t.cityId,
        kind: input.kind as DbKind,
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        cityRevision,
        transferId: input.transferId ?? null,
        eventId: input.contribution?.eventId ?? null,
        rewardedUnits: input.contribution?.rewardedUnits ?? null,
        lines: { create: lines },
      },
      include: { lines: true, event: true },
    });
    return { ok: true, replayed: false, entryId: created.id, balances: plan.after, cityRevision, entry: toLedgerEntryDto(created) };
  }

  /**
   * Trusted internal credit. Not reachable from any controller: the caller must name one of three
   * internal subsystems, the kind and key format must match that subsystem, and an architecture test
   * fails if any other source file calls `.grant(`. Amounts are non-negative; overflow is rejected, never clamped.
   */
  async grant(caller: TrustedGrantCaller, tx: LockedCityTx, request: TrustedGrantRequest): Promise<GrantResult> {
    const expectedKind = CALLER_KIND[caller] as TrustedGrantKind | undefined;
    if (expectedKind === undefined || expectedKind !== request.kind) return { ok: false, code: 'UNTRUSTED_CALLER' };
    if (!KEY_FORMAT[request.kind](tx.cityId).test(request.idempotencyKey)) return { ok: false, code: 'INVALID_DELTA' };
    let positive = false;
    for (const r of RESOURCE_ORDER) {
      const d = request.delta[r] ?? 0;
      if (!Number.isSafeInteger(d) || d < 0) return { ok: false, code: 'INVALID_DELTA' };
      if (d > 0) positive = true;
    }
    if (!positive) return { ok: false, code: 'INVALID_DELTA' };

    const res = await this.apply(tx, {
      kind: request.kind,
      idempotencyKey: request.idempotencyKey,
      reason: request.reason,
      delta: request.delta,
      ...(request.contribution ? { contribution: request.contribution } : {}),
    });
    if (!res.ok) return { ok: false, code: res.code === 'INSUFFICIENT_RESOURCES' ? 'INVALID_DELTA' : res.code };
    return { ok: true, replayed: res.replayed, entryId: res.entryId!, balances: res.balances, cityRevision: res.cityRevision };
  }

  /** Both legs of a treasury transfer (empty when the transferId was never used). */
  async transferLegs(db: Db, transferId: string): Promise<Array<{ cityId: string; kind: LedgerEntryKind; delta: ResourceBundle }>> {
    const rows = await db.ledgerEntry.findMany({ where: { transferId }, include: { lines: true } });
    return rows.map((e) => {
      const delta = emptyBundle();
      for (const l of e.lines) delta[fromDbResource(l.resource)] = l.delta;
      return { cityId: e.cityId, kind: e.kind as LedgerEntryKind, delta };
    });
  }

  private own(tx: LockedCityTx): LockedCityTxImpl {
    if (!(tx instanceof LockedCityTxImpl)) throw new DomainError('INTERNAL_ERROR', 'Ledger called without a city lock.');
    return tx;
  }
}

export { emptyBundle };
