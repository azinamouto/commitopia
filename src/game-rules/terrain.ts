import type { CityState, CityTile, DecorType, TerrainMeta, TerrainType } from '../contracts';

/**
 * Seeded, versioned terrain (DT-101/DT-102). Pure and deterministic: the same (seed, version, gridSize)
 * always yields the same tiles. Version 0 is the pre-seed hand-authored map and is only used for saves
 * and showcase towns that predate terrain metadata; those keep their stored tiles untouched.
 */
export const TERRAIN_VERSION = 1;
export const LEGACY_TERRAIN_VERSION = 0;

/**
 * Starter rectangle (inclusive). It always holds grass/stone with no decor, no sand and no water, so the
 * Town Hall plaza, the starter road row and every starter building are placeable on every seed.
 */
export const STARTER_AREA = { minX: 3, maxX: 9, minY: 3, maxY: 10 } as const;
/** The starter road row ends at the bridge tile; terrain v1 guarantees river water at this tile. */
export const STARTER_BRIDGE_TILE = { x: 10, y: 8 } as const;
const PLAZA = { minX: 6, maxX: 7, minY: 6, maxY: 7 } as const;

export interface TerrainLayout {
  tiles: CityTile[];
  /** Tiles of the river channel (bridgeable). Other water is open sea along the west/north edge. */
  river: ReadonlySet<string>;
}

export function isStarterArea(x: number, y: number): boolean {
  return x >= STARTER_AREA.minX && x <= STARTER_AREA.maxX && y >= STARTER_AREA.minY && y <= STARTER_AREA.maxY;
}

/** Terrain description of a city. Saves without metadata are version 0 (stored tiles are authoritative). */
export function getTerrainMeta(state: Pick<CityState, 'terrain'>): TerrainMeta {
  return state.terrain ?? { seed: 0, version: LEGACY_TERRAIN_VERSION };
}

/** Normalizes any number to an unsigned 32-bit seed. */
export function normalizeSeed(seed: number): number {
  return Number.isFinite(seed) ? Math.floor(seed) >>> 0 : 0;
}

/** Deterministic hash in [0, 1) of a seed, a salt and two integers. */
function hash01(seed: number, salt: number, a: number, b: number): number {
  let h = (Math.imul(seed | 0, 2246822519) ^ Math.imul(salt | 0, 3266489917) ^ Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1) on a lattice of `cell` tiles; used for forest clusters. */
function valueNoise(seed: number, salt: number, x: number, y: number, cell: number): number {
  const fx = x / cell;
  const fy = y / cell;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const v00 = hash01(seed, salt, x0, y0);
  const v10 = hash01(seed, salt, x0 + 1, y0);
  const v01 = hash01(seed, salt, x0, y0 + 1);
  const v11 = hash01(seed, salt, x0 + 1, y0 + 1);
  return (v00 * (1 - sx) + v10 * sx) * (1 - sy) + (v01 * (1 - sx) + v11 * sx) * sy;
}

const key = (x: number, y: number): string => `${x},${y}`;

/** River: top edge to bottom edge, 4-connected, at most 3 tiles wide per row, 1 wide at the starter bridge. */
function buildRiver(seed: number, gridSize: number): Set<string> {
  const river = new Set<string>();
  const minX = STARTER_BRIDGE_TILE.x;
  const maxX = Math.min(gridSize - 4, STARTER_BRIDGE_TILE.x + 2);
  const cols: number[] = [];
  let x = minX + Math.floor(hash01(seed, 1, 0, 0) * (maxX - minX + 1));
  for (let y = 0; y < gridSize; y++) {
    const r = hash01(seed, 2, y, 0);
    if (r < 0.3) x -= 1;
    else if (r > 0.7) x += 1;
    x = Math.max(minX, Math.min(maxX, x));
    cols.push(x);
  }
  // Pin a 1-wide straight run (y 3..10) through the starter bridge tile so the starter road always crosses it.
  for (let y = STARTER_BRIDGE_TILE.y - 5; y <= STARTER_BRIDGE_TILE.y + 2; y++) cols[y] = STARTER_BRIDGE_TILE.x;
  for (let y = 0; y < gridSize; y++) {
    river.add(key(cols[y], y));
    if (y > 0) {
      // Fill the horizontal gap to the previous row so the channel is 4-connected.
      for (let gx = Math.min(cols[y], cols[y - 1]); gx <= Math.max(cols[y], cols[y - 1]); gx++) river.add(key(gx, y));
    }
  }
  return river;
}

/** Sea: a wobbling shoreline 0..2 tiles deep on the west edge and the west part of the north edge. */
function buildSea(seed: number, gridSize: number): Set<string> {
  const sea = new Set<string>();
  let depth = 1;
  for (let y = 0; y < gridSize; y++) {
    const r = hash01(seed, 3, y, 0);
    if (r < 0.3) depth -= 1;
    else if (r > 0.7) depth += 1;
    depth = Math.max(0, Math.min(2, depth));
    for (let x = 0; x < depth; x++) sea.add(key(x, y));
  }
  // North edge stops well short of the river (x >= 10) so sea and river never merge.
  let north = 1;
  for (let x = 0; x <= 7; x++) {
    const r = hash01(seed, 4, x, 0);
    if (r < 0.3) north -= 1;
    else if (r > 0.7) north += 1;
    north = Math.max(0, Math.min(2, north));
    for (let y = 0; y < north; y++) sea.add(key(x, y));
  }
  return sea;
}

/**
 * Generates the tile grid. Throws on an unknown version so a newer save is never silently re-rolled.
 * shortcut: one island layout family (river + west/north sea); add biomes by bumping TERRAIN_VERSION.
 */
export function generateTerrainLayout(seed: number, gridSize = 16, version = TERRAIN_VERSION): TerrainLayout {
  if (version !== TERRAIN_VERSION) throw new Error(`Unsupported terrain version ${version}`);
  if (!Number.isInteger(gridSize) || gridSize < 14) throw new Error(`Unsupported grid size ${gridSize}`);
  const s = normalizeSeed(seed);
  const river = buildRiver(s, gridSize);
  const sea = buildSea(s, gridSize);
  // Land cut off from the Town Hall by the sea (e.g. a corner behind a wobbling shoreline) becomes sea,
  // so every land tile is reachable (rivers are crossed by bridges).
  const reached = new Set<string>([key(6, 8)]);
  const stack: Array<[number, number]> = [[6, 8]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= gridSize || ny >= gridSize || reached.has(key(nx, ny)) || sea.has(key(nx, ny))) continue;
      reached.add(key(nx, ny));
      stack.push([nx, ny]);
    }
  }
  for (let y = 0; y < gridSize; y++) for (let x = 0; x < gridSize; x++) if (!reached.has(key(x, y))) sea.add(key(x, y));
  const isWater = (x: number, y: number): boolean => river.has(key(x, y)) || sea.has(key(x, y));

  const tiles: CityTile[] = [];
  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      let terrain: TerrainType = 'grass';
      if (isWater(x, y)) {
        terrain = 'water';
      } else if (x >= PLAZA.minX && x <= PLAZA.maxX && y >= PLAZA.minY && y <= PLAZA.maxY) {
        terrain = 'stone';
      } else if (!isStarterArea(x, y)) {
        const nearWater = isWater(x - 1, y) || isWater(x + 1, y) || isWater(x, y - 1) || isWater(x, y + 1);
        if (nearWater && hash01(s, 5, x, y) < 0.55) terrain = 'sand';
      }

      let decor: DecorType = null;
      if (terrain === 'grass' && !isStarterArea(x, y)) {
        const forest = valueNoise(s, 6, x, y, 4);
        const h = hash01(s, 7, x, y);
        if (forest > 0.58 && h < 0.5) decor = h < 0.25 ? 'tree_oak' : 'tree_pine';
        else if (h > 0.97) decor = 'rock';
        else if (h > 0.93) decor = 'bush';
        else if (h > 0.9) decor = 'flowers';
      }
      tiles.push({ x, y, terrain, decor });
    }
  }
  return { tiles, river };
}

export function generateTerrain(seed: number, gridSize = 16, version = TERRAIN_VERSION): CityTile[] {
  return generateTerrainLayout(seed, gridSize, version).tiles;
}
