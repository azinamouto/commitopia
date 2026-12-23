import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { TransactionService } from '../database/transaction.service';
import { SKIP_NO_POSTGRES, withClient } from '../testing/db';
import { driftRows, freeSpots, getCity, login, startHarness, trustedGrant, type Harness, type Player } from '../testing/app';
import { LedgerService } from './ledger.service';
import { TreasuryService } from './treasury.service';

// DT-405 acceptance (AC-405.x), DT-404 concurrency (AC-404.3) and the treasury primitive.
// Real PostgreSQL only; skipped, loudly, when DATABASE_URL is unset.
let h: Harness;
let n = 0;

before(async () => {
  if (SKIP_NO_POSTGRES) return;
  h = await startHarness();
});
after(async () => {
  if (h) await h.close();
});

const fresh = () => login(h, `ledger${(n += 1)}`);
const ledgerOf = () => h.app.get(LedgerService);
const txOf = () => h.app.get(TransactionService);

async function cityOf(p: Player) {
  return getCity(h, p);
}
async function adminRows(sql: string): Promise<Array<Record<string, unknown>>> {
  return withClient(h.db.adminDbUrl, async (c) => (await c.query(sql)).rows);
}

test('apply: same key twice writes one entry; a different amount under that key is a conflict', { skip: SKIP_NO_POSTGRES }, async () => {
  const c = await cityOf(await fresh());
  const key = `cmd:${randomUUID()}`;
  const first = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: key, reason: 't', delta: { materials: -10 } }));
  const again = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: key, reason: 't', delta: { materials: -10 } }));
  const other = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: key, reason: 't', delta: { materials: -11 } }));
  assert.ok(first.ok && !first.replayed);
  assert.ok(again.ok && again.replayed);
  assert.deepEqual(other, { ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  const rows = await adminRows(`SELECT count(*)::int AS n FROM "LedgerEntry" WHERE "idempotencyKey" = '${key}'`);
  assert.equal(rows[0]!.n, 1);
  assert.equal((await cityOf(await login(h, `ledger${n}`))).balances.materials, 250);
});

test('apply: insufficient funds and overflow are rejected without any write (integer-safe arithmetic)', { skip: SKIP_NO_POSTGRES }, async () => {
  const c = await cityOf(await fresh());
  const poor = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: `cmd:${randomUUID()}`, reason: 't', delta: { coins: -281 } }));
  assert.deepEqual(poor, { ok: false, code: 'INSUFFICIENT_RESOURCES', resource: 'coins' });
  const nan = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: `cmd:${randomUUID()}`, reason: 't', delta: { coins: 1.5 } }));
  assert.equal(nan.ok, false);
  const huge = await txOf().runLocked(c.id, (tx) => ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: `cmd:${randomUUID()}`, reason: 't', delta: { coins: Number.MAX_SAFE_INTEGER } }));
  assert.equal(huge.ok, false);
  await trustedGrant(h, c.id, { materials: 1_999_999_740 }); // 260 + this = exactly MAX_BALANCE
  const over = await txOf().runLocked(c.id, (tx) =>
    ledgerOf().grant('contributions', tx, { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:over:1', reason: 't', delta: { materials: 1 } }),
  );
  assert.deepEqual(over, { ok: false, code: 'BALANCE_OVERFLOW' });
  const after = await cityOf(await login(h, `ledger${n}`));
  assert.equal(after.balances.materials, 2_000_000_000);
  assert.deepEqual(await driftRows(h), []);
});

test('grant is internal-only: wrong caller, wrong kind, bad key, non-positive or negative amounts are refused (AC-405.4)', { skip: SKIP_NO_POSTGRES }, async () => {
  const c = await cityOf(await fresh());
  const run = (caller: string, req: Parameters<LedgerService['grant']>[2]) => txOf().runLocked(c.id, (tx) => ledgerOf().grant(caller as never, tx, req));
  assert.deepEqual(await run('controller', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:a:1', reason: 'x', delta: { coins: 5 } }), { ok: false, code: 'UNTRUSTED_CALLER' });
  assert.deepEqual(await run('contributions', { kind: 'STARTER_GRANT', idempotencyKey: `starter:${c.id}`, reason: 'x', delta: { coins: 5 } }), { ok: false, code: 'UNTRUSTED_CALLER' });
  assert.deepEqual(await run('contributions', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'cmd:abc', reason: 'x', delta: { coins: 5 } }), { ok: false, code: 'INVALID_DELTA' });
  assert.deepEqual(await run('contributions', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:a:1', reason: 'x', delta: { coins: -5 } }), { ok: false, code: 'INVALID_DELTA' });
  assert.deepEqual(await run('contributions', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:a:1', reason: 'x', delta: {} }), { ok: false, code: 'INVALID_DELTA' });
  // The same grant replayed is a no-op.
  const a = await run('contributions', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:z:3', reason: 'x', delta: { coins: 7 } });
  const b = await run('contributions', { kind: 'CONTRIBUTION_REWARD', idempotencyKey: 'claim:z:3', reason: 'x', delta: { coins: 7 } });
  assert.ok(a.ok && !a.replayed && b.ok && b.replayed);
  assert.equal((await adminRows(`SELECT "coins" FROM (SELECT amount AS coins FROM "ResourceBalance" WHERE "cityId"='${c.id}' AND resource='COINS') s`))[0]!.coins, 287);
});

test('the ledger is append-only for the runtime role; role cannot run DDL or TRUNCATE (AC-405.5, AC-402.6)', { skip: SKIP_NO_POSTGRES }, async () => {
  const c = await cityOf(await fresh());
  await withClient(h.db.appUrl, async (client) => {
    await assert.rejects(client.query(`UPDATE "LedgerLine" SET delta = delta + 1`), /immutable/);
    await assert.rejects(client.query(`DELETE FROM "LedgerLine"`), /only be deleted by account deletion/);
    await assert.rejects(client.query(`DELETE FROM "LedgerEntry" WHERE "cityId" = '${c.id}'`), /only be deleted by account deletion/);
    await assert.rejects(client.query(`TRUNCATE "LedgerEntry" CASCADE`), /permission denied/);
    await assert.rejects(client.query(`CREATE TABLE evil (id int)`), /permission denied/);
    await assert.rejects(client.query(`DROP TABLE "LedgerEntry"`), /must be owner|permission denied/);
    await assert.rejects(client.query(`ALTER TABLE "City" DROP COLUMN revision`), /must be owner|permission denied/);
    await assert.rejects(client.query(`UPDATE "ResourceBalance" SET amount = -1 WHERE "cityId" = '${c.id}'`), /resource_balance_non_negative/);
  });
  // Even the schema owner cannot truncate the ledger outside the account-deletion path (trigger).
  await withClient(h.db.migrateUrl, async (client) => {
    await assert.rejects(client.query(`TRUNCATE "LedgerLine"`), /only be deleted by account deletion/);
  });
  // The account-deletion path is the single sanctioned delete.
  await withClient(h.db.adminDbUrl, async (client) => {
    await client.query('BEGIN');
    await client.query(`SET LOCAL commitopia.allow_ledger_delete = 'on'`);
    await client.query(`DELETE FROM "LedgerLine" WHERE false`);
    await client.query('ROLLBACK');
  });
});

test('a failure after the ledger insert and before commit leaves no balance, entry or revision change (AC-405.3)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const before = await cityOf(p);
  const key = `cmd:${randomUUID()}`;
  await assert.rejects(
    txOf().runLocked(before.id, async (tx) => {
      const r = await ledgerOf().apply(tx, { kind: 'BUILD', idempotencyKey: key, reason: 't', delta: { materials: -50, coins: -50 } });
      assert.ok(r.ok);
      throw new Error('simulated crash before commit');
    }),
    /simulated crash/,
  );
  assert.deepEqual(await cityOf(p), before);
  assert.equal((await adminRows(`SELECT count(*)::int AS n FROM "LedgerEntry" WHERE "idempotencyKey" = '${key}'`))[0]!.n, 0);
  assert.deepEqual(await driftRows(h), []);
});

// ------------------------------------------------------------------ concurrency (AC-404.3)

interface Outcome {
  status: number;
  code?: string;
}

/** A client that behaves as documented: on REVISION_CONFLICT it refetches the revision and decides again. */
async function placeLikeAClient(p: Player, definitionId: string, x: number, y: number): Promise<Outcome> {
  for (let attempt = 0; attempt < 400; attempt += 1) {
    const c = await getCity(h, p);
    const res = await h.http().post('/api/v1/city/buildings').set(p.headers()).send({ expectedRevision: c.revision, definitionId, x, y });
    const code = res.body?.error?.code as string | undefined;
    if (res.status === 409 && (code === 'REVISION_CONFLICT' || code === 'COMMAND_IN_PROGRESS')) continue;
    return { status: res.status, ...(code ? { code } : {}) };
  }
  throw new Error('client gave up');
}

test('concurrency 1: 50 parallel builds on distinct tiles never overspend (exactly the affordable number succeed)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const spots = await freeSpots(h, p, 'power_plant', 50);
  assert.equal(spots.length, 50);
  const results = await Promise.all(spots.map((s) => placeLikeAClient(p, 'power_plant', s.x, s.y)));
  // 260 materials / 55 = 4 (coins 280 / 45 = 6), so exactly 4 can be paid for.
  assert.equal(results.filter((r) => r.status === 201).length, 4, JSON.stringify(results.filter((r) => r.status !== 201 && r.code !== 'INSUFFICIENT_RESOURCES')));
  const tally: Record<string, number> = {};
  for (const r of results) tally[r.code ?? String(r.status)] = (tally[r.code ?? String(r.status)] ?? 0) + 1;
  assert.equal(results.filter((r) => r.code === 'INSUFFICIENT_RESOURCES').length, 46, JSON.stringify(tally));
  const after = await cityOf(p);
  assert.equal(after.balances.materials, 260 - 4 * 55);
  assert.equal(after.buildings.filter((b) => b.definitionId === 'power_plant').length, 4 + 1);
  assert.deepEqual(await driftRows(h), []);
});

test('concurrency 2: 20 parallel builds on the same tile with the same revision: exactly one wins', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await cityOf(p);
  const [s] = await freeSpots(h, p, 'cottage', 1);
  const res = await Promise.all(
    Array.from({ length: 20 }, () => h.http().post('/api/v1/city/buildings').set(p.headers()).send({ expectedRevision: c.revision, definitionId: 'cottage', x: s!.x, y: s!.y })),
  );
  assert.equal(res.filter((r) => r.status === 201).length, 1);
  assert.equal(res.filter((r) => r.status === 409 && r.body.error.code === 'REVISION_CONFLICT').length, 19);
  const after = await cityOf(p);
  assert.equal(after.revision, c.revision + 1);
  assert.equal(after.balances.materials, 225);
});

test('concurrency 2b: two clients on the same tile at the same fresh revision cannot both occupy it', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const [s] = await freeSpots(h, p, 'cottage', 1);
  const outcomes = await Promise.all(Array.from({ length: 8 }, () => placeLikeAClient(p, 'cottage', s!.x, s!.y)));
  assert.equal(outcomes.filter((o) => o.status === 201).length, 1);
  assert.ok(outcomes.filter((o) => o.status !== 201).every((o) => o.code === 'OCCUPIED'), JSON.stringify(outcomes));
  const cells = await adminRows(`SELECT count(*)::int AS n FROM "BuildingCell" WHERE "cityId"='${(await cityOf(p)).id}' AND x=${s!.x} AND y=${s!.y}`);
  assert.equal(cells[0]!.n, 1);
});

test('concurrency 3: 20 parallel identical requests with one key execute once; every response is identical', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await cityOf(p);
  const [s] = await freeSpots(h, p, 'cottage', 1);
  const key = randomUUID();
  const body = { expectedRevision: c.revision, definitionId: 'cottage', x: s!.x, y: s!.y };
  const res = await Promise.all(Array.from({ length: 20 }, () => h.http().post('/api/v1/city/buildings').set(p.headers(key)).send(body)));
  assert.ok(res.every((r) => r.status === 201), JSON.stringify(res.map((r) => r.status)));
  for (const r of res) assert.deepEqual(r.body, res[0]!.body);
  assert.equal(res.filter((r) => r.headers['idempotent-replay'] !== 'true').length, 1);
  const n = await adminRows(`SELECT count(*)::int AS n FROM "LedgerEntry" WHERE "cityId"='${c.id}' AND kind='BUILD'`);
  assert.equal(n[0]!.n, 1);
});

test('concurrency 4: same key, different body, in parallel: one executes, the others are 422', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await cityOf(p);
  const spots = await freeSpots(h, p, 'cottage', 6);
  const key = randomUUID();
  const res = await Promise.all(spots.map((s) => h.http().post('/api/v1/city/buildings').set(p.headers(key)).send({ expectedRevision: c.revision, definitionId: 'cottage', x: s.x, y: s.y })));
  assert.equal(res.filter((r) => r.status === 201).length, 1);
  assert.equal(res.filter((r) => r.status === 422 && r.body.error.code === 'IDEMPOTENCY_KEY_REUSED').length, 5);
});

test('concurrency 5: a command and trusted grants in parallel both commit and balances equal the ledger', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await cityOf(p);
  const spots = await freeSpots(h, p, 'cottage', 6);
  await Promise.all([
    ...spots.map((s) => placeLikeAClient(p, 'cottage', s.x, s.y)),
    ...Array.from({ length: 10 }, () => trustedGrant(h, c.id, { coins: 3, materials: 2 })),
  ]);
  const after = await cityOf(p);
  assert.equal(after.balances.coins, 280 + 30 - 6 * 25);
  assert.equal(after.balances.materials, 260 + 20 - 6 * 35);
  assert.deepEqual(await driftRows(h), []);
});

// ------------------------------------------------------------------ keyset pagination (AC-405.6)

test('GET /ledger: keyset pages never skip or repeat an entry while new entries arrive', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await cityOf(p);
  for (let i = 0; i < 12; i += 1) await trustedGrant(h, c.id, { coins: 1 });
  const all = await h.http().get('/api/v1/ledger?limit=100').set('Cookie', p.cookie);
  const expected: string[] = all.body.items.map((e: { id: string }) => e.id);
  assert.equal(expected.length, 13);

  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const res: { status: number; body: { items: Array<{ id: string }>; nextCursor: string | null } } = await h
      .http()
      .get(`/api/v1/ledger?limit=4${cursor ? `&cursor=${cursor}` : ''}`)
      .set('Cookie', p.cookie);
    assert.equal(res.status, 200);
    seen.push(...res.body.items.map((e) => e.id));
    cursor = res.body.nextCursor;
    await trustedGrant(h, c.id, { coins: 1 }); // concurrent insert between pages
  } while (cursor);
  assert.deepEqual(seen, expected);
  assert.equal(new Set(seen).size, seen.length);

  const other = await fresh();
  const mine = await h.http().get('/api/v1/ledger?limit=100').set('Cookie', other.cookie);
  assert.ok(mine.body.items.every((e: { id: string }) => !seen.includes(e.id)), 'only the caller\'s own entries');
  assert.equal((await h.http().get('/api/v1/ledger?limit=0').set('Cookie', p.cookie)).status, 400);
  assert.equal((await h.http().get('/api/v1/ledger?cursor=%%%').set('Cookie', p.cookie)).status, 400);
});

// ------------------------------------------------------------------ treasury primitive

const treasury = () => h.app.get(TreasuryService);
const transferKey = () => randomUUID().replace(/-/g, '');

test('treasury: moves resources atomically between two cities with matching ledger legs', { skip: SKIP_NO_POSTGRES }, async () => {
  const a = await cityOf(await fresh());
  const b = await cityOf(await fresh());
  const key = transferKey();
  const r = await treasury().transfer({ idempotencyKey: key, fromCityId: a.id, toCityId: b.id, amount: { materials: 100, coins: 50 }, reason: 'team deposit' });
  assert.ok(r.ok && !r.replayed);
  assert.equal(r.ok && r.fromBalances.materials, 160);
  assert.equal(r.ok && r.toBalances.materials, 360);
  const legs = await adminRows(`SELECT kind, "cityId" FROM "LedgerEntry" WHERE "transferId" = 'xfer:${key}' `);
  assert.deepEqual(legs.map((l) => l.kind).sort(), ['TREASURY_TRANSFER_IN', 'TREASURY_TRANSFER_OUT']);
  assert.deepEqual(await adminRows('SELECT * FROM commitopia_transfer_imbalance'), []);
  assert.deepEqual(await driftRows(h), []);
});

test('treasury: insufficient funds, overflow, same city, xp and unknown city change nothing', { skip: SKIP_NO_POSTGRES }, async () => {
  const a = await cityOf(await fresh());
  const b = await cityOf(await fresh());
  const t = (over: Partial<Parameters<TreasuryService['transfer']>[0]>) =>
    treasury().transfer({ idempotencyKey: transferKey(), fromCityId: a.id, toCityId: b.id, amount: { coins: 10 }, reason: 'x', ...over });
  assert.deepEqual(await t({ amount: { coins: 281 } }), { ok: false, code: 'INSUFFICIENT_RESOURCES' });
  assert.deepEqual(await t({ toCityId: a.id }), { ok: false, code: 'SAME_CITY' });
  assert.deepEqual(await t({ amount: { coins: 0 } }), { ok: false, code: 'INVALID_DELTA' });
  assert.deepEqual(await t({ amount: { coins: -5 } }), { ok: false, code: 'INVALID_DELTA' });
  assert.deepEqual(await t({ amount: { xp: 5 } as never }), { ok: false, code: 'INVALID_DELTA' });
  assert.deepEqual(await t({ toCityId: randomUUID() }), { ok: false, code: 'UNKNOWN_CITY' });
  await trustedGrant(h, b.id, { coins: 1_999_999_720 }); // b now holds exactly MAX_BALANCE coins
  assert.deepEqual(await t({ amount: { coins: 1 } }), { ok: false, code: 'BALANCE_OVERFLOW' });
  assert.equal((await adminRows(`SELECT amount FROM "ResourceBalance" WHERE "cityId"='${a.id}' AND resource='COINS'`))[0]!.amount, 280, 'the debit rolled back with the failed credit');
  assert.deepEqual(await driftRows(h), []);
});

test('treasury: a replay is a no-op and the same key for a different transfer is refused', { skip: SKIP_NO_POSTGRES }, async () => {
  const a = await cityOf(await fresh());
  const b = await cityOf(await fresh());
  const c = await cityOf(await fresh());
  const key = transferKey();
  const base = { idempotencyKey: key, fromCityId: a.id, toCityId: b.id, amount: { research: 20 }, reason: 'r' };
  const first = await treasury().transfer(base);
  const again = await treasury().transfer(base);
  assert.ok(first.ok && !first.replayed && again.ok && again.replayed);
  assert.deepEqual(await treasury().transfer({ ...base, amount: { research: 21 } }), { ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  assert.deepEqual(await treasury().transfer({ ...base, toCityId: c.id }), { ok: false, code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal((await adminRows(`SELECT amount FROM "ResourceBalance" WHERE "cityId"='${a.id}' AND resource='RESEARCH'`))[0]!.amount, 25);
});

test('treasury: 12 parallel transfers with one key move the money once', { skip: SKIP_NO_POSTGRES }, async () => {
  const a = await cityOf(await fresh());
  const b = await cityOf(await fresh());
  const req = { idempotencyKey: transferKey(), fromCityId: a.id, toCityId: b.id, amount: { materials: 60 }, reason: 'p' };
  const res = await Promise.all(Array.from({ length: 12 }, () => treasury().transfer(req)));
  assert.ok(res.every((r) => r.ok));
  assert.equal(res.filter((r) => r.ok && !r.replayed).length, 1);
  assert.equal((await adminRows(`SELECT amount FROM "ResourceBalance" WHERE "cityId"='${a.id}' AND resource='MATERIALS'`))[0]!.amount, 200);
  assert.deepEqual(await adminRows('SELECT * FROM commitopia_transfer_imbalance'), []);
});

test('treasury: opposite transfers in parallel do not deadlock and conserve the total', { skip: SKIP_NO_POSTGRES }, async () => {
  const a = await cityOf(await fresh());
  const b = await cityOf(await fresh());
  const jobs: Array<ReturnType<TreasuryService['transfer']>> = [];
  for (let i = 0; i < 20; i += 1) {
    jobs.push(treasury().transfer({ idempotencyKey: transferKey(), fromCityId: a.id, toCityId: b.id, amount: { coins: 2 }, reason: 'ab' }));
    jobs.push(treasury().transfer({ idempotencyKey: transferKey(), fromCityId: b.id, toCityId: a.id, amount: { coins: 3 }, reason: 'ba' }));
  }
  const res = await Promise.all(jobs);
  assert.ok(res.every((r) => r.ok), JSON.stringify(res.filter((r) => !r.ok)));
  const sum = await adminRows(`SELECT sum(amount)::int AS s FROM "ResourceBalance" WHERE resource='COINS' AND "cityId" IN ('${a.id}','${b.id}')`);
  assert.equal(sum[0]!.s, 560);
  assert.deepEqual(await adminRows('SELECT * FROM commitopia_transfer_imbalance'), []);
  assert.deepEqual(await driftRows(h), []);
});
