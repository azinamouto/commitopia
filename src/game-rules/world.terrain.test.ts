import assert from 'node:assert/strict';
import test from 'node:test';
import type { CityState } from '../contracts';
import {
  BUILDING_DEFINITIONS,
  EXPANSION_TIERS,
  STARTER_AREA,
  STARTER_BRIDGE_TILE,
  createBaseTiles,
  createStarterCityState,
  generateTerrain,
  generateTerrainLayout,
  getLevelForXp,
  getTerrainMeta,
  getUnlockedBounds,
  validateCityState,
  validateFootprintPlacement,
  expandTerritory,
} from './index';

const G = 16;
const SEEDS = Array.from({ length: 400 }, (_, i) => i * 7919 + 1);

test('same seed and version give identical terrain; different seeds differ', () => {
  assert.deepEqual(generateTerrain(42), generateTerrain(42));
  assert.notDeepEqual(generateTerrain(42), generateTerrain(43));
});

test('unknown terrain version throws instead of silently re-rolling', () => {
  assert.throws(() => generateTerrain(1, G, 99));
});

test('seed sweep: grid shape, starter area, bridge tile and starter placements are valid', () => {
  for (const seed of SEEDS) {
    const { tiles, river } = generateTerrainLayout(seed);
    assert.equal(tiles.length, G * G, `seed ${seed}`);
    tiles.forEach((t, i) => assert.ok(t.x === i % G && t.y === Math.floor(i / G), `seed ${seed} index ${i}`));

    for (let y = STARTER_AREA.minY; y <= STARTER_AREA.maxY; y++) {
      for (let x = STARTER_AREA.minX; x <= STARTER_AREA.maxX; x++) {
        const t = tiles[y * G + x];
        assert.ok(t.terrain === 'grass' || t.terrain === 'stone', `seed ${seed} starter tile ${x},${y} is ${t.terrain}`);
        assert.equal(t.decor, null, `seed ${seed} decor in starter ${x},${y}`);
      }
    }
    assert.equal(tiles[STARTER_BRIDGE_TILE.y * G + STARTER_BRIDGE_TILE.x].terrain, 'water', `seed ${seed}`);

    const city = createStarterCityState(1000, { seed });
    assert.deepEqual(city.terrain, { seed, version: 1 });
    for (const b of city.buildings) {
      const def = BUILDING_DEFINITIONS[b.definitionId];
      const check = validateFootprintPlacement({ ...city, buildings: [] }, def, b.x, b.y);
      assert.ok(check.valid, `seed ${seed} starter ${b.id}: ${check.message}`);
    }
    // River is a single connected channel from top to bottom edge, narrow enough to bridge.
    for (let y = 0; y < G; y++) {
      const row = [...river].filter((k) => k.endsWith(`,${y}`)).length;
      assert.ok(row >= 1 && row <= 3, `seed ${seed} river row ${y} width ${row}`);
    }
  }
});

test('seed sweep: all land is reachable from the Town Hall (rivers crossed by bridge) and expansion adds buildable land', () => {
  for (const seed of SEEDS) {
    const { tiles, river } = generateTerrainLayout(seed);
    const passable = (x: number, y: number): boolean => {
      const t = tiles[y * G + x];
      return Boolean(t) && (t.terrain !== 'water' || river.has(`${x},${y}`));
    };
    const seen = new Set<string>(['6,8']);
    const queue: Array<[number, number]> = [[6, 8]];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= G || ny >= G || seen.has(`${nx},${ny}`) || !passable(nx, ny)) continue;
        seen.add(`${nx},${ny}`);
        queue.push([nx, ny]);
      }
    }
    for (const t of tiles) {
      if (t.terrain === 'water') continue;
      assert.ok(seen.has(`${t.x},${t.y}`), `seed ${seed}: land ${t.x},${t.y} disconnected`);
    }

    let prev = 0;
    for (const tier of EXPANSION_TIERS) {
      const b = getUnlockedBounds(G, tier.size);
      let buildable = 0;
      for (let y = b.minY; y <= b.maxY; y++) {
        for (let x = b.minX; x <= b.maxX; x++) {
          const t = tiles[y * G + x];
          if (t.terrain === 'grass' || t.terrain === 'sand' || t.terrain === 'stone') buildable++;
        }
      }
      if (prev) assert.ok(buildable >= prev + 20, `seed ${seed} tier ${tier.size} adds only ${buildable - prev}`);
      prev = buildable;
    }
  }
});

test('terrain varies across seeds (sand, trees, sea all appear)', () => {
  const kinds = new Set<string>();
  for (const seed of SEEDS.slice(0, 50)) {
    for (const t of generateTerrain(seed)) {
      kinds.add(t.terrain);
      if (t.decor) kinds.add(t.decor);
    }
  }
  for (const k of ['grass', 'water', 'sand', 'stone', 'tree_oak', 'tree_pine']) assert.ok(kinds.has(k), k);
});

test('legacy saves without terrain metadata keep their stored tiles and placements (explicit v0)', () => {
  const legacy = JSON.parse(JSON.stringify(createStarterCityState(1000, { terrainVersion: 0 }))) as CityState;
  assert.equal(legacy.terrain, undefined);
  assert.deepEqual(legacy.tiles, [...createBaseTiles(G)].map((t) => legacy.tiles[t.y * G + t.x]));
  const loaded = validateCityState(legacy);
  assert.ok(loaded);
  assert.deepEqual(loaded.tiles, legacy.tiles);
  assert.deepEqual(loaded.buildings, legacy.buildings);
  assert.deepEqual(getTerrainMeta(loaded), { seed: 0, version: 0 });
});

test('terrain metadata and tiles survive a validate round trip', () => {
  const city = createStarterCityState(1000, { seed: 5 });
  const loaded = validateCityState(JSON.parse(JSON.stringify(city)));
  assert.ok(loaded);
  assert.deepEqual(loaded.terrain, { seed: 5, version: 1 });
  assert.deepEqual(loaded.tiles, city.tiles);
});

test('DT-105: invalid expansion is rejected without resource loss; valid one charges once and keeps world', () => {
  const city = createStarterCityState(1000, { seed: 9 });
  const tooEarly = expandTerritory(city, 2000);
  assert.equal(tooEarly.ok, false);

  const rich: CityState = {
    ...city,
    resources: { materials: 1000, coins: 1000, research: 1000, xp: 5000 },
    level: getLevelForXp(5000),
  };
  const ok = expandTerritory(rich, 3000);
  assert.ok(ok.ok);
  if (!ok.ok) return;
  assert.equal(ok.state.unlockedGridSize, 14);
  assert.equal(ok.state.resources.materials, 1000 - 110);
  assert.deepEqual(ok.state.tiles, rich.tiles);
  assert.deepEqual(ok.state.buildings, rich.buildings);
  assert.deepEqual(ok.state.terrain, rich.terrain);
  const reloaded = validateCityState(JSON.parse(JSON.stringify(ok.state)));
  assert.equal(reloaded?.unlockedGridSize, 14);
});
