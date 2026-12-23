import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CLOCK, type Clock } from '../common/clock';
import { DomainError } from '../common/domain-error';
import {
  ERROR_HTTP_STATUS,
  type ApiErrorCode,
  type CityDto,
  type CitySnapshotDto,
  type CommandResultDto,
  type ImportLayoutResultDto,
  type LedgerEntryDto,
  type PublicTownDto,
} from '../contracts';
import { LockedCityTxImpl, TransactionService, type Db } from '../database/transaction.service';
import { PrismaService } from '../database/prisma.service';
import { LedgerService } from '../ledger/ledger.service';
import type { BuildingId, CityState, PlacedBuilding } from '../shared/domain-types';
import {
  BUILDING_DEFINITIONS,
  GAME_RULES_VERSION,
  INITIAL_RESOURCES,
  createStarterCityState,
  demolishBuilding,
  expandTerritory,
  placeBuilding,
  relocateBuilding,
  rotateBuilding,
  upgradeBuilding,
} from '../shared/game-rules';
import { awardKey, newStepContext, runRule, type StepContext } from './command-steps';
import { footprintCells, fromDbBuilding, projectState, toBuildingDto, toDbStatus, toTileDto } from './city.mapper';

export interface CommandInput {
  userId: string;
  idempotencyKey: string;
  /** SHA-256 of method + route + canonical body; detects "same key, different request". */
  requestHash: string;
  expectedRevision: number;
  successStatus: number;
}

export interface CommandReply<T = CommandResultDto> {
  status: number;
  body: T;
  replayed: boolean;
}

type Plan = (ctx: StepContext, nowMs: number) => { failure: { code: ApiErrorCode; message: string } } | { extra?: Record<string, unknown>; noChange?: boolean };

type StoredResponse = { ok: true; body: unknown } | { ok: false; code: ApiErrorCode; message: string };

const SLUG_CLEAN = /[^a-z0-9-]+/g;

function ruleFailure(f: { code: ApiErrorCode; message: string }): { failure: { code: ApiErrorCode; message: string } } {
  return { failure: { code: f.code, message: f.message } };
}

@Injectable()
export class CityService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TransactionService) private readonly transactions: TransactionService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // ------------------------------------------------------------------ creation and lookup

  async cityIdOf(userId: string): Promise<string> {
    const city = await this.prisma.city.findUnique({ where: { ownerId: userId }, select: { id: true } });
    if (!city) throw new DomainError('NOT_FOUND', 'Not found.');
    return city.id;
  }

  /** Creates the personal city and its starter grant exactly once per user (unique ownerId). */
  async ensureCity(userId: string, usernameHint: string): Promise<string> {
    const existing = await this.prisma.city.findUnique({ where: { ownerId: userId }, select: { id: true } });
    if (existing) return existing.id;
    try {
      return await this.transactions.run((db) => this.createStarterCity(db, userId, usernameHint));
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return this.cityIdOf(userId);
      throw e;
    }
  }

  private async createStarterCity(db: Db, userId: string, usernameHint: string): Promise<string> {
    const nowMs = this.clock.now().getTime();
    const starter = createStarterCityState(nowMs);
    const cityId = randomUUID();
    const slug = `${usernameHint.toLowerCase().replace(SLUG_CLEAN, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'city'}-${randomUUID().slice(0, 6)}`;
    await db.city.create({
      data: {
        id: cityId,
        ownerId: userId,
        slug,
        name: 'Commitopia',
        rulesVersion: GAME_RULES_VERSION,
        seed: slug,
        unlockedGridSize: starter.unlockedGridSize,
        maxGridSize: starter.gridSize,
      },
    });
    await db.cityTile.createMany({ data: starter.tiles.map((t) => ({ cityId, x: t.x, y: t.y, terrain: t.terrain, decor: t.decor })) });
    for (const b of starter.buildings) {
      const id = randomUUID();
      await db.placedBuilding.create({
        data: {
          id,
          cityId,
          definitionId: b.definitionId,
          definitionVersion: GAME_RULES_VERSION,
          x: b.x,
          y: b.y,
          level: b.level,
          rotation: b.rotation,
          status: toDbStatus(b.status),
          buildStartedAt: new Date(b.buildStartedAt),
          buildEndsAt: new Date(b.buildEndsAt),
        },
      });
      await db.buildingCell.createMany({ data: footprintCells(b).map((c) => ({ cityId, x: c.x, y: c.y, buildingId: id })) });
    }
    await this.ledger.initBalances(db, cityId);
    const tx = new LockedCityTxImpl(db, cityId, 0);
    const granted = await this.ledger.grant('city-creation', tx, {
      kind: 'STARTER_GRANT',
      idempotencyKey: `starter:${cityId}`,
      reason: 'Starter town charter grant',
      delta: INITIAL_RESOURCES,
    });
    if (!granted.ok) throw new DomainError('INTERNAL_ERROR', 'Starter grant failed.');
    await db.city.update({ where: { id: cityId }, data: { xp: INITIAL_RESOURCES.xp } });
    return cityId;
  }

  // ------------------------------------------------------------------ reads

  async snapshot(userId: string): Promise<CitySnapshotDto> {
    const nowMs = this.clock.now().getTime();
    return this.prisma.$transaction(
      async (db) => {
        const city = await db.city.findUnique({ where: { ownerId: userId }, include: { owner: true } });
        if (!city) throw new DomainError('NOT_FOUND', 'Not found.');
        const [tiles, buildings, balances, achievements] = await Promise.all([
          db.cityTile.findMany({ where: { cityId: city.id }, orderBy: [{ y: 'asc' }, { x: 'asc' }] }),
          db.placedBuilding.findMany({ where: { cityId: city.id }, orderBy: { createdAt: 'asc' } }),
          this.ledger.balances(db, city.id),
          db.userAchievement.findMany({ where: { userId }, select: { achievementId: true } }),
        ]);
        return {
          id: city.id,
          slug: city.slug,
          name: city.name,
          level: city.level,
          xp: city.xp,
          rulesVersion: city.rulesVersion,
          revision: city.revision,
          gridSize: city.maxGridSize,
          unlockedGridSize: city.unlockedGridSize,
          isPublic: city.isPublic,
          tiles: tiles.map(toTileDto),
          buildings: buildings.map((b) => toBuildingDto(fromDbBuilding(b, nowMs))),
          balances,
          unlockedAchievements: achievements.map((a) => a.achievementId),
          serverTime: new Date(nowMs).toISOString(),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async publicTown(slug: string): Promise<PublicTownDto> {
    const nowMs = this.clock.now().getTime();
    const city = await this.prisma.city.findUnique({ where: { slug }, include: { owner: true } });
    // Missing and private cities are indistinguishable on purpose.
    if (!city || !city.isPublic) throw new DomainError('NOT_FOUND', 'Not found.');
    const [tiles, buildings] = await Promise.all([
      this.prisma.cityTile.findMany({ where: { cityId: city.id } }),
      this.prisma.placedBuilding.findMany({ where: { cityId: city.id } }),
    ]);
    return {
      slug: city.slug,
      name: city.name,
      ownerDisplayName: city.owner.displayName,
      level: city.level,
      gridSize: city.maxGridSize,
      unlockedGridSize: city.unlockedGridSize,
      tiles: tiles.map(toTileDto),
      buildings: buildings.map((b) => {
        const p = fromDbBuilding(b, nowMs);
        return { definitionId: p.definitionId, x: p.x, y: p.y, level: p.level, rotation: p.rotation, status: p.status };
      }),
      isDemo: false,
    };
  }

  async updateSettings(userId: string, patch: { name?: string; isPublic?: boolean }): Promise<CityDto> {
    const cityId = await this.cityIdOf(userId);
    const city = await this.prisma.city.update({
      where: { id: cityId },
      data: { ...(patch.name !== undefined ? { name: patch.name } : {}), ...(patch.isPublic !== undefined ? { isPublic: patch.isPublic } : {}) },
    });
    return { name: city.name, isPublic: city.isPublic, slug: city.slug };
  }

  // ------------------------------------------------------------------ commands

  placeBuilding(input: CommandInput, req: { definitionId: BuildingId; x: number; y: number; rotation?: 0 | 1 | 2 | 3 }): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const f = this.placeStep(ctx, now, req);
      return f ? ruleFailure(f) : {};
    });
  }

  moveBuilding(input: CommandInput, buildingId: string, req: { x: number; y: number }): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const f = runRule(ctx, (s) => relocateBuilding(s, buildingId, req.x, req.y, now), null);
      return f ? ruleFailure(f) : {};
    });
  }

  rotateBuilding(input: CommandInput, buildingId: string, rotation: 0 | 1 | 2 | 3): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const current = ctx.state.buildings.find((b) => b.id === buildingId);
      if (!current) return ruleFailure({ code: 'BUILDING_NOT_FOUND', message: 'Building not found.' });
      // The shared rule rotates one quarter turn; the API takes the target rotation.
      const turns = (rotation - current.rotation + 4) % 4;
      if (turns === 0 && !BUILDING_DEFINITIONS[current.definitionId].rotatable) {
        return ruleFailure({ code: 'NOT_ROTATABLE', message: `${BUILDING_DEFINITIONS[current.definitionId].name} cannot be rotated.` });
      }
      for (let i = 0; i < turns; i += 1) {
        const f = runRule(ctx, (s) => rotateBuilding(s, buildingId, now), null);
        if (f) return ruleFailure(f);
      }
      return {};
    });
  }

  upgradeBuilding(input: CommandInput, buildingId: string): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const b = ctx.state.buildings.find((x) => x.id === buildingId);
      const award = b ? awardKey.upgrade(b.definitionId, b.level + 1) : null;
      const f = runRule(ctx, (s) => upgradeBuilding(s, buildingId, now), award);
      return f ? ruleFailure(f) : {};
    });
  }

  demolishBuilding(input: CommandInput, buildingId: string): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const f = runRule(ctx, (s) => demolishBuilding(s, buildingId, now), null);
      return f ? ruleFailure(f) : {};
    });
  }

  expandCity(input: CommandInput): Promise<CommandReply> {
    return this.execute(input, (ctx, now) => {
      const f = runRule(ctx, (s) => expandTerritory(s, now), null);
      return f ? ruleFailure(f) : {};
    });
  }

  /** Replays layout placements through the same rules and real balances. Skipped placements are reported, never free. */
  importLayout(
    input: CommandInput,
    placements: Array<{ definitionId: BuildingId; x: number; y: number; rotation?: 0 | 1 | 2 | 3 }>,
  ): Promise<CommandReply<ImportLayoutResultDto>> {
    return this.execute(input, (ctx, now) => {
      const outcomes: ImportLayoutResultDto['outcomes'] = [];
      placements.forEach((p, index) => {
        const f = this.placeStep(ctx, now, p);
        outcomes.push(f ? { index, placed: false, errorCode: f.code } : { index, placed: true });
      });
      return { extra: { outcomes }, noChange: !outcomes.some((o) => o.placed) };
    }) as Promise<CommandReply<ImportLayoutResultDto>>;
  }

  private placeStep(ctx: StepContext, now: number, req: { definitionId: BuildingId; x: number; y: number; rotation?: 0 | 1 | 2 | 3 }): { code: ApiErrorCode; message: string } | null {
    const def = BUILDING_DEFINITIONS[req.definitionId];
    const rotation = req.rotation ?? 0;
    if (rotation !== 0 && !def.rotatable) return { code: 'NOT_ROTATABLE', message: `${def.name} cannot be rotated.` };
    const id = randomUUID();
    const failure = runRule(ctx, (s) => placeBuilding(s, req.definitionId, req.x, req.y, now, id), awardKey.build(req.definitionId));
    if (failure) return { code: failure.code, message: failure.message };
    for (let i = 0; i < rotation; i += 1) {
      const f = runRule(ctx, (s) => rotateBuilding(s, id, now), null);
      if (f) throw new DomainError('INTERNAL_ERROR', 'Rotation of a rotatable building failed.');
    }
    return null;
  }

  /**
   * The command transaction (docs/backend/04): lock the city row, replay or reject on the idempotency key,
   * check the revision, run the shared rules on a projection of the stored state, then write buildings,
   * ledger entries, XP awards and the new revision in the same transaction.
   */
  private async execute(input: CommandInput, plan: Plan): Promise<CommandReply<never>> {
    const cityId = await this.cityIdOf(input.userId);
    const nowMs = this.clock.now().getTime();

    const outcome = await this.transactions.runLocked(cityId, async (lock) => {
      const tx = lock as LockedCityTxImpl;
      const db = tx.db;

      const record = await db.commandRecord.findUnique({ where: { cityId_idempotencyKey: { cityId, idempotencyKey: input.idempotencyKey } } });
      if (record) {
        if (record.requestHash !== input.requestHash) {
          throw new DomainError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used for a different request.');
        }
        return { replayed: true as const, status: record.status, stored: record.responseJson as unknown as StoredResponse };
      }
      if (tx.revision !== input.expectedRevision) {
        throw new DomainError('REVISION_CONFLICT', 'The city changed. Reload and try again.', { currentRevision: tx.revision });
      }

      const city = await db.city.findUniqueOrThrow({ where: { id: cityId }, include: { owner: true } });
      const [tiles, rawBuildings, balances, achievements, awards] = await Promise.all([
        // The rule engine indexes tiles as y * gridSize + x, so the order is part of the contract.
        db.cityTile.findMany({ where: { cityId }, orderBy: [{ y: 'asc' }, { x: 'asc' }] }),
        db.placedBuilding.findMany({ where: { cityId } }),
        this.ledger.balances(db, cityId),
        db.userAchievement.findMany({ where: { userId: input.userId }, select: { achievementId: true } }),
        db.xpAward.findMany({ where: { cityId }, select: { awardKey: true } }),
      ]);
      const buildings = rawBuildings.map((b) => fromDbBuilding(b, nowMs));
      const state = projectState(city, tiles, buildings, balances, achievements.map((a) => a.achievementId), nowMs);
      const ctx = newStepContext(state, awards.map((a) => a.awardKey));

      const planned = plan(ctx, nowMs);
      if ('failure' in planned) {
        // A rule rejection changes nothing (no revision, no ledger) but is remembered so a retry gets the same answer.
        const stored: StoredResponse = { ok: false, code: planned.failure.code, message: planned.failure.message };
        await db.commandRecord.create({
          data: { cityId, idempotencyKey: input.idempotencyKey, requestHash: input.requestHash, status: ERROR_HTTP_STATUS[planned.failure.code], responseJson: stored as unknown as Prisma.InputJsonValue },
        });
        return { replayed: false as const, status: ERROR_HTTP_STATUS[planned.failure.code], stored };
      }

      const final = ctx.state;
      let revision = tx.revision;
      let balancesAfter = balances;
      let primary: LedgerEntryDto | null = null;
      const upserted: PlacedBuilding[] = [];
      const removedIds: string[] = [];

      if (!planned.noChange) {
        revision = await tx.bump();
        const multi = ctx.step > 1;
        for (const e of ctx.entries) {
          const key = e.kind === 'LEVEL_REWARD' ? `level:${cityId}:${e.level}` : multi ? `cmd:${input.idempotencyKey}:${e.step}` : `cmd:${input.idempotencyKey}`;
          const res =
            e.kind === 'LEVEL_REWARD'
              ? await this.ledger.grant('level-rewards', tx, { kind: 'LEVEL_REWARD', idempotencyKey: key, reason: e.reason, delta: e.delta })
              : await this.ledger.apply(tx, { kind: e.kind, idempotencyKey: key, reason: e.reason, delta: e.delta });
          if (!res.ok) {
            throw new DomainError(res.code === 'BALANCE_OVERFLOW' ? 'BALANCE_OVERFLOW' : res.code === 'INSUFFICIENT_RESOURCES' ? 'INSUFFICIENT_RESOURCES' : 'INTERNAL_ERROR', 'The ledger rejected this command.');
          }
          balancesAfter = res.balances;
          if (e.kind !== 'LEVEL_REWARD' && 'entry' in res && res.entry && primary === null) primary = res.entry;
        }

        await this.persistBuildings(db, cityId, rawBuildings, final, upserted, removedIds);
        await this.persistTiles(db, cityId, tiles, final);
        if (ctx.newAwards.length > 0) await db.xpAward.createMany({ data: ctx.newAwards.map((awardKeyValue) => ({ cityId, awardKey: awardKeyValue })) });
        await db.city.update({ where: { id: cityId }, data: { level: final.level, xp: balancesAfter.xp, unlockedGridSize: final.unlockedGridSize } });
        const fresh = final.unlockedAchievements.filter((a) => !achievements.some((x) => x.achievementId === a));
        if (fresh.length > 0) await db.userAchievement.createMany({ data: fresh.map((achievementId) => ({ userId: input.userId, achievementId })), skipDuplicates: true });
      }

      const body: CommandResultDto & { outcomes?: unknown } = {
        revision,
        balances: balancesAfter,
        level: final.level,
        xp: balancesAfter.xp,
        upsertedBuildings: upserted.map(toBuildingDto),
        removedBuildingIds: removedIds,
        ...(final.unlockedGridSize !== state.unlockedGridSize ? { unlockedGridSize: final.unlockedGridSize } : {}),
        ledgerEntry: primary,
        unlockedAchievements: final.unlockedAchievements,
        ...(planned.extra ?? {}),
      };
      const stored: StoredResponse = { ok: true, body };
      await db.commandRecord.create({
        data: { cityId, idempotencyKey: input.idempotencyKey, requestHash: input.requestHash, status: input.successStatus, responseJson: stored as unknown as Prisma.InputJsonValue },
      });
      return { replayed: false as const, status: input.successStatus, stored };
    });

    if (!outcome.stored.ok) throw new DomainError(outcome.stored.code, outcome.stored.message);
    return { status: outcome.status, body: outcome.stored.body as never, replayed: outcome.replayed };
  }

  private async persistBuildings(
    db: Db,
    cityId: string,
    raw: ReadonlyArray<Prisma.PlacedBuildingGetPayload<object>>,
    final: CityState,
    upserted: PlacedBuilding[],
    removedIds: string[],
  ): Promise<void> {
    const before = new Map(raw.map((b) => [b.id, b]));
    const finalIds = new Set(final.buildings.map((b) => b.id));
    for (const b of raw) if (!finalIds.has(b.id)) removedIds.push(b.id);
    if (removedIds.length > 0) await db.placedBuilding.deleteMany({ where: { cityId, id: { in: removedIds } } });

    const moved: PlacedBuilding[] = [];
    for (const b of final.buildings) {
      const old = before.get(b.id);
      if (!old) {
        await db.placedBuilding.create({
          data: {
            id: b.id,
            cityId,
            definitionId: b.definitionId,
            definitionVersion: GAME_RULES_VERSION,
            x: b.x,
            y: b.y,
            level: b.level,
            rotation: b.rotation,
            status: toDbStatus(b.status),
            buildStartedAt: new Date(b.buildStartedAt),
            buildEndsAt: new Date(b.buildEndsAt),
          },
        });
        moved.push(b);
        upserted.push(b);
        continue;
      }
      const statusChanged = toDbStatus(b.status) !== old.status;
      const changed = statusChanged || b.x !== old.x || b.y !== old.y || b.level !== old.level || b.rotation !== old.rotation;
      if (!changed) continue;
      await db.placedBuilding.update({ where: { id: b.id }, data: { x: b.x, y: b.y, level: b.level, rotation: b.rotation, status: toDbStatus(b.status) } });
      if (b.x !== old.x || b.y !== old.y) moved.push(b);
      // A lazily completed building is persisted with the command but is not reported as a change the client caused.
      if (!(statusChanged && b.x === old.x && b.y === old.y && b.level === old.level && b.rotation === old.rotation)) upserted.push(b);
    }

    const rewrite = moved.filter((b) => before.has(b.id));
    if (rewrite.length > 0) await db.buildingCell.deleteMany({ where: { cityId, buildingId: { in: rewrite.map((b) => b.id) } } });
    try {
      for (const b of moved) {
        await db.buildingCell.createMany({ data: footprintCells(b).map((c) => ({ cityId, x: c.x, y: c.y, buildingId: b.id })) });
      }
    } catch (e) {
      // Database backstop for "no overlapping buildings" if two writers ever raced past the row lock.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new DomainError('OCCUPIED', 'That space is already occupied.');
      throw e;
    }
  }

  private async persistTiles(db: Db, cityId: string, before: ReadonlyArray<{ x: number; y: number; decor: string | null }>, final: CityState): Promise<void> {
    const old = new Map(before.map((t) => [`${t.x},${t.y}`, t.decor]));
    for (const t of final.tiles) {
      if ((old.get(`${t.x},${t.y}`) ?? null) !== t.decor) {
        await db.cityTile.update({ where: { cityId_x_y: { cityId, x: t.x, y: t.y } }, data: { decor: t.decor } });
      }
    }
  }
}
