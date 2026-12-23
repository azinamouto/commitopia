import type { SpriteKey } from './generated/spriteMeta.ts';
import type { BuildingKey, EdgeName, TerrainKind } from './types.ts';

/**
 * Pure frame-selection helpers for the `assets/next` atlases. No Phaser, React or game-rules imports,
 * so they can be unit tested and later moved next to the production renderer.
 * Neighbour offsets use grid coordinates: NE = (0,-1), SE = (+1,0), SW = (0,+1), NW = (-1,0).
 */

export const TILE_W = 64;
export const TILE_H = 32;

export const EDGE_OFFSETS: Readonly<Record<EdgeName, readonly [number, number]>> = {
  NE: [0, -1],
  SE: [1, 0],
  SW: [0, 1],
  NW: [-1, 0],
};
export const EDGE_ORDER: readonly EdgeName[] = ['NE', 'SE', 'SW', 'NW'];
export const EDGE_BIT: Readonly<Record<EdgeName, number>> = { NE: 1, SE: 2, SW: 4, NW: 8 };

/** World position of a sprite anchor: the south vertex of the footprint diamond, i.e. gridToIso(gx + fw, gy + fh). */
export function anchorWorld(gx: number, gy: number, fw: number, fh: number, originX = 0, originY = 0): { x: number; y: number } {
  const ax = gx + fw;
  const ay = gy + fh;
  return { x: originX + (ax - ay) * (TILE_W / 2), y: originY + (ax + ay) * (TILE_H / 2) };
}

/** Same bitmask as the existing `road_<mask>` frames: NE 1, SE 2, SW 4, NW 8. */
export function pathMask(isPath: (dx: number, dy: number) => boolean): number {
  let m = 0;
  for (const e of EDGE_ORDER) if (isPath(EDGE_OFFSETS[e][0], EDGE_OFFSETS[e][1])) m |= EDGE_BIT[e];
  return m;
}

export const roadKey = (mask: number): SpriteKey => `road_${mask & 15}` as SpriteKey;

/** A bridge runs along the axis its path neighbours define. Dead ends and bends fall back to the dominant axis. */
export function bridgeKey(mask: number): SpriteKey {
  const gx = (mask & (EDGE_BIT.SE | EDGE_BIT.NW)) !== 0;
  const gy = (mask & (EDGE_BIT.NE | EDGE_BIT.SW)) !== 0;
  return gy && !gx ? 'bridge_gy' : 'bridge_gx';
}

/** Stable per-tile variant so a tile never flickers between frames. */
export function tileHash(gx: number, gy: number, salt = 0): number {
  let h = (Math.imul(gx | 0, 374761393) + Math.imul(gy | 0, 668265263) + Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const WATER_FRAMES = 4;

export function groundKey(terrain: TerrainKind, gx: number, gy: number, o: { locked?: boolean; waterFrame?: number } = {}): SpriteKey {
  const pick = (n: number): number => Math.floor(tileHash(gx, gy, 1) * n);
  switch (terrain) {
    case 'grass':
      return (o.locked ? `terrain_grass_locked_${pick(2)}` : `terrain_grass_${pick(6)}`) as SpriteKey;
    case 'sand':
      return `terrain_sand_${pick(3)}` as SpriteKey;
    case 'stone':
      return `terrain_stone_${pick(3)}` as SpriteKey;
    case 'water': {
      const v = tileHash(gx, gy, 2) < 0.5 ? 'a' : 'b';
      return `terrain_water_${v}_${(o.waterFrame ?? 0) % WATER_FRAMES}` as SpriteKey;
    }
  }
}

/** Overlays to draw on top of a WATER tile: beach and foam toward land, plus outer-corner nubs. */
export function waterOverlayKeys(isLand: (dx: number, dy: number) => boolean): SpriteKey[] {
  const out: SpriteKey[] = [];
  const mask = pathMask(isLand);
  if (mask) out.push(`shore_${mask}` as SpriteKey);
  const corners: Array<[string, number, number, EdgeName, EdgeName]> = [
    ['N', -1, -1, 'NE', 'NW'],
    ['E', 1, -1, 'NE', 'SE'],
    ['S', 1, 1, 'SE', 'SW'],
    ['W', -1, 1, 'SW', 'NW'],
  ];
  for (const [name, dx, dy, a, b] of corners) {
    if (isLand(dx, dy) && !(mask & EDGE_BIT[a]) && !(mask & EDGE_BIT[b])) out.push(`shore_corner_${name}` as SpriteKey);
  }
  return out;
}

/** Overlays for a LAND tile: sandy lip toward water, and sand/stone fringes spilling onto grass. */
export function landOverlayKeys(terrain: TerrainKind, neighbour: (dx: number, dy: number) => TerrainKind | null): SpriteKey[] {
  const out: SpriteKey[] = [];
  for (const e of EDGE_ORDER) {
    const n = neighbour(EDGE_OFFSETS[e][0], EDGE_OFFSETS[e][1]);
    if (n === 'water' && terrain !== 'water') out.push(`bank_${e}` as SpriteKey);
    else if (terrain === 'grass' && (n === 'sand' || n === 'stone')) out.push(`blend_${n}_${e}` as SpriteKey);
  }
  return out;
}

/** Grass tile on the map border facing the camera. Returns null when both south edges have neighbours. */
export function rimKey(swOutside: boolean, seOutside: boolean): SpriteKey | null {
  if (swOutside && seOutside) return 'rim_both';
  if (swOutside) return 'rim_sw';
  if (seOutside) return 'rim_se';
  return null;
}

export const buildingKey = (id: BuildingKey, level: number): SpriteKey => `bld_${id}_lv${Math.min(3, Math.max(1, level))}` as SpriteKey;
export const buildingShadowKey = (id: BuildingKey, level: number): SpriteKey => `shadow_${id}_lv${Math.min(3, Math.max(1, level))}` as SpriteKey;

/**
 * Painter's-algorithm depth, compatible with the existing getIsoDepth(): larger draws in front.
 * Ground first, overlays above ground, shadows above overlays, objects last.
 */
export function depthOf(layer: 'ground' | 'ground-overlay' | 'shadow' | 'object', gx: number, gy: number, fw = 1, fh = 1): number {
  const d = gx + fw - 1 + (gy + fh - 1);
  switch (layer) {
    case 'ground': return d;
    case 'ground-overlay': return d + 0.1;
    case 'shadow': return 1000 + d;
    case 'object': return 2000 + d * 10 + 5;
  }
}
