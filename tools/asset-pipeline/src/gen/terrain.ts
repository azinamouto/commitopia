import { bayer, clamp, hash2, vnoise } from '../core.ts';
import { cell, type Cell } from '../palette.ts';
import { Sprite, eachTilePixel } from '../sprite.ts';
import type { Asset } from '../assets.ts';
import { groundAnchor } from '../assets.ts';

/** Edge order matches the road/shore bitmask: NE = gy-1 (bit 1), SE = gx+1 (2), SW = gy+1 (4), NW = gx-1 (8). */
export const EDGES = ['NE', 'SE', 'SW', 'NW'] as const;
export type Edge = (typeof EDGES)[number];

const edgeBand = (u: number, v: number): number => Math.min(u, 1 - u, v, 1 - v);

function ground(
  name: string,
  group: string,
  fn: (u: number, v: number, x: number, y: number) => Cell,
  category: Asset['category'] = 'terrain',
  layer: Asset['layer'] = 'ground',
  meta?: Asset['meta'],
): Asset {
  const spr = new Sprite(64, 32);
  eachTilePixel(spr, fn);
  return { name, atlas: 'terrain', category, layer, spr, anchor: { ...groundAnchor }, footprint: { w: 1, h: 1 }, group, meta };
}

/** Periodic (period 1) profile so a shoreline continues without a kink across tile joins. */
const per = (a: number, ph: number): number =>
  0.5 + 0.5 * (0.65 * Math.sin(2 * Math.PI * a + ph) + 0.35 * Math.sin(4 * Math.PI * a + ph * 1.7));
const beachW = (a: number): number => 0.1 + 0.07 * per(a, 0.6);
const bankW = (a: number): number => 0.04 + 0.05 * per(a, 2.1);
const blendW = (a: number, ph: number): number => 0.11 + 0.07 * per(a, ph);

function distAlong(edge: Edge, u: number, v: number): { d: number; a: number } {
  switch (edge) {
    case 'NE': return { d: v, a: u };
    case 'SE': return { d: 1 - u, a: v };
    case 'SW': return { d: 1 - v, a: u };
    case 'NW': return { d: u, a: v };
  }
}

// ---------------------------------------------------------------------------- ground tiles

function stamp(spr: Sprite, x: number, y: number, pts: Array<[number, number, Cell]>): void {
  for (const [dx, dy, c] of pts) spr.put(x + dx, y + dy, c);
}

function grassTile(variant: number): Asset {
  const seed = 11 + variant * 17;
  const spr = new Sprite(64, 32);
  eachTilePixel(spr, (u, v, x, y) => {
    let tone = 3;
    if (edgeBand(u, v) > 0.1) {
      // Large soft mottling; kept off the border so any two variants join invisibly.
      const n = vnoise(u * 4.2 + seed, v * 4.2 + seed, seed);
      const w = clamp((edgeBand(u, v) - 0.1) * 12, 0, 1);
      if (n > 0.62 && bayer(x, y) < w) tone = 4;
      else if (n < 0.32 && bayer(x, y) < w) tone = 2;
    }
    return cell('grass', tone);
  });
  const count = 7 + (variant % 3) * 2;
  for (let i = 0; i < count; i++) {
    const u = 0.16 + 0.68 * hash2(i, 1, seed);
    const v = 0.16 + 0.68 * hash2(i, 2, seed);
    const x = Math.round(32 + (u - v) * 32);
    const y = Math.round((u + v) * 16);
    if (edgeBand(u, v) < 0.14) continue;
    if (i % 2 === 0)
      stamp(spr, x, y, [[0, 0, cell('grass', 2)], [0, -1, cell('grass', 4)], [-1, -1, cell('grass', 4)], [1, -2, cell('grass', 5)]]);
    else stamp(spr, x, y, [[0, 0, cell('grass', 2)], [1, 0, cell('grass', 2)], [0, -1, cell('grass', 5)], [1, -1, cell('grass', 4)]]);
  }
  if (variant === 2 || variant === 5) {
    const flowers = [cell('red', 4), cell('gold', 4), cell('plaster', 5)];
    for (let i = 0; i < 3; i++) {
      const u = 0.3 + 0.4 * hash2(i, 5, seed);
      const v = 0.3 + 0.4 * hash2(i, 6, seed);
      const x = Math.round(32 + (u - v) * 32);
      const y = Math.round((u + v) * 16);
      spr.put(x, y, flowers[(i + variant) % 3]!);
      spr.put(x, y + 1, cell('grass', 1));
    }
  }
  return { name: `terrain_grass_${variant}`, atlas: 'terrain', category: 'terrain', layer: 'ground', spr, anchor: { ...groundAnchor }, footprint: { w: 1, h: 1 }, group: 'terrain-ground' };
}

function lockedTile(variant: number): Asset {
  const seed = 71 + variant * 5;
  return ground(`terrain_grass_locked_${variant}`, 'terrain-ground', (u, v, x, y) => {
    let tone = 3;
    if (edgeBand(u, v) > 0.1) {
      const n = vnoise(u * 3.6 + seed, v * 3.6 + seed, seed);
      if (n > 0.66 && bayer(x, y) < 0.7) tone = 4;
      else if (n < 0.3) tone = 2;
    }
    return cell('grassLocked', tone);
  });
}

function sandTile(variant: number): Asset {
  const seed = 31 + variant * 13;
  return ground(`terrain_sand_${variant}`, 'terrain-ground', (u, v, x, y) => {
    if (edgeBand(u, v) < 0.1) return cell('sand', 3);
    const n = vnoise(u * 9 + seed, v * 9 * 0.5 + seed, seed);
    // Wind ripples: thin lines stretched along the u axis.
    const rip = Math.sin((v * 14 + n * 2.4 + seed) * 2.2);
    if (rip > 0.93) return cell('sand', 4);
    if (rip < -0.95) return cell('sand', 2);
    if (hash2(x, y, seed) > 0.985) return cell('sand', 5);
    if (hash2(x, y, seed + 9) < 0.012) return cell('stone', 3);
    return cell('sand', 3);
  });
}

/** Flagstone plaza. Joints sit on the tile border so any variant mixes seamlessly. */
function stoneTile(variant: number): Asset {
  const seed = 51 + variant * 7;
  return ground(`terrain_stone_${variant}`, 'terrain-ground', (u, v) => {
    const pu = u * 4 + 0.5 * (Math.floor(v * 4) & 1) * (variant === 1 ? 1 : 0);
    const pv = v * 4;
    const fu = pu - Math.floor(pu);
    const fv = pv - Math.floor(pv);
    const jointU = Math.min(fu, 1 - fu) * 4 < 0.1 * 4 * 0.6;
    const jointV = Math.min(fv, 1 - fv) * 4 < 0.1 * 4 * 0.6;
    if (jointU || jointV || edgeBand(u, v) < 0.05) return cell('stone', 2);
    const h = hash2(Math.floor(pu), Math.floor(pv), seed);
    let tone = 3;
    if (h > 0.72) tone = 4;
    else if (h < 0.22) tone = 2;
    if (fu < 0.25 && fv < 0.25 && tone < 5) tone += 1;
    return cell('stone', tone);
  });
}

function dirtTile(variant: number): Asset {
  const seed = 91 + variant * 3;
  return ground(`terrain_dirt_${variant}`, 'terrain-ground', (u, v, x, y) => {
    if (edgeBand(u, v) < 0.1) return cell('dirt', 3);
    const n = vnoise(u * 7 + seed, v * 7 + seed, seed);
    const h = hash2(x, y, seed);
    if (n > 0.7 && h < 0.5) return cell('dirt', 4);
    if (n < 0.28 && h < 0.5) return cell('dirt', 2);
    if (h > 0.985) return cell('stone', 3);
    return cell('dirt', 3);
  });
}

// ---------------------------------------------------------------------------- water

const RIPPLES = (seed: number): Array<{ x: number; y: number; k: number }> =>
  Array.from({ length: 4 }, (_, i) => {
    const u = 0.22 + 0.56 * hash2(i, 3, seed);
    const v = 0.22 + 0.56 * hash2(i, 4, seed);
    return { x: Math.round(32 + (u - v) * 32), y: Math.round((u + v) * 16), k: Math.floor(hash2(i, 7, seed) * 4) };
  });

function waterTile(variant: 'a' | 'b', frame: number): Asset {
  const seed = variant === 'a' ? 5 : 23;
  const spr = new Sprite(64, 32);
  eachTilePixel(spr, (u, v, x, y) => {
    if (edgeBand(u, v) > 0.12) {
      const n = vnoise(u * 3 + seed, v * 3 + seed, seed);
      const w = clamp((edgeBand(u, v) - 0.12) * 10, 0, 1);
      if (n < 0.34 && bayer(x, y) < w) return cell('water', 2);
      if (n > 0.7 && bayer(x, y) < w * 0.6) return cell('water', 4);
    }
    return cell('water', 3);
  });
  for (const r of RIPPLES(seed)) {
    const ph = (frame + r.k) & 3;
    const lit = cell('water', 4);
    const hi = cell('water', 5);
    if (ph === 0) spr.put(r.x, r.y, lit);
    else if (ph === 1) { spr.put(r.x, r.y, lit); spr.put(r.x + 1, r.y, lit); }
    else if (ph === 2) { spr.rect(r.x - 1, r.y, 4, 1, hi); spr.put(r.x - 2, r.y + 1, lit); spr.put(r.x + 3, r.y + 1, lit); }
    else { spr.put(r.x - 2, r.y, lit); spr.put(r.x + 3, r.y, lit); }
  }
  return { name: `terrain_water_${variant}_${frame}`, atlas: 'terrain', category: 'terrain', layer: 'ground', spr, anchor: { ...groundAnchor }, footprint: { w: 1, h: 1 }, group: 'terrain-ground', meta: { animFrame: frame, animFrames: 4, animFps: 3 } };
}

// ---------------------------------------------------------------------------- shore and bank overlays

/** Overlay on a WATER tile. `mask` marks which neighbours are land (bit order NE, SE, SW, NW). */
function shoreTile(mask: number): Asset {
  return ground(`shore_${mask}`, 'terrain-transition', (u, v, x, y) => {
    let best: Cell = 0;
    let rank = 0;
    EDGES.forEach((e, i) => {
      if (!(mask & (1 << i))) return;
      const { d, a } = distAlong(e, u, v);
      const bw = beachW(a);
      let c: Cell = 0;
      let r = 0;
      if (d < bw) {
        r = 3;
        c = d < bw * 0.5 ? cell('sand', 4) : cell('sand', 3);
        if (hash2(x, y, 3) < 0.05) c = cell('sand', 2);
      } else if (d < bw + 0.05) {
        r = 2;
        const keep = bayer(x, y) < 0.8 - ((d - bw) / 0.05) * 0.3;
        if (keep) c = (d - bw) < 0.025 ? cell('foam', 5) : cell('foam', 3);
      } else if (d < bw + 0.05 + 0.15) {
        r = 1;
        const prob = 1 - (d - bw - 0.05) / 0.15;
        if (bayer(x, y) < prob * 0.85) c = cell('water', 4);
      }
      if (c !== 0 && r > rank) { best = c; rank = r; }
    });
    return best;
  }, 'transition', 'ground-overlay', { mask });
}

const CORNERS = [
  { n: 'N', cu: 0, cv: 0 },
  { n: 'E', cu: 1, cv: 0 },
  { n: 'S', cu: 1, cv: 1 },
  { n: 'W', cu: 0, cv: 1 },
] as const;

/** Overlay on a WATER tile whose only land contact is the diagonal neighbour at a corner. */
function shoreCorner(c: (typeof CORNERS)[number]): Asset {
  return ground(`shore_corner_${c.n}`, 'terrain-transition', (u, v, x, y) => {
    const du = Math.abs(u - c.cu);
    const dv = Math.abs(v - c.cv);
    const d = Math.hypot(du, dv);
    const bw = 0.11;
    if (d < bw) return d < bw * 0.5 ? cell('sand', 4) : cell('sand', 3);
    if (d < bw + 0.05 && bayer(x, y) < 0.7) return cell('foam', d < bw + 0.025 ? 5 : 3);
    if (d < bw + 0.18 && bayer(x, y) < (1 - (d - bw - 0.05) / 0.13) * 0.8) return cell('water', 4);
    return 0;
  }, 'transition', 'ground-overlay', { corner: c.n });
}

/** Overlay on a LAND tile whose neighbour across `edge` is water: a sandy lip that meets the beach. */
function bankTile(edge: Edge): Asset {
  return ground(`bank_${edge}`, 'terrain-transition', (u, v, x, y) => {
    const { d, a } = distAlong(edge, u, v);
    const bw = bankW(a);
    if (d < bw) return d < bw * 0.45 ? cell('sand', 4) : cell('sand', 3);
    if (d < bw + 0.06 && bayer(x, y) < 1 - (d - bw) / 0.06) return cell('sand', 3);
    return 0;
  }, 'transition', 'ground-overlay', { edge });
}

/** Overlay on a GRASS tile whose neighbour across `edge` is sand or stone. */
function blendTile(kind: 'sand' | 'stone', edge: Edge): Asset {
  const ph = kind === 'sand' ? 4.1 : 0.3;
  return ground(`blend_${kind}_${edge}`, 'terrain-transition', (u, v, x, y) => {
    const { d, a } = distAlong(edge, u, v);
    const w = blendW(a, ph);
    if (d < w) {
      if (kind === 'sand') return cell('sand', 3);
      const h = hash2(x, y, 4);
      return cell('stone', d < 0.05 ? 2 : h > 0.8 ? 4 : 3);
    }
    if (d < w + 0.07 && bayer(x, y) < 1 - (d - w) / 0.07) return kind === 'sand' ? cell('sand', 3) : cell('stone', 3);
    // Grass tufts creeping over the transition.
    if (d < w + 0.12 && hash2(x, y, 8) > 0.93) return cell('grass', 4);
    return 0;
  }, 'transition', 'ground-overlay', { kind, edge });
}

// ---------------------------------------------------------------------------- island rim (map border cliffs)

const RIM_DEPTH = 12;
function wrapNoise(x: number, seed: number): number {
  const m = ((x % 32) + 32) % 32;
  const i = Math.floor(m / 8);
  const f = (m % 8) / 8;
  const s = f * f * (3 - 2 * f);
  const a = hash2(i, 0, seed);
  const b = hash2((i + 1) % 4, 0, seed);
  return a + (b - a) * s;
}

function rimTile(name: string, left: boolean, right: boolean): Asset {
  const spr = new Sprite(64, 32 + RIM_DEPTH);
  spr.blit(grassTile(0).spr, 0, 0);
  const face = (x0: number, x1: number, shade: number, side: 'l' | 'r'): void => {
    for (let x = x0; x < x1; x++) {
      const top = side === 'l' ? 16 + (x + 0.5) / 2 : 32 - (x + 0.5 - 32) / 2;
      const y0 = Math.ceil(top - 0.5);
      const bottom = 9 + Math.round(4 * wrapNoise(x, 7));
      for (let k = 0; k < bottom; k++) {
        const y = y0 + k;
        const lip = 2 + Math.round(2 * wrapNoise(x * 2, 3));
        let c: Cell;
        if (k < lip) c = cell('grass', k === 0 ? 3 : 2);
        else {
          const strata = (k + Math.round(2 * wrapNoise(x, 5))) % 4;
          const h = hash2(x, y, 6);
          let tone = shade;
          if (strata === 0) tone -= 1;
          if (h > 0.93) tone += 1;
          else if (h < 0.06) tone -= 1;
          c = cell('dirt', clamp(tone, 1, 5));
        }
        spr.put(x, y, c);
      }
      spr.put(x, y0 + bottom, cell('dirt', 0));
    }
  };
  if (left) face(0, 32, 3, 'l');
  if (right) face(32, 64, 2, 'r');
  return { name, atlas: 'terrain', category: 'terrain', layer: 'ground', spr, anchor: { x: 32, y: 32 }, footprint: { w: 1, h: 1 }, group: 'terrain-ground', meta: { rimDepth: RIM_DEPTH } };
}

// ---------------------------------------------------------------------------- roads

type RoadMask = number;
const RW = 0.27;

function inRoad(u: number, v: number, m: RoadMask): boolean {
  const cu = u - 0.5;
  const cv = v - 0.5;
  const arm = (bit: number): boolean => (m & bit) !== 0;
  if (v <= 0.5 && Math.abs(cu) <= RW && arm(1)) return true;
  if (u >= 0.5 && Math.abs(cv) <= RW && arm(2)) return true;
  if (v >= 0.5 && Math.abs(cu) <= RW && arm(4)) return true;
  if (u <= 0.5 && Math.abs(cv) <= RW && arm(8)) return true;
  if (Math.abs(cu) > RW || Math.abs(cv) > RW) return false;
  const r = 0.12;
  const cut = (sx: number, sy: number, a: number, b: number): boolean => {
    if (arm(a) || arm(b)) return false;
    if (cu * sx > RW - r && cv * sy > RW - r) return Math.hypot(cu * sx - (RW - r), cv * sy - (RW - r)) > r;
    return false;
  };
  // Corner pairs: east (+u, -v), south (+u, +v), west (-u, +v), north (-u, -v).
  return !(cut(1, -1, 2, 1) || cut(1, 1, 2, 4) || cut(-1, 1, 8, 4) || cut(-1, -1, 8, 1));
}

function roadTile(mask: RoadMask): Asset {
  const spr = new Sprite(64, 32);
  const uvOf = (x: number, y: number): [number, number] => {
    const dx = x + 0.5 - 32;
    const dy = y + 0.5;
    return [(dx / 32 + dy / 16) / 2, (dy / 16 - dx / 32) / 2];
  };
  eachTilePixel(spr, (u, v, x, y) => {
    if (!inRoad(u, v, mask)) {
      // Worn verge: a few earthy pixels hugging the road edge so it sits in the grass.
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const [nu, nv] = uvOf(x + dx!, y + dy!);
        return inRoad(nu, nv, mask);
      });
      return near && hash2(x, y, 12) < 0.55 ? cell('dirt', hash2(x, y, 13) < 0.5 ? 3 : 2) : 0;
    }
    const lit = (dx: number, dy: number): boolean => {
      const [nu, nv] = uvOf(x + dx, y + dy);
      return inRoad(nu, nv, mask);
    };
    if (!lit(-1, 0) || !lit(0, -1)) return cell('cobble', 5);
    if (!lit(1, 0) || !lit(0, 1)) return cell('cobble', 2);
    const pu = u * 8 + 0.5 * (Math.floor(v * 8) & 1);
    const pv = v * 8;
    const fu = pu - Math.floor(pu);
    const fv = pv - Math.floor(pv);
    if (fu < 0.14 || fv < 0.14) return cell('cobble', 1);
    const h = hash2(Math.floor(pu), Math.floor(pv), 77);
    let tone = 3;
    if (h > 0.7) tone = 4;
    else if (h < 0.25) tone = 2;
    if (fu < 0.3 && fv < 0.3 && tone < 5) tone += 1;
    return cell('cobble', tone);
  });
  return { name: `road_${mask}`, atlas: 'terrain', category: 'infrastructure', layer: 'ground-overlay', spr, anchor: { ...groundAnchor }, footprint: { w: 1, h: 1 }, group: 'infrastructure', meta: { mask } };
}

export function generateTerrain(): Asset[] {
  const out: Asset[] = [];
  for (let i = 0; i < 6; i++) out.push(grassTile(i));
  for (let i = 0; i < 2; i++) out.push(lockedTile(i));
  for (let i = 0; i < 3; i++) out.push(sandTile(i));
  for (let i = 0; i < 3; i++) out.push(stoneTile(i));
  for (let i = 0; i < 2; i++) out.push(dirtTile(i));
  for (const v of ['a', 'b'] as const) for (let f = 0; f < 4; f++) out.push(waterTile(v, f));
  for (let m = 1; m < 16; m++) out.push(shoreTile(m));
  for (const c of CORNERS) out.push(shoreCorner(c));
  for (const e of EDGES) out.push(bankTile(e));
  for (const e of EDGES) out.push(blendTile('sand', e));
  for (const e of EDGES) out.push(blendTile('stone', e));
  out.push(rimTile('rim_both', true, true), rimTile('rim_sw', true, false), rimTile('rim_se', false, true));
  for (let m = 0; m < 16; m++) out.push(roadTile(m));
  return out;
}
