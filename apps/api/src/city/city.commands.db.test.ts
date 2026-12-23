import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SKIP_NO_POSTGRES } from '../testing/db';
import { driftRows, freeSpots, getCity, login, startHarness, trustedGrant, type Harness, type Player } from '../testing/app';

// DT-404 / DT-405 acceptance (AC-404.x, AC-405.1, AC-405.2). Real PostgreSQL only; skipped, loudly, when DATABASE_URL is unset.
let h: Harness;
let n = 0;

before(async () => {
  if (SKIP_NO_POSTGRES) return;
  h = await startHarness();
});
after(async () => {
  if (h) await h.close();
});

const fresh = () => login(h, `player${(n += 1)}`);

function post(p: Player, path: string, body: unknown, key: string = randomUUID()) {
  return h.http().post(`/api/v1${path}`).set(p.headers(key)).send(body as object);
}
function patch(p: Player, path: string, body: unknown, key: string = randomUUID()) {
  return h.http().patch(`/api/v1${path}`).set(p.headers(key)).send(body as object);
}
function del(p: Player, path: string, body: unknown, key: string = randomUUID()) {
  return h.http().delete(`/api/v1${path}`).set(p.headers(key)).send(body as object);
}
async function placeAt(p: Player, definitionId: string, spotIndex = 0) {
  const c = await getCity(h, p);
  const spots = await freeSpots(h, p, definitionId as never, spotIndex + 1);
  const s = spots[spotIndex]!;
  return { c, res: await post(p, '/city/buildings', { expectedRevision: c.revision, definitionId, x: s.x, y: s.y }), spot: s };
}

test('new city: starter grant is one ledger entry, 11 starter buildings, balances reconcile', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const city = await getCity(h, p);
  assert.equal(city.revision, 1);
  assert.deepEqual(city.balances, { materials: 260, coins: 280, research: 45, xp: 0 });
  assert.equal(city.buildings.length, 11);
  assert.deepEqual(await driftRows(h), []);
});

test('place: charges cost, revision +1 exactly, ledger entry returned (AC-404.1, AC-405.1)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const { c, res } = await placeAt(p, 'cottage');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.revision, c.revision + 1);
  assert.deepEqual(res.body.balances, { materials: 225, coins: 255, research: 45, xp: 18 });
  assert.equal(res.body.ledgerEntry.kind, 'BUILD');
  assert.equal(res.body.upsertedBuildings.length, 1);
  assert.equal((await getCity(h, p)).revision, c.revision + 1);
  assert.deepEqual(await driftRows(h), []);
});

test('retry with the same key replays the stored response and charges once (AC-405.2)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const before = await getCity(h, p);
  const [s] = await freeSpots(h, p, 'cottage', 1);
  const body = { expectedRevision: before.revision, definitionId: 'cottage', x: s!.x, y: s!.y };
  const key = randomUUID();
  const a = await post(p, '/city/buildings', body, key);
  const b = await post(p, '/city/buildings', body, key);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.equal(b.headers['idempotent-replay'], 'true');
  assert.deepEqual(b.body, a.body);
  const after = await getCity(h, p);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.balances.materials, before.balances.materials! - 35);
  assert.deepEqual(await driftRows(h), []);
});

test('same key with a different body is 422 IDEMPOTENCY_KEY_REUSED; missing or malformed key is 400', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await getCity(h, p);
  const [s1, s2] = await freeSpots(h, p, 'cottage', 2);
  const key = randomUUID();
  assert.equal((await post(p, '/city/buildings', { expectedRevision: c.revision, definitionId: 'cottage', x: s1!.x, y: s1!.y }, key)).status, 201);
  const reused = await post(p, '/city/buildings', { expectedRevision: c.revision, definitionId: 'cottage', x: s2!.x, y: s2!.y }, key);
  assert.equal(reused.status, 422);
  assert.equal(reused.body.error.code, 'IDEMPOTENCY_KEY_REUSED');
  const headers = { ...p.headers() } as Record<string, string>;
  delete headers['Idempotency-Key'];
  const missing = await h.http().post('/api/v1/city/buildings').set(headers).send({ expectedRevision: 9, definitionId: 'cottage', x: 1, y: 1 });
  assert.equal(missing.body.error.code, 'IDEMPOTENCY_KEY_REQUIRED');
  const bad = await post(p, '/city/buildings', { expectedRevision: 9, definitionId: 'cottage', x: 1, y: 1 }, 'not-a-uuid');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'VALIDATION_FAILED');
});

test('stale revision: 409 REVISION_CONFLICT with currentRevision and no side effects', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await getCity(h, p);
  const [s] = await freeSpots(h, p, 'cottage', 1);
  const res = await post(p, '/city/buildings', { expectedRevision: c.revision + 5, definitionId: 'cottage', x: s!.x, y: s!.y });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'REVISION_CONFLICT');
  assert.equal(res.body.error.currentRevision, c.revision);
  assert.deepEqual(await getCity(h, p), c);
});

test('rule rejection changes nothing (not even the revision) and a retry gets the same answer', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await getCity(h, p);
  const hall = c.buildings.find((b) => b.definitionId === 'town_hall')!;
  const key = randomUUID();
  const body = { expectedRevision: c.revision, definitionId: 'cottage', x: hall.x, y: hall.y };
  const a = await post(p, '/city/buildings', body, key);
  assert.equal(a.status, 409);
  assert.equal(a.body.error.code, 'OCCUPIED');
  const b = await post(p, '/city/buildings', body, key);
  assert.equal(b.status, 409);
  assert.equal(b.body.error.code, 'OCCUPIED');
  assert.deepEqual(await getCity(h, p), c);
  // Locked territory and a locked building are stable error codes too (AC-404.2).
  const locked = await post(p, '/city/buildings', { expectedRevision: c.revision, definitionId: 'cottage', x: 15, y: 15 });
  assert.equal(locked.body.error.code, 'LOCKED_TERRITORY');
  assert.equal(locked.status, 422);
  const [s] = await freeSpots(h, p, 'tech_hq', 1);
  const lockedBuilding = await post(p, '/city/buildings', { expectedRevision: c.revision, definitionId: 'tech_hq', x: s!.x, y: s!.y });
  assert.equal(lockedBuilding.body.error.code, 'LOCKED_BUILDING');
});

test('manipulated bodies are rejected with VALIDATION_FAILED (AC-404.4)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await getCity(h, p);
  const ok = { expectedRevision: c.revision, definitionId: 'cottage', x: 3, y: 3 };
  const cases: Array<[string, Record<string, unknown>]> = [
    ['extra field', { ...ok, balances: { materials: 9_999_999 } }],
    ['grant attempt', { ...ok, xp: 5000 }],
    ['negative coordinate', { ...ok, x: -1 }],
    ['unknown building', { ...ok, definitionId: 'death_star' }],
    ['decimal rotation', { ...ok, rotation: 1.5 }],
    ['string revision', { ...ok, expectedRevision: '1' }],
    ['missing revision', { definitionId: 'cottage', x: 3, y: 3 }],
  ];
  for (const [name, body] of cases) {
    const res = await post(p, '/city/buildings', body);
    assert.equal(res.status, 400, name);
    assert.equal(res.body.error.code, 'VALIDATION_FAILED', name);
  }
  assert.deepEqual(await getCity(h, p), c);
});

test('move, rotate, upgrade and demolish (AC-404.1)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  let c = await getCity(h, p);
  const cottage = c.buildings.find((b) => b.definitionId === 'cottage')!;

  // move: old tile becomes free, the occupancy table follows
  const [free] = await freeSpots(h, p, 'cottage', 1);
  const moved = await patch(p, `/city/buildings/${cottage.id}/move`, { expectedRevision: c.revision, x: free!.x, y: free!.y });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.revision, c.revision + 1);
  assert.equal(moved.body.ledgerEntry, null);
  const reuse = await place(p, 'cottage', cottage.x, cottage.y, moved.body.revision);
  assert.equal(reuse.status, 201, JSON.stringify(reuse.body));
  c = await getCity(h, p);

  // rotate to an explicit target, rotation is idempotent in effect
  const rot = await patch(p, `/city/buildings/${cottage.id}/rotate`, { expectedRevision: c.revision, rotation: 3 });
  assert.equal(rot.status, 200, JSON.stringify(rot.body));
  assert.equal(rot.body.upsertedBuildings[0].rotation, 3);
  c = await getCity(h, p);
  const road = c.buildings.find((b) => b.definitionId === 'road')!;
  const notRot = await patch(p, `/city/buildings/${road.id}/rotate`, { expectedRevision: c.revision, rotation: 1 });
  assert.equal(notRot.body.error.code, 'NOT_ROTATABLE');

  // upgrade
  const up = await post(p, `/city/buildings/${cottage.id}/upgrade`, { expectedRevision: c.revision });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.ledgerEntry.kind, 'UPGRADE');
  assert.equal(up.body.upsertedBuildings[0].level, 2);
  c = await getCity(h, p);
  const maxed = await post(p, `/city/buildings/${road.id}/upgrade`, { expectedRevision: c.revision });
  assert.equal(maxed.body.error.code, 'MAX_LEVEL');

  // demolish: refund entry, building gone
  const dem = await del(p, `/city/buildings/${cottage.id}`, { expectedRevision: c.revision });
  assert.equal(dem.status, 200, JSON.stringify(dem.body));
  assert.equal(dem.body.ledgerEntry.kind, 'DEMOLISH_REFUND');
  assert.deepEqual(dem.body.removedBuildingIds, [cottage.id]);
  const hall = c.buildings.find((b) => b.definitionId === 'town_hall')!;
  const notDem = await del(p, `/city/buildings/${hall.id}`, { expectedRevision: dem.body.revision });
  assert.equal(notDem.body.error.code, 'NOT_DEMOLISHABLE');
  assert.deepEqual(await driftRows(h), []);
});

async function place(p: Player, definitionId: string, x: number, y: number, revision: number) {
  return post(p, '/city/buildings', { expectedRevision: revision, definitionId, x, y });
}

test('no XP farming: build and demolish in a loop pays build XP once per type (approved decision)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const [s] = await freeSpots(h, p, 'cottage', 1);
  let c = await getCity(h, p);
  for (let i = 0; i < 12; i += 1) {
    const b = await place(p, 'cottage', s!.x, s!.y, c.revision);
    assert.equal(b.status, 201, `build ${i}: ${JSON.stringify(b.body)}`);
    const id = b.body.upsertedBuildings[0].id as string;
    const d = await del(p, `/city/buildings/${id}`, { expectedRevision: b.body.revision });
    assert.equal(d.status, 200, `demolish ${i}`);
    c = await getCity(h, p);
  }
  assert.equal(c.xp, 18, 'only the first cottage pays XP');
  assert.equal(c.level, 1);
  assert.ok(c.balances.materials! < 260, 'every cycle still costs net resources');
  assert.deepEqual(await driftRows(h), []);
});

test('level up pays each level reward once, in the same revision as the XP (AC-405.1)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c0 = await getCity(h, p);
  await trustedGrant(h, c0.id, { xp: 130, materials: 100, coins: 100 });
  const { c, res } = await placeAt(p, 'cottage');
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.level, 2);
  assert.equal(res.body.revision, c.revision + 1, 'grant before this command bumped once; the command bumps once');
  const ledger = await h.http().get('/api/v1/ledger').set('Cookie', p.cookie);
  const kinds = ledger.body.items.map((e: { kind: string }) => e.kind);
  assert.equal(kinds.filter((k: string) => k === 'LEVEL_REWARD').length, 1);
  assert.deepEqual(await driftRows(h), []);
});

test('lazy construction completion: effects count after buildEndsAt without any job (AC-404.6)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const { res } = await placeAt(p, 'cottage');
  const id = res.body.upsertedBuildings[0].id as string;
  let c = await getCity(h, p);
  assert.equal(c.buildings.find((b) => b.id === id)!.status, 'constructing');
  const early = await post(p, `/city/buildings/${id}/upgrade`, { expectedRevision: c.revision });
  assert.equal(early.body.error.code, 'STILL_CONSTRUCTING');
  h.clock.advance(60_000);
  c = await getCity(h, p);
  assert.equal(c.buildings.find((b) => b.id === id)!.status, 'active');
  const up = await post(p, `/city/buildings/${id}/upgrade`, { expectedRevision: c.revision });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal((await getCity(h, p)).buildings.find((b) => b.id === id)!.level, 2);
});

test('expand territory needs level and resources, then raises the grid (AC-404.1)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  let c = await getCity(h, p);
  const early = await post(p, '/city/expand', { expectedRevision: c.revision });
  assert.equal(early.body.error.code, 'LEVEL_REQUIRED');
  await trustedGrant(h, c.id, { xp: 400, materials: 400, coins: 400, research: 100 });
  const lv = await placeAt(p, 'cottage');
  assert.equal(lv.res.body.level, 3);
  c = await getCity(h, p);
  const ex = await post(p, '/city/expand', { expectedRevision: c.revision });
  assert.equal(ex.status, 200, JSON.stringify(ex.body));
  assert.equal(ex.body.unlockedGridSize, 14);
  assert.equal(ex.body.ledgerEntry.kind, 'EXPAND');
  assert.deepEqual(await driftRows(h), []);
});

test('import-layout charges real balances, skips what it cannot afford, never grants (AC-404.7)', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await fresh();
  const c = await getCity(h, p);
  const spots = await freeSpots(h, p, 'workshop', 30);
  const placements = spots.map((s) => ({ definitionId: 'workshop', x: s.x, y: s.y }));
  const res = await post(p, '/city/import-layout', { expectedRevision: c.revision, placements });
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  const placed = res.body.outcomes.filter((o: { placed: boolean }) => o.placed).length;
  assert.ok(placed > 0 && placed < placements.length, `placed ${placed} of ${placements.length}`);
  assert.ok(res.body.outcomes.some((o: { errorCode?: string }) => o.errorCode === 'INSUFFICIENT_RESOURCES'));
  for (const v of Object.values(res.body.balances as Record<string, number>)) assert.ok(v >= 0);
  assert.equal(res.body.revision, c.revision + 1, 'one revision for the whole import');
  assert.equal(res.body.xp, 24, 'workshop XP once, not per placement');
  assert.deepEqual(await driftRows(h), []);

  for (const field of ['balances', 'xp', 'ledger', 'processedEventKeys', 'level']) {
    const tampered = await post(p, '/city/import-layout', { expectedRevision: res.body.revision, placements: [], [field]: 1_000_000 });
    assert.equal(tampered.status, 400, field);
  }
  const tooMany = await post(p, '/city/import-layout', { expectedRevision: res.body.revision, placements: Array.from({ length: 401 }, () => ({ definitionId: 'road', x: 1, y: 1 })) });
  assert.equal(tooMany.status, 400);
});

test('another user cannot see or touch my buildings: 404, never 403 (AC-403.2)', { skip: SKIP_NO_POSTGRES }, async () => {
  const alice = await fresh();
  const bob = await fresh();
  const ac = await getCity(h, alice);
  const bc = await getCity(h, bob);
  const target = ac.buildings.find((b) => b.definitionId === 'cottage')!;
  const attempts = [
    patch(bob, `/city/buildings/${target.id}/move`, { expectedRevision: bc.revision, x: 3, y: 3 }),
    patch(bob, `/city/buildings/${target.id}/rotate`, { expectedRevision: bc.revision, rotation: 1 }),
    post(bob, `/city/buildings/${target.id}/upgrade`, { expectedRevision: bc.revision }),
    del(bob, `/city/buildings/${target.id}`, { expectedRevision: bc.revision }),
  ];
  for (const r of await Promise.all(attempts)) assert.equal(r.status, 404);
  assert.deepEqual(await getCity(h, alice), ac);
  assert.deepEqual(await getCity(h, bob), bc);
});
