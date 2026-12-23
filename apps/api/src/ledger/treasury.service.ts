import { Inject, Injectable } from '@nestjs/common';
import type { ResourceBundle } from '../shared/domain-types';
import type { TreasuryPort, TreasuryTransferRequest, TreasuryTransferResult } from '../contracts';
import { DomainError } from '../common/domain-error';
import { TransactionService } from '../database/transaction.service';
import { LedgerService } from './ledger.service';
import { RESOURCE_ORDER } from './resources';

const KEY = /^[A-Za-z0-9_-]{8,64}$/;
const TRANSFERABLE: readonly string[] = ['materials', 'coins', 'research'];

type Failure = Extract<TreasuryTransferResult, { ok: false }>['code'];

class TransferAbort extends Error {
  constructor(readonly code: Failure) {
    super(code);
  }
}

function negate(a: Partial<ResourceBundle>): Partial<ResourceBundle> {
  const out: Partial<ResourceBundle> = {};
  for (const r of RESOURCE_ORDER) if (a[r]) out[r] = -a[r]!;
  return out;
}

/**
 * Atomic team-treasury transfer primitive. Two ledger entries (OUT on the source, IN on the destination)
 * share one deterministic transferId (`xfer:<idempotencyKey>`); a partial unique index allows exactly
 * one OUT and one IN per transferId, so a retry, even a concurrent one, can never move money twice.
 * Cities are locked in ascending id order, so opposite transfers cannot deadlock.
 * Not an HTTP route: authorization (who may spend a treasury) belongs to the team module (Sprint 6).
 */
@Injectable()
export class TreasuryService implements TreasuryPort {
  constructor(
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
  ) {}

  async transfer(request: TreasuryTransferRequest): Promise<TreasuryTransferResult> {
    if (!KEY.test(request.idempotencyKey)) return { ok: false, code: 'INVALID_DELTA' };
    if (request.fromCityId === request.toCityId) return { ok: false, code: 'SAME_CITY' };
    const amount: Partial<ResourceBundle> = {};
    for (const r of RESOURCE_ORDER) {
      const v = (request.amount as Partial<ResourceBundle>)[r];
      if (v === undefined) continue;
      if (!TRANSFERABLE.includes(r) || !Number.isSafeInteger(v) || v < 0) return { ok: false, code: 'INVALID_DELTA' };
      if (v > 0) amount[r] = v;
    }
    if (Object.keys(amount).length === 0) return { ok: false, code: 'INVALID_DELTA' };
    const transferId = `xfer:${request.idempotencyKey}`;
    const outDelta = negate(amount);

    try {
      return await this.transactions.runLockedMany([request.fromCityId, request.toCityId], async (txs): Promise<TreasuryTransferResult> => {
        const from = txs.get(request.fromCityId)!;
        const to = txs.get(request.toCityId)!;

        const legs = await this.ledger.transferLegs(from.db, transferId);
        if (legs.length > 0) {
          const out = legs.find((l) => l.kind === 'TREASURY_TRANSFER_OUT');
          const inn = legs.find((l) => l.kind === 'TREASURY_TRANSFER_IN');
          const same =
            legs.length === 2 && out?.cityId === request.fromCityId && inn?.cityId === request.toCityId &&
            RESOURCE_ORDER.every((r) => out.delta[r] === (outDelta[r] ?? 0) && inn.delta[r] === (amount[r] ?? 0));
          if (!same) return { ok: false, code: 'IDEMPOTENCY_CONFLICT' };
          return { ok: true, replayed: true, transferId, fromBalances: await this.ledger.balances(from.db, from.cityId), toBalances: await this.ledger.balances(to.db, to.cityId) };
        }

        const out = await this.ledger.apply(from, { kind: 'TREASURY_TRANSFER_OUT', idempotencyKey: `${transferId}:out`, reason: request.reason, delta: outDelta, transferId });
        if (!out.ok) throw new TransferAbort(out.code);
        const inn = await this.ledger.apply(to, { kind: 'TREASURY_TRANSFER_IN', idempotencyKey: `${transferId}:in`, reason: request.reason, delta: amount, transferId });
        // A failed credit (overflow) rolls the debit back with it.
        if (!inn.ok) throw new TransferAbort(inn.code === 'INSUFFICIENT_RESOURCES' ? 'INVALID_DELTA' : inn.code);
        return { ok: true, replayed: false, transferId, fromBalances: out.balances, toBalances: inn.balances };
      });
    } catch (e) {
      if (e instanceof TransferAbort) return { ok: false, code: e.code };
      if (e instanceof DomainError && e.code === 'NOT_FOUND') return { ok: false, code: 'UNKNOWN_CITY' };
      throw e;
    }
  }
}
