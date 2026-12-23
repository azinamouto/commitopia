import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { BUILDING_DEFINITIONS, ACHIEVEMENTS, GAME_RULES_VERSION } from '../shared/game-rules';
import { createTestDatabase, SKIP_NO_POSTGRES, withClient, type TestDatabase } from '../testing/db';
import { definitionFromRow, seedCatalog } from './seed';

// DT-402 acceptance (AC-402.x). Real PostgreSQL only; skipped, loudly, when DATABASE_URL is unset.
let db: TestDatabase;
let prisma: PrismaClient;
const here = dirname(fileURLToPath(import.meta.url));

before(async () => {
  if (SKIP_NO_POSTGRES) return;
  db = await createTestDatabase();
  prisma = new PrismaClient({ datasources: { db: { url: db.appUrl } } });
});
after(async () => {
  if (prisma) await prisma.$disconnect();
  if (db) await db.drop();
});

const admin = <T>(fn: (c: import('pg').Client) => Promise<T>) => withClient(db.adminDbUrl, fn);

test('AC-402.1: a fresh database has the schema, and the seed is idempotent (run twice, same result)', { skip: SKIP_NO_POSTGRES }, async () => {
  const tables = await admin(async (c) => (await c.query(`SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'`)).rows[0].n);
  assert.equal(tables, 21);
  const a = await seedCatalog(prisma);
  const snapshot1 = await admin(async (c) => (await c.query(`SELECT md5(string_agg(t::text, '|' ORDER BY id)) AS h FROM "BuildingDefinition" t`)).rows[0].h);
  const b = await seedCatalog(prisma);
  const snapshot2 = await admin(async (c) => (await c.query(`SELECT md5(string_agg(t::text, '|' ORDER BY id)) AS h FROM "BuildingDefinition" t`)).rows[0].h);
  assert.deepEqual(a, b);
  assert.equal(snapshot1, snapshot2);
  assert.equal(await prisma.buildingDefinition.count(), Object.keys(BUILDING_DEFINITIONS).length);
  assert.equal(await prisma.achievement.count(), ACHIEVEMENTS.length);
});

test('AC-402.4: seeded definitions equal BUILDING_DEFINITIONS field by field', { skip: SKIP_NO_POSTGRES }, async () => {
  const rows = await prisma.buildingDefinition.findMany({ where: { rulesVersion: GAME_RULES_VERSION } });
  assert.equal(rows.length, Object.keys(BUILDING_DEFINITIONS).length);
  for (const row of rows) {
    assert.deepEqual(definitionFromRow(row), BUILDING_DEFINITIONS[row.id as keyof typeof BUILDING_DEFINITIONS], row.id);
  }
});

test('AC-402.2: the migration history and schema.prisma agree (only hand-written objects Prisma cannot model may differ)', { skip: SKIP_NO_POSTGRES }, async () => {
  const script = join(here, '..', '..', 'scripts', 'prisma.mjs');
  const res = spawnSync(process.execPath, [script, 'migrate', 'diff', '--from-url', db.adminDbUrl, '--to-schema-datamodel', join(here, '..', '..', '..', '..', 'prisma', 'schema.prisma'), '--script'], { encoding: 'utf8', env: { ...process.env, DATABASE_URL: db.adminDbUrl } });
  assert.equal(res.status, 0, res.stderr);
  // Prisma cannot express partial indexes; it proposes dropping them. Anything else is real drift.
  const statements = res.stdout.split('\n').filter((l) => l.trim() !== '' && !l.startsWith('--') && !l.startsWith('-- '));
  const unexpected = statements.filter((l) => !/^DROP INDEX "(contribution_sync_one_active_per_user|session_live_idx|ledger_transfer_leg_unique)";$/.test(l.trim()));
  assert.deepEqual(unexpected, [], res.stdout);
});

const INSERT_USER = `INSERT INTO "User"(id, username, "displayName", "updatedAt") VALUES ('u1','u1','U1', now()), ('u2','u2','U2', now())`;
const INSERT_CITY = `INSERT INTO "City"(id,"ownerId",slug,name,"rulesVersion",seed,"updatedAt") VALUES ('c1','u1','c1','C1','1.0.0','s', now())`;
const INSERT_DEF = `INSERT INTO "BuildingDefinition"(id,"rulesVersion",name,category,width,height,"maxLevel","unlockLevel","buildMillis","configJson") VALUES ('road','9.9.9','Road','INFRASTRUCTURE',1,1,1,1,0,'{}')`;

async function rejects(sql: string, pattern: RegExp): Promise<void> {
  await withClient(db.adminDbUrl, async (c) => {
    await c.query('BEGIN');
    try {
      await c.query(INSERT_USER);
      await c.query(INSERT_CITY);
      await c.query(INSERT_DEF);
      await c.query(`INSERT INTO "PlacedBuilding"(id,"cityId","definitionId","definitionVersion",x,y,"updatedAt") VALUES ('b1','c1','road','9.9.9',1,1, now()), ('b2','c1','road','9.9.9',2,2, now())`);
      await c.query(`INSERT INTO "ResourceBalance"("cityId",resource,amount) VALUES ('c1','COINS',100)`);
      await c.query(`INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e1','c1','STARTER_GRANT','starter:c1','grant',1)`);
      await c.query(`INSERT INTO "ContributionEvent"(id,"userId","githubUserId","claimKey",source,granularity,type,"dayKey","occurredAt",summary,"observedQuantity") VALUES ('ev0','u1',42,'gh:item:pr_merged:PR_abcd','GITHUB_EVENT','ITEM','PR_MERGED','2026-12-01', now(),'s',1)`);
      await c.query(`INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s0','u1','MANUAL', now(), now())`);
      await c.query('SAVEPOINT probe');
      await assert.rejects(c.query(sql), pattern);
    } finally {
      await c.query('ROLLBACK');
    }
  });
}

const ev = (id: string, key: string, gran: string, type: string, source = 'GITHUB_EVENT', day = '2026-12-01') =>
  `INSERT INTO "ContributionEvent"(id,"userId","githubUserId","claimKey",source,granularity,type,"dayKey","occurredAt",summary,"observedQuantity") VALUES ('${id}','u1',42,'${key}','${source}','${gran}','${type}','${day}', now(),'s',1)`;

const CASES: Array<[string, string, RegExp]> = [
  ['I1 negative balance', `UPDATE "ResourceBalance" SET amount = -1 WHERE "cityId"='c1'`, /resource_balance_non_negative/],
  ['I2 balance overflow', `UPDATE "ResourceBalance" SET amount = 2000000001 WHERE "cityId"='c1'`, /resource_balance_non_negative/],
  ['I5 duplicate ledger idempotency key', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e2','c1','BUILD','starter:c1','dup',2)`, /LedgerEntry_cityId_idempotencyKey_key/],
  ['I5 duplicate command record', `INSERT INTO "CommandRecord"("cityId","idempotencyKey","requestHash",status,"responseJson") VALUES ('c1','k','h',200,'{}'), ('c1','k','h',200,'{}')`, /CommandRecord_pkey/],
  ['I5 command record with a nonsense status', `INSERT INTO "CommandRecord"("cityId","idempotencyKey","requestHash",status,"responseJson") VALUES ('c1','k2','h',42,'{}')`, /command_record_status/],
  ['ledger line with zero delta', `INSERT INTO "LedgerLine"("entryId",resource,delta,"balanceAfter") VALUES ('e1','XP',0,0)`, /ledger_line_delta_non_zero/],
  ['ledger line with negative balanceAfter', `INSERT INTO "LedgerLine"("entryId",resource,delta,"balanceAfter") VALUES ('e1','XP',-3,-3)`, /ledger_line_balance_after_non_negative/],
  ['transfer entry without a transferId', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e3','c1','TREASURY_TRANSFER_OUT','x:out','r',2)`, /ledger_entry_transfer_id/],
  ['non-transfer entry with a transferId', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision","transferId") VALUES ('e3','c1','BUILD','x:b','r',2,'xfer:1')`, /ledger_entry_transfer_id/],
  ['second OUT leg for one transfer', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision","transferId") VALUES ('e3','c1','TREASURY_TRANSFER_OUT','a','r',2,'xfer:1'), ('e4','c1','TREASURY_TRANSFER_OUT','b','r',3,'xfer:1')`, /ledger_transfer_leg_unique/],
  ['I6 overlapping building cells', `INSERT INTO "BuildingCell"("cityId",x,y,"buildingId") VALUES ('c1',1,1,'b1'), ('c1',1,1,'b2')`, /BuildingCell_pkey/],
  ['one personal city per user', `INSERT INTO "City"(id,"ownerId",slug,name,"rulesVersion",seed,"updatedAt") VALUES ('c1b','u1','c1b','x','1.0.0','s', now())`, /City_ownerId_key/],
  ['I12 negative revision', `UPDATE "City" SET revision = -1 WHERE id='c1'`, /city_revision_non_negative/],
  ['city level below 1', `UPDATE "City" SET level = 0 WHERE id='c1'`, /city_level_positive/],
  ['grid beyond the maximum', `UPDATE "City" SET "unlockedGridSize" = 99 WHERE id='c1'`, /city_grid_bounds/],
  ['building rotation out of range', `UPDATE "PlacedBuilding" SET rotation = 4 WHERE id='b1'`, /placed_building_rotation/],
  ['negative coordinate', `UPDATE "PlacedBuilding" SET x = -1 WHERE id='b1'`, /placed_building_coords/],
  ['unknown terrain', `INSERT INTO "CityTile"("cityId",x,y,terrain) VALUES ('c1',0,0,'lava')`, /city_tile_terrain/],
  ['building of an unseeded catalog version', `INSERT INTO "PlacedBuilding"(id,"cityId","definitionId","definitionVersion",x,y,"updatedAt") VALUES ('b3','c1','road','0.0.1',5,5, now())`, /foreign key/],
  ['I7 same claim twice for one GitHub account', ev('ev2', 'gh:item:pr_merged:PR_abcd', 'ITEM', 'PR_MERGED'), /ContributionEvent_githubUserId_claimKey_key/],
  ['I8 calendar source minting a typed reward', ev('ev3', 'gh:cal:active_day:2026-12-01', 'AGGREGATE_DAY', 'COMMIT', 'GITHUB_CALENDAR'), /contribution_calendar_only_bonus/],
  ['claim key namespace mismatch', ev('ev4', 'gh:agg:commit:1:2026-12-01', 'ITEM', 'COMMIT'), /contribution_key_namespace/],
  ['malformed dayKey', ev('ev5', 'gh:item:issue_resolved:I_abcd', 'ITEM', 'ISSUE_RESOLVED', 'GITHUB_EVENT', '2026-1-1'), /contribution_day_key_format/],
  ['rewarded + capped above consumed', `UPDATE "ContributionEvent" SET "rewardedUnits"=2, "consumedQuantity"=1 WHERE id='ev0'`, /contribution_quantities/],
  ['I9 negative daily usage', `INSERT INTO "DailyContributionUsage"("userId","dayKey",type,units) VALUES ('u1','2026-12-01','COMMIT',-1)`, /usage_units_non_negative/],
  ['I10 second active sync for one user', `INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s2','u1','SCHEDULED', now(), now())`, /contribution_sync_one_active_per_user/],
  ['one GitHub account per Commitopia user and per GitHub id', `INSERT INTO "GitHubAccount"(id,"userId","githubUserId",login,"updatedAt") VALUES ('g1','u1',7,'a', now()), ('g2','u2',7,'b', now())`, /GitHubAccount_githubUserId_key/],
];

for (const [name, sql, pattern] of CASES) {
  test(`AC-402.3: ${name} is refused by the database`, { skip: SKIP_NO_POSTGRES }, async () => {
    await rejects(sql, pattern);
  });
}

test('AC-402.3: after the active sync finishes a new one is allowed; the drift view detects a balance that disagrees with the ledger', { skip: SKIP_NO_POSTGRES }, async () => {
  await admin(async (c) => {
    await c.query('BEGIN');
    try {
      await c.query(INSERT_USER);
      await c.query(INSERT_CITY);
      await c.query(`INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s0','u1','MANUAL', now(), now())`);
      await c.query(`UPDATE "ContributionSync" SET status='SUCCEEDED' WHERE id='s0'`);
      await c.query(`INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s2','u1','SCHEDULED', now(), now())`);
      await c.query(`INSERT INTO "ResourceBalance"("cityId",resource,amount) VALUES ('c1','COINS',100)`);
      await c.query(`INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e1','c1','STARTER_GRANT','starter:c1','grant',1)`);
      await c.query(`INSERT INTO "LedgerLine"("entryId",resource,delta,"balanceAfter") VALUES ('e1','COINS',100,100)`);
      assert.equal((await c.query('SELECT * FROM commitopia_ledger_drift')).rows.length, 0);
      await c.query(`UPDATE "ResourceBalance" SET amount = 90 WHERE "cityId"='c1'`);
      assert.equal((await c.query('SELECT * FROM commitopia_ledger_drift')).rows.length, 1);
    } finally {
      await c.query('ROLLBACK');
    }
  });
});

test('AC-402.6: the runtime role cannot create, drop or truncate', { skip: SKIP_NO_POSTGRES }, async () => {
  await withClient(db.appUrl, async (c) => {
    await assert.rejects(c.query('CREATE TABLE t (id int)'), /permission denied/);
    await assert.rejects(c.query('DROP TABLE "City"'), /must be owner/);
    await assert.rejects(c.query('TRUNCATE "City" CASCADE'), /permission denied/);
    await assert.rejects(c.query('CREATE EXTENSION IF NOT EXISTS pgcrypto'), /permission denied/);
  });
});
