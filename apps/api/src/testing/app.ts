import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { createApp } from '../app.factory';
import { BUILDING_DEFINITIONS, validateFootprintPlacement } from '../shared/game-rules';
import type { BuildingId, CityState, ResourceBundle } from '../shared/domain-types';
import { TransactionService } from '../database/transaction.service';
import { LedgerService } from '../ledger/ledger.service';
import type { AppOptions } from '../app.module';
import type { Clock } from '../common/clock';
import { StructuredLogger } from '../common/logger';
import type { AppConfig } from '../config/config';
import { seedCatalog } from '../database/seed';
import { createTestDatabase, type TestDatabase } from './db';

export const ORIGIN = 'http://127.0.0.1:3000';

export function testConfig(databaseUrl: string, overrides: Partial<AppConfig> = {}): AppConfig {
  return { nodeEnv: 'test', port: 0, databaseUrl, publicOrigin: ORIGIN, authTestIdentityEnabled: true, tokenEncryptionKeys: null, sessionTtlSeconds: 3600, ...overrides };
}

export class MutableClock implements Clock {
  constructor(private ms: number = Date.now()) {}
  now(): Date {
    return new Date(this.ms);
  }
  advance(ms: number): void {
    this.ms += ms;
  }
}

export interface Harness {
  db: TestDatabase;
  app: INestApplication;
  logs: string[];
  clock: MutableClock;
  /** Direct runtime-role Prisma client for assertions (reads) and trusted setup. */
  prisma: PrismaClient;
  http: () => ReturnType<typeof request>;
  close(): Promise<void>;
}

export async function startHarness(options: AppOptions & { config?: Partial<AppConfig>; seed?: boolean } = {}): Promise<Harness> {
  const db = await createTestDatabase();
  const prisma = new PrismaClient({ datasources: { db: { url: db.appUrl } } });
  if (options.seed !== false) await seedCatalog(prisma);
  const logs: string[] = [];
  const clock = new MutableClock();
  const app = await createApp(testConfig(db.appUrl + '?connection_limit=40&pool_timeout=30', options.config), {
    clock,
    logger: new StructuredLogger((l) => logs.push(l)),
    ...(options.rateLimits ? { rateLimits: options.rateLimits } : { rateLimits: { perIpPerMinute: 100_000, commandsPerUserPerMinute: 100_000 } }),
    ...(options.extraModules ? { extraModules: options.extraModules } : {}),
  });
  return {
    db,
    app,
    logs,
    clock,
    prisma,
    http: () => request(app.getHttpServer()),
    async close() {
      await app.close();
      await prisma.$disconnect();
      await db.drop();
    },
  };
}

export interface Player {
  username: string;
  cookie: string;
  csrf: string;
  userId: string;
  /** Headers for a mutating call. */
  headers(key?: string): Record<string, string>;
}

export async function login(h: Harness, name: string): Promise<Player> {
  const res = await h.http().post('/api/v1/test/session').send({ username: name });
  if (res.status !== 200) throw new Error(`test login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const cookie = String(res.headers['set-cookie']![0]).split(';')[0]!;
  const csrf = res.body.csrfToken as string;
  return {
    username: name,
    cookie,
    csrf,
    userId: res.body.user.id as string,
    headers: (key = randomUUID()) => ({ Cookie: cookie, Origin: ORIGIN, 'X-CSRF-Token': csrf, 'Idempotency-Key': key }),
  };
}

export async function getCity(h: Harness, p: Player): Promise<{ revision: number; balances: Record<string, number>; buildings: Array<{ id: string; definitionId: string; x: number; y: number; level: number; status: string; rotation: number }>; level: number; xp: number; unlockedGridSize: number; id: string }> {
  const res = await h.http().get('/api/v1/city').set('Cookie', p.cookie);
  if (res.status !== 200) throw new Error(`GET /city failed: ${res.status}`);
  return res.body;
}

export async function driftRows(h: Harness): Promise<unknown[]> {
  const { withClient } = await import('./db');
  return withClient(h.db.adminDbUrl, async (c) => (await c.query('SELECT * FROM commitopia_ledger_drift')).rows);
}

/** Coordinates where `definitionId` can legally be placed right now, according to the shared rules. */
export async function freeSpots(h: Harness, p: Player, definitionId: BuildingId, count: number): Promise<Array<{ x: number; y: number }>> {
  const snap = (await h.http().get('/api/v1/city').set('Cookie', p.cookie)).body;
  const state = {
    tiles: snap.tiles,
    buildings: snap.buildings.map((b: { id: string; definitionId: BuildingId; x: number; y: number; level: number; rotation: 0; status: 'active'; buildStartedAt: string; buildEndsAt: string }) => ({ ...b, buildStartedAt: 0, buildEndsAt: 0 })),
    unlockedGridSize: snap.unlockedGridSize,
    gridSize: snap.gridSize,
  } as unknown as CityState;
  const def = BUILDING_DEFINITIONS[definitionId];
  const out: Array<{ x: number; y: number }> = [];
  const taken = new Set<string>();
  for (let y = 0; y < snap.gridSize && out.length < count; y += 1) {
    for (let x = 0; x < snap.gridSize && out.length < count; x += 1) {
      const cells = [];
      for (let dx = 0; dx < def.footprint.width; dx += 1) for (let dy = 0; dy < def.footprint.height; dy += 1) cells.push(`${x + dx},${y + dy}`);
      if (cells.some((c) => taken.has(c))) continue;
      if (validateFootprintPlacement(state, def, x, y).valid) {
        out.push({ x, y });
        cells.forEach((c) => taken.add(c));
      }
    }
  }
  return out;
}
/** Trusted credit for test setup, through the same internal path real rewards use. */
export async function trustedGrant(h: Harness, cityId: string, delta: Partial<ResourceBundle>): Promise<void> {
  const res = await h.app.get(TransactionService).runLocked(cityId, (tx) =>
    h.app.get(LedgerService).grant('contributions', tx, {
      kind: 'CONTRIBUTION_REWARD',
      idempotencyKey: `claim:${randomUUID().replace(/-/g, '')}:1`,
      reason: 'test grant',
      delta,
    }),
  );
  if (!res.ok) throw new Error(`trusted grant failed: ${res.code}`);
}