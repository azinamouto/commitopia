import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { DomainError } from '../common/domain-error';
import type { ApiRequest } from '../common/request-context';
import type { LedgerEntryDto, LedgerEntryKind, Page } from '../contracts';
import { PrismaService } from '../database/prisma.service';
import { toLedgerEntryDto } from './ledger.service';
import type { LedgerEntryKind as DbKind } from '@prisma/client';

const KINDS: readonly string[] = ['BUILD', 'UPGRADE', 'DEMOLISH_REFUND', 'EXPAND', 'CONTRIBUTION_REWARD', 'LEVEL_REWARD', 'STARTER_GRANT', 'TREASURY_TRANSFER_OUT', 'TREASURY_TRANSFER_IN'];

function bad(path: string, issue: string): DomainError {
  return new DomainError('VALIDATION_FAILED', 'The request is not valid.', { details: [{ path, issue }] });
}

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url');
}

export function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  const i = raw.indexOf('|');
  const createdAt = new Date(raw.slice(0, i));
  const id = raw.slice(i + 1);
  if (i < 0 || Number.isNaN(createdAt.getTime()) || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw bad('cursor', 'invalid cursor');
  return { createdAt, id };
}

@Controller('ledger')
export class LedgerController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Keyset pagination on (createdAt, id), newest first. Only the caller's city. Reads take no lock. */
  @Get()
  async list(@Req() req: ApiRequest, @Query() query: Record<string, unknown>): Promise<Page<LedgerEntryDto>> {
    for (const k of Object.keys(query)) if (!['limit', 'cursor', 'kind'].includes(k)) throw bad(k, 'unknown query parameter');
    let limit = 50;
    if (query.limit !== undefined) {
      const n = typeof query.limit === 'string' && /^\d{1,3}$/.test(query.limit) ? Number(query.limit) : NaN;
      if (!(n >= 1 && n <= 100)) throw bad('limit', 'must be an integer from 1 to 100');
      limit = n;
    }
    if (query.kind !== undefined && (typeof query.kind !== 'string' || !KINDS.includes(query.kind))) throw bad('kind', 'unknown ledger kind');
    if (query.cursor !== undefined && typeof query.cursor !== 'string') throw bad('cursor', 'invalid cursor');
    const cursor = typeof query.cursor === 'string' ? decodeCursor(query.cursor) : null;

    const city = await this.prisma.city.findUnique({ where: { ownerId: req.auth!.userId }, select: { id: true } });
    if (!city) throw new DomainError('NOT_FOUND', 'Not found.');
    const rows = await this.prisma.ledgerEntry.findMany({
      where: {
        cityId: city.id,
        ...(query.kind ? { kind: query.kind as DbKind } : {}),
        ...(cursor ? { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { lines: true, event: true },
    });
    const items = rows.slice(0, limit);
    const last = items[items.length - 1];
    return {
      items: items.map((e) => ({ ...toLedgerEntryDto(e), kind: e.kind as LedgerEntryKind })),
      nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
    };
  }
}
