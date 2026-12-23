import { encodePng } from './core.ts';
import { cellRgba } from './palette.ts';
import type { Asset, AtlasId } from './assets.ts';

export interface PackedFrame {
  asset: Asset;
  /** Rectangle inside the atlas image. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Trim offset inside the untrimmed source sprite. */
  tx: number;
  ty: number;
}

export interface PackedAtlas {
  id: AtlasId;
  width: number;
  height: number;
  rgba: Uint8Array;
  png: Buffer;
  frames: PackedFrame[];
}

/** Transparent border kept around every frame: 1px extruded edge + 1px gap, so bilinear zooms never bleed. */
const PAD = 2;
const MAX_SIZE = 2048;
const nextPow2 = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

interface Trimmed {
  asset: Asset;
  tx: number;
  ty: number;
  w: number;
  h: number;
}

function trim(asset: Asset): Trimmed {
  const b = asset.spr.bounds();
  if (!b) throw new Error(`Asset ${asset.name} is empty`);
  return { asset, tx: b.x0, ty: b.y0, w: b.x1 - b.x0 + 1, h: b.y1 - b.y0 + 1 };
}

function shelfPack(items: Trimmed[], width: number): { placed: PackedFrame[]; height: number } | null {
  const sorted = [...items].sort((a, b) => b.h - a.h || a.asset.name.localeCompare(b.asset.name));
  const placed: PackedFrame[] = [];
  let x = 0;
  let y = 0;
  let rowH = 0;
  for (const it of sorted) {
    const cw = it.w + PAD * 2;
    const ch = it.h + PAD * 2;
    if (cw > width) return null;
    if (x + cw > width) { x = 0; y += rowH; rowH = 0; }
    placed.push({ asset: it.asset, x: x + PAD, y: y + PAD, w: it.w, h: it.h, tx: it.tx, ty: it.ty });
    x += cw;
    rowH = Math.max(rowH, ch);
  }
  return { placed, height: y + rowH };
}

export function packAtlas(id: AtlasId, assets: Asset[]): PackedAtlas {
  const items = assets.map(trim);
  let best: { width: number; height: number; placed: PackedFrame[] } | null = null;
  for (const width of [128, 256, 512, 1024, 2048]) {
    const r = shelfPack(items, width);
    if (!r) continue;
    const height = nextPow2(r.height);
    if (height > MAX_SIZE) continue;
    const cost = (w: number, h: number): number => Math.max(w, h) * 1e7 + w * h;
    if (!best || cost(width, height) < cost(best.width, best.height)) best = { width, height, placed: r.placed };
  }
  if (!best) throw new Error(`Atlas ${id} does not fit in ${MAX_SIZE}x${MAX_SIZE}`);
  const { width, height } = best;
  const rgba = new Uint8Array(width * height * 4);
  const write = (x: number, y: number, c: number): void => {
    const o = (y * width + x) * 4;
    const [r, g, b, a] = cellRgba(c);
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
  };
  for (const f of best.placed) {
    const { spr } = f.asset;
    for (let y = -1; y <= f.h; y++)
      for (let x = -1; x <= f.w; x++) {
        const sx = Math.min(f.w - 1, Math.max(0, x)) + f.tx;
        const sy = Math.min(f.h - 1, Math.max(0, y)) + f.ty;
        write(f.x + x, f.y + y, spr.px[sy * spr.w + sx]!);
      }
  }
  best.placed.sort((a, b) => a.asset.name.localeCompare(b.asset.name));
  return { id, width, height, rgba, png: encodePng(width, height, rgba), frames: best.placed };
}

/** Phaser "JSON Hash" atlas. `pivot` is the footprint anchor relative to the untrimmed sprite. */
export function phaserJson(atlas: PackedAtlas, image: string): unknown {
  const frames: Record<string, unknown> = {};
  for (const f of atlas.frames) {
    const { spr, anchor } = f.asset;
    frames[f.asset.name] = {
      frame: { x: f.x, y: f.y, w: f.w, h: f.h },
      rotated: false,
      trimmed: f.w !== spr.w || f.h !== spr.h,
      spriteSourceSize: { x: f.tx, y: f.ty, w: f.w, h: f.h },
      sourceSize: { w: spr.w, h: spr.h },
      pivot: { x: anchor.x / spr.w, y: anchor.y / spr.h },
    };
  }
  return { frames, meta: { app: 'devtown-asset-pipeline', version: '1', image, format: 'RGBA8888', size: { w: atlas.width, h: atlas.height }, scale: '1' } };
}
