import { hash2 } from './core.ts';
import { EDGE_OFFSETS, EDGE_ORDER, anchorWorld, bridgeKey, buildingKey, buildingShadowKey, depthOf, groundKey, landOverlayKeys, pathMask, rimKey, roadKey, waterOverlayKeys } from '../../../assets/next/autotile.ts';
import type { BuildingKey, TerrainKind } from '../../../assets/next/types.ts';

export interface DrawItem {
  key: string;
  /** World position of the sprite anchor. */
  x: number;
  y: number;
  depth: number;
  layer: 'ground' | 'ground-overlay' | 'shadow' | 'object';
  /** Water frame index when the sprite is an animated water tile. */
  anim?: number;
}

export interface SceneDef {
  id: string;
  title: string;
  size: number;
  items: DrawItem[];
  counts: { buildings: number; trees: number; roads: number; bridges: number };
}

const FOOT: Record<BuildingKey, number> = {
  town_hall: 2, cottage: 1, house: 1, apartment: 2, workshop: 1, studio: 2, research_lab: 2, tech_hq: 2,
  power_plant: 1, park: 1, library: 1, community_center: 2,
};

interface Placed { id: BuildingKey; level: number; gx: number; gy: number }

/** Deterministic showcase world. Terrain, roads and placement here only exercise the art; they are not game rules. */
function buildWorld(id: string, title: string, N: number, density: number, seed: number): SceneDef {
  const terrain: TerrainKind[][] = Array.from({ length: N }, () => Array<TerrainKind>(N).fill('grass'));
  const road = new Set<string>();
  const bridge = new Set<string>();
  const occupied = new Set<string>();
  const key = (x: number, y: number): string => `${x},${y}`;
  const inb = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < N && y < N;

  // River along +gy with a gentle meander, widening into a pond near the top.
  const rc = Math.round(N * 0.62);
  for (let y = 2; y < N - 2; y++) {
    const c = rc + Math.round(1.6 * Math.sin(y * 0.55 + seed));
    terrain[y]![c] = 'water';
    terrain[y]![c + 1] = 'water';
    if (y < 5) { terrain[y]![c - 1] = 'water'; if (y < 4) terrain[y]![c + 2] = 'water'; }
  }
  const isWater = (x: number, y: number): boolean => inb(x, y) && terrain[y]![x] === 'water';
  for (let y = 1; y < N - 1; y++)
    for (let x = 1; x < N - 1; x++) {
      if (terrain[y]![x] === 'water') continue;
      let near = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (isWater(x + dx, y + dy)) near = true;
      if (near && hash2(x, y, seed) < 0.5) terrain[y]![x] = 'sand';
    }

  // Streets: one along gx crossing the river on a bridge, one along gy on the near bank.
  const ry = Math.floor(N / 2) + 1;
  const cx = Math.round(N * 0.34);
  for (let x = 1; x < N - 1; x++) {
    road.add(key(x, ry));
    if (terrain[ry]![x] === 'water') bridge.add(key(x, ry));
  }
  for (let y = 1; y < N - 1; y++) if (terrain[y]![cx] !== 'water') road.add(key(cx, y));
  if (density > 0.5) {
    const ry2 = Math.floor(N * 0.22);
    for (let x = 1; x < cx + 1; x++) road.add(key(x, ry2));
    const cx2 = Math.min(N - 3, rc + 5);
    for (let y = ry; y < N - 1; y++) if (terrain[y]![cx2] !== 'water') road.add(key(cx2, y));
  }
  for (const k of road) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    if (terrain[y]![x] !== 'water') terrain[y]![x] = 'grass';
    occupied.add(k);
  }

  const buildings: Placed[] = [];
  const free = (gx: number, gy: number, f: number, allowStone = false): boolean => {
    for (let dy = 0; dy < f; dy++)
      for (let dx = 0; dx < f; dx++) {
        const x = gx + dx, y = gy + dy;
        if (!inb(x, y) || x >= N - 1 || y >= N - 1 || x < 1 || y < 1 || occupied.has(key(x, y))) return false;
        const t = terrain[y]![x]!;
        if (t !== 'grass' && !(allowStone && t === 'stone')) return false;
      }
    return true;
  };
  const place = (b: Placed): boolean => {
    const f = FOOT[b.id];
    if (!free(b.gx, b.gy, f, f === 2)) return false;
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) occupied.add(key(b.gx + dx, b.gy + dy));
    buildings.push(b);
    return true;
  };

  // Plaza and town hall at the first crossing.
  place({ id: 'town_hall', level: density > 0.5 ? 3 : 1, gx: cx + 1, gy: ry + 1 });
  for (let y = ry; y <= ry + 4; y++) for (let x = cx; x <= cx + 4; x++) if (inb(x, y) && x < N - 1 && y < N - 1 && !road.has(key(x, y)) && terrain[y]![x] === 'grass' && (x === cx + 3 || y === ry + 3 || y === ry + 4 || x === cx + 4)) { terrain[y]![x] = 'stone'; }

  const order: BuildingKey[] = ['cottage', 'house', 'workshop', 'library', 'apartment', 'park', 'studio', 'power_plant', 'cottage', 'community_center', 'house', 'research_lab', 'workshop', 'tech_hq', 'park', 'apartment', 'house', 'library', 'cottage', 'studio'];
  const spots: Array<[number, number]> = [];
  for (const k of road) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) spots.push([x + dx, y + dy]);
  }
  spots.sort((a, b) => hash2(a[0], a[1], seed + 3) - hash2(b[0], b[1], seed + 3));
  const target = Math.round(7 + density * 15);
  let n = 0;
  for (const [sx, sy] of spots) {
    if (n >= target) break;
    const id = order[n % order.length]!;
    const f = FOOT[id];
    for (const [ox, oy] of f === 2 ? [[0, 0], [-1, 0], [0, -1], [-1, -1]] : [[0, 0]]) {
      const level = 1 + Math.floor(hash2(sx, sy, seed + 7) * (density > 0.5 ? 3 : 2));
      if (place({ id, level, gx: sx + ox!, gy: sy + oy! })) { n++; break; }
    }
  }

  const items: DrawItem[] = [];
  const push = (k: string, gx: number, gy: number, fw: number, fh: number, layer: DrawItem['layer'], extra: Partial<DrawItem> = {}): void => {
    const p = anchorWorld(gx, gy, fw, fh);
    items.push({ key: k, x: p.x, y: p.y, depth: depthOf(layer, gx, gy, fw, fh), layer, ...extra });
  };
  const terrainAt = (x: number, y: number): TerrainKind | null => (inb(x, y) ? terrain[y]![x]! : null);

  let trees = 0;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const t = terrain[y]![x]!;
      const swOut = y === N - 1;
      const seOut = x === N - 1;
      const rim = t === 'grass' ? rimKey(swOut, seOut) : null;
      if (rim) push(rim, x, y, 1, 1, 'ground');
      else push(groundKey(t, x, y, { waterFrame: 0 }), x, y, 1, 1, 'ground', t === 'water' ? { anim: 0 } : {});
      const nb = (dx: number, dy: number): TerrainKind | null => terrainAt(x + dx, y + dy);
      if (t === 'water') for (const k of waterOverlayKeys((dx, dy) => { const n2 = nb(dx, dy); return n2 !== null && n2 !== 'water'; })) push(k, x, y, 1, 1, 'ground-overlay');
      else for (const k of landOverlayKeys(t, nb)) push(k, x, y, 1, 1, 'ground-overlay');
      if (road.has(key(x, y)) && !bridge.has(key(x, y)))
        push(roadKey(pathMask((dx, dy) => road.has(key(x + dx, y + dy)))), x, y, 1, 1, 'ground-overlay');
      if (bridge.has(key(x, y))) push(bridgeKey(pathMask((dx, dy) => road.has(key(x + dx, y + dy)))), x, y, 1, 1, 'object');
    }

  // Vegetation on free tiles. Trees keep off road-adjacent tiles so streets stay readable.
  const nearRoad = (x: number, y: number): boolean => EDGE_ORDER.some((e) => road.has(key(x + EDGE_OFFSETS[e][0], y + EDGE_OFFSETS[e][1])));
  for (let y = 1; y < N - 1; y++)
    for (let x = 1; x < N - 1; x++) {
      if (occupied.has(key(x, y))) continue;
      const t = terrain[y]![x]!;
      const h = hash2(x, y, seed + 11);
      if (t === 'water') {
        if (h < 0.1 && EDGE_ORDER.some((e) => terrainAt(x + EDGE_OFFSETS[e][0], y + EDGE_OFFSETS[e][1]) === 'sand')) push('reeds', x, y, 1, 1, 'object');
        else if (h > 0.9) push('lily_pads', x, y, 1, 1, 'object');
        continue;
      }
      if (t === 'sand') { if (h < 0.12) push(h < 0.06 ? 'rock_a' : 'rock_b', x, y, 1, 1, 'object'); continue; }
      if (t !== 'grass') continue;
      const rate = 0.42 - density * 0.06;
      if (h < rate && !nearRoad(x, y)) {
        const kinds = ['tree_oak_m', 'tree_oak_s', 'tree_pine_s', 'tree_oak_l', 'tree_birch', 'tree_pine_l', 'tree_oak_autumn', 'tree_blossom'];
        const k = kinds[Math.floor(hash2(x, y, seed + 13) * kinds.length)]!;
        push(k, x, y, 1, 1, 'object');
        push(k.includes('pine') || k.includes('_s') ? 'shadow_tree_s' : k.includes('_l') ? 'shadow_tree_l' : 'shadow_tree_m', x, y, 1, 1, 'shadow');
        trees++;
      } else if (h < rate + 0.1) push(h < rate + 0.04 ? 'bush_a' : h < rate + 0.07 ? 'bush_berry' : 'bush_blossom', x, y, 1, 1, 'object');
      else if (h < rate + 0.2) push(['flowers_mixed', 'flowers_wild', 'grass_tall'][Math.floor(hash2(x, y, 5) * 3)]!, x, y, 1, 1, 'object');
    }

  for (const b of buildings) {
    const f = FOOT[b.id];
    push(buildingShadowKey(b.id, b.level), b.gx, b.gy, f, f, 'shadow');
    push(buildingKey(b.id, b.level), b.gx, b.gy, f, f, 'object');
  }
  // Street lamps at crossings.
  for (const k of road) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    if (road.has(key(x + 1, y)) && road.has(key(x, y + 1)) && road.has(key(x - 1, y)) && !bridge.has(key(x, y)) && density > 0.5)
      push('lamp_post', x, y, 1, 1, 'object');
  }
  items.sort((a, b) => a.depth - b.depth);
  return { id, title, size: N, items, counts: { buildings: buildings.length, trees, roads: road.size, bridges: bridge.size } };
}

export function buildScenes(): SceneDef[] {
  return [
    buildWorld('starter', 'Starter charter, level 1 to 2 buildings', 12, 0.25, 2),
    buildWorld('dense', 'Dense city, all upgrade levels', 16, 1, 5),
  ];
}
