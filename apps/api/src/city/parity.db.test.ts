import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SKIP_NO_POSTGRES } from '../testing/db';
import { driftRows, getCity, login, startHarness, trustedGrant, type Harness } from '../testing/app';
import type { BuildingId, CityState } from '../shared/domain-types';
import { BUILDING_DEFINITIONS, demolishBuilding, expandTerritory, placeBuilding, upgradeBuilding, validateFootprintPlacement } from '../shared/game-rules';
import { awardKey, newStepContext, runRule } from './command-steps';

// AC-404.5: the same seeded command sequence through the in-memory rule pipeline and through the API (PostgreSQL)
// yields the same buildings, balances, level and XP after every command. Real PostgreSQL only.
let h: Harness;
before(async () => {
  if (SKIP_NO_POSTGRES) return;
  h = await startHarness();
});
after(async () => {
  if (h) await h.close();
});

/** mulberry32: small deterministic PRNG so a failure reproduces from the seed. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const signature = (s: Array<{ definitionId: string; x: number; y: number; level: number; status: string; rotation: number }>) =>
  s.map((b) => `${b.definitionId}@${b.x},${b.y} L${b.level} ${b.status} r${b.rotation}`).sort();

test('AC-404.5: 200 seeded commands give identical state in memory and through the API', { skip: SKIP_NO_POSTGRES }, async () => {
  const p = await login(h, 'parity');
  const start = await getCity(h, p);
  await trustedGrant(h, start.id, { materials: 6000, coins: 6000, research: 600 });
  const snap = (await h.http().get('/api/v1/city').set('Cookie', p.cookie)).body;

  let memory: CityState = {
    id: snap.id, slug: snap.slug, name: snap.name, ownerName: 'p', rulesVersion: snap.rulesVersion,
    gridSize: snap.gridSize, unlockedGridSize: snap.unlockedGridSize, tiles: snap.tiles,
    buildings: snap.buildings.map((b: { id: string; definitionId: BuildingId; x: number; y: number; level: number; rotation: 0; status: 'active'; buildStartedAt: string; buildEndsAt: string }) => ({
      ...b, buildStartedAt: Date.parse(b.buildStartedAt), buildEndsAt: Date.parse(b.buildEndsAt),
    })),
    resources: snap.balances, level: snap.level, ledger: [], processedEventKeys: [], dailyEventCounts: {}, dailyCappedCounts: {},
    calendarClaimedDays: [], unlockedAchievements: snap.unlockedAchievements, unlockedTechnologies: [], demoBatchIndex: 0,
    lastSyncedAt: null, createdAt: '', updatedAt: '',
  };
  const claimed = new Set<string>();
  const random = rng(20261224);
  const types = Object.keys(BUILDING_DEFINITIONS).filter((t) => t !== 'town_hall') as BuildingId[];
  let revision = snap.revision as number;
  let rejected = 0;
  let succeeded = 0;

  for (let i = 0; i < 200; i += 1) {
    h.clock.advance(5_000);
    const now = h.clock.now().getTime();
    // Lazy completion happens in the API; the in-memory side applies the same time-based status.
    memory = { ...memory, buildings: memory.buildings.map((b) => (b.status === 'constructing' && now >= b.buildEndsAt ? { ...b, status: 'active' as const } : b)) };
    const ctx = newStepContext(memory, claimed);
    const roll = random();
    const body: { path: string; method: 'post' | 'patch' | 'delete'; payload: Record<string, unknown> } = { path: '', method: 'post', payload: {} };
    let failure: { code: string } | null;
    let find: { definitionId: string; x: number; y: number } | null = null;

    if (roll < 0.6) {
      const def = types[Math.floor(random() * types.length)]!;
      let x = Math.floor(random() * memory.unlockedGridSize + 2);
      let y = Math.floor(random() * memory.unlockedGridSize + 2);
      for (let t = 0; t < 40 && !validateFootprintPlacement(memory, BUILDING_DEFINITIONS[def], x, y).valid; t += 1) {
        x = Math.floor(random() * memory.unlockedGridSize);
        y = Math.floor(random() * memory.unlockedGridSize);
      }
      failure = runRule(ctx, (s) => placeBuilding(s, def, x, y, now, `m${i}`), awardKey.build(def));
      Object.assign(body, { path: '/city/buildings', method: 'post', payload: { definitionId: def, x, y } });
    } else if (roll < 0.85 && memory.buildings.length > 0) {
      const b = memory.buildings[Math.floor(random() * memory.buildings.length)]!;
      find = b;
      failure = runRule(ctx, (s) => upgradeBuilding(s, b.id, now), awardKey.upgrade(b.definitionId, b.level + 1));
      Object.assign(body, { method: 'post', payload: {} });
    } else if (roll < 0.95 && memory.buildings.length > 0) {
      const b = memory.buildings[Math.floor(random() * memory.buildings.length)]!;
      find = b;
      failure = runRule(ctx, (s) => demolishBuilding(s, b.id, now), null);
      Object.assign(body, { method: 'delete', payload: {} });
    } else {
      failure = runRule(ctx, (s) => expandTerritory(s, now), null);
      Object.assign(body, { path: '/city/expand', method: 'post', payload: {} });
    }

    if (find) {
      const sb = (await getCity(h, p)).buildings.find((b) => b.definitionId === find!.definitionId && b.x === find!.x && b.y === find!.y)!;
      body.path = roll < 0.85 ? `/city/buildings/${sb.id}/upgrade` : `/city/buildings/${sb.id}`;
    }

    const req = h.http()[body.method](`/api/v1${body.path}`).set(p.headers(randomUUID()));
    const res = await req.send({ expectedRevision: revision, ...body.payload });

    if (failure) {
      rejected += 1;
      assert.equal(res.body?.error?.code, failure.code, `step ${i}: ${JSON.stringify(res.body)}`);
    } else {
      succeeded += 1;
      assert.ok(res.status === 200 || res.status === 201, `step ${i}: ${JSON.stringify(res.body)}`);
      revision = res.body.revision;
      for (const a of ctx.newAwards) claimed.add(a);
      memory = ctx.state;
    }

    const server = await getCity(h, p);
    assert.equal(server.revision, revision, `step ${i} revision`);
    assert.deepEqual(server.balances, memory.resources, `step ${i} balances`);
    assert.equal(server.level, memory.level, `step ${i} level`);
    assert.equal(server.xp, memory.resources.xp, `step ${i} xp`);
    assert.equal(server.unlockedGridSize, memory.unlockedGridSize, `step ${i} grid`);
    assert.deepEqual(signature(server.buildings), signature(memory.buildings), `step ${i} buildings`);
  }
  assert.ok(succeeded > 60 && rejected > 10, `sequence should exercise both paths (ok ${succeeded}, rejected ${rejected})`);
  assert.deepEqual(await driftRows(h), []);
});
