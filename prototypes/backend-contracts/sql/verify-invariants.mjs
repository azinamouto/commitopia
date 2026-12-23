// Executable check of sql/0001_invariants.sql against an in-process PostgreSQL (PGlite).
// Not part of the app's test suite and needs a package the app does not depend on, so run it
// from a scratch directory (ESM resolves packages next to the script, so copy this file and 0001_invariants.sql there):
//   npm i @electric-sql/pglite prisma@6
//   npx prisma migrate diff --from-empty --to-schema-datamodel <repo>/prototypes/backend-contracts/prisma/schema.proposed.prisma --script > init.sql   (use cmd.exe for the redirect on Windows; PowerShell writes UTF-16)
//   node verify-invariants.mjs init.sql
// This proves constraint/trigger semantics only. Row-lock concurrency needs real PostgreSQL (docs/backend/07).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const db = new PGlite();
await db.exec(readFileSync(process.argv[2], 'utf8'));
await db.exec(readFileSync(join(here, '0001_invariants.sql'), 'utf8'));

let passed = 0;
async function rejects(name, sql, code) {
  try {
    await db.exec(sql);
  } catch (e) {
    if (code) assert.match(String(e.message), code, `${name}: wrong error: ${e.message}`);
    passed += 1;
    console.log(`ok - ${name}`);
    return;
  }
  throw new Error(`FAILED (statement was accepted): ${name}`);
}
async function accepts(name, sql) {
  await db.exec(sql);
  passed += 1;
  console.log(`ok - ${name}`);
}

await accepts('seed user/city/balance', `
  INSERT INTO "User"(id, username, "displayName", "updatedAt") VALUES ('u1','u1','U1', now()), ('u2','u2','U2', now());
  INSERT INTO "City"(id,"ownerId",slug,name,"rulesVersion",seed,"updatedAt") VALUES ('c1','u1','c1','C1','1.0.0','s', now());
  INSERT INTO "ResourceBalance"("cityId",resource,amount) VALUES ('c1','COINS',100);
  INSERT INTO "BuildingDefinition"(id,"rulesVersion",name,category,width,height,"maxLevel","unlockLevel","buildMillis","configJson")
    VALUES ('road','1.0.0','Road','INFRASTRUCTURE',1,1,1,1,0,'{}');
  INSERT INTO "PlacedBuilding"(id,"cityId","definitionId","definitionVersion",x,y,"updatedAt") VALUES ('b1','c1','road','1.0.0',1,1, now()), ('b2','c1','road','1.0.0',2,2, now());
`);

await rejects('negative balance', `UPDATE "ResourceBalance" SET amount = -1 WHERE "cityId"='c1'`, /resource_balance_non_negative/);
await rejects('balance overflow', `UPDATE "ResourceBalance" SET amount = 2000000001 WHERE "cityId"='c1'`, /resource_balance_non_negative/);
await rejects('second personal city per user', `INSERT INTO "City"(id,"ownerId",slug,name,"rulesVersion",seed,"updatedAt") VALUES ('c1b','u1','c1b','x','1.0.0','s', now())`, /City_ownerId_key|duplicate/);
await rejects('grid beyond max', `UPDATE "City" SET "unlockedGridSize" = 99 WHERE id='c1'`, /city_grid_bounds/);

await accepts('occupy a cell', `INSERT INTO "BuildingCell"("cityId",x,y,"buildingId") VALUES ('c1',1,1,'b1')`);
await rejects('overlapping cell', `INSERT INTO "BuildingCell"("cityId",x,y,"buildingId") VALUES ('c1',1,1,'b2')`, /duplicate|BuildingCell_pkey/);

await accepts('ledger entry + line', `
  INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e1','c1','STARTER_GRANT','starter:c1','grant',1);
  INSERT INTO "LedgerLine"("entryId",resource,delta,"balanceAfter") VALUES ('e1','COINS',100,100);
`);
await rejects('duplicate idempotency key', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e2','c1','BUILD','starter:c1','dup',2)`, /idempotencyKey|duplicate/);
await rejects('zero-delta ledger line', `INSERT INTO "LedgerEntry"(id,"cityId",kind,"idempotencyKey",reason,"cityRevision") VALUES ('e3','c1','BUILD','k3','r',2); INSERT INTO "LedgerLine"("entryId",resource,delta,"balanceAfter") VALUES ('e3','XP',0,0);`, /ledger_line_delta_non_zero/);
await rejects('ledger update blocked', `UPDATE "LedgerLine" SET delta = 5 WHERE "entryId"='e1'`, /immutable/);
await rejects('ledger delete blocked', `DELETE FROM "LedgerLine" WHERE "entryId"='e1'`, /account deletion/);
await accepts('drift view is empty when balance == ledger', `SELECT 1`);
const drift = await db.query(`SELECT * FROM devtown_ledger_drift`);
assert.equal(drift.rows.length, 0);
await accepts('create drift', `UPDATE "ResourceBalance" SET amount = 90 WHERE "cityId"='c1'`);
assert.equal((await db.query(`SELECT * FROM devtown_ledger_drift`)).rows.length, 1);
passed += 1; console.log('ok - drift view detects divergence');
await accepts('account-deletion path may delete ledger', `
  BEGIN; SET LOCAL devtown.allow_ledger_delete = 'on'; DELETE FROM "LedgerEntry" WHERE id='e1'; COMMIT;
`);

await accepts('seed github + sync', `INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s1','u1','MANUAL', now(), now())`);
await rejects('second active sync for the same user', `INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s2','u1','SCHEDULED', now(), now())`, /one_active_per_user|duplicate/);
await accepts('finish first sync', `UPDATE "ContributionSync" SET status='SUCCEEDED' WHERE id='s1'`);
await accepts('new sync after completion', `INSERT INTO "ContributionSync"(id,"userId",trigger,"windowFrom","windowTo") VALUES ('s2','u1','SCHEDULED', now(), now())`);

const ev = (id, key, gran, type, source = 'GITHUB_EVENT', day = '2026-12-01') => `
  INSERT INTO "ContributionEvent"(id,"userId","githubUserId","claimKey",source,granularity,type,"dayKey","occurredAt",summary,"observedQuantity")
  VALUES ('${id}','u1',42,'${key}','${source}','${gran}','${type}','${day}', now(),'s',1)`;
await accepts('item event', ev('ev1', 'gh:item:pr_merged:PR_abcd', 'ITEM', 'PR_MERGED'));
await rejects('same claim twice for the same GitHub account', ev('ev2', 'gh:item:pr_merged:PR_abcd', 'ITEM', 'PR_MERGED'), /githubUserId|duplicate/);
await rejects('calendar source minting a typed reward', ev('ev3', 'gh:cal:active_day:2026-12-01', 'AGGREGATE_DAY', 'COMMIT', 'GITHUB_CALENDAR'), /contribution_calendar_only_bonus/);
await rejects('key namespace mismatch', ev('ev4', 'gh:agg:commit:1:2026-12-01', 'ITEM', 'COMMIT'), /contribution_key_namespace/);
await rejects('bad dayKey', ev('ev5', 'gh:item:issue_resolved:I_abcd', 'ITEM', 'ISSUE_RESOLVED', 'GITHUB_EVENT', '2026-1-1'), /contribution_day_key_format/);
await rejects('rewarded + capped exceeds consumed', `UPDATE "ContributionEvent" SET "rewardedUnits"=2, "consumedQuantity"=1 WHERE id='ev1'`, /contribution_quantities/);

console.log(`\n${passed} checks passed`);
await db.close();
