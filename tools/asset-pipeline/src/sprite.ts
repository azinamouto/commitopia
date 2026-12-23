import { bayer, clamp, vnoise } from './core.ts';
import { cell, cellRamp, inkOf, shift, type Cell, type RampName } from './palette.ts';

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_W = 32;
export const HALF_H = 16;

export class Sprite {
  readonly px: Uint16Array;
  /** Draw order of the face that wrote each pixel (0 = none). Used by the shading passes. */
  readonly order: Uint16Array;
  /** bit 0: casts a contact shade on what is below it (roofs, awnings). bit 1: lit top edge. */
  readonly flags: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.px = new Uint16Array(w * h);
    this.order = new Uint16Array(w * h);
    this.flags = new Uint8Array(w * h);
  }
  inb(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x: number, y: number): Cell {
    return this.inb(x, y) ? this.px[y * this.w + x]! : 0;
  }
  put(x: number, y: number, c: Cell): void {
    if (this.inb(x, y)) this.px[y * this.w + x] = c;
  }
  /** Draw only where nothing exists yet. */
  putBehind(x: number, y: number, c: Cell): void {
    if (this.inb(x, y) && this.px[y * this.w + x] === 0) this.px[y * this.w + x] = c;
  }
  line(x0: number, y0: number, x1: number, y1: number, c: Cell): void {
    let dx = Math.abs(x1 - x0);
    const sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0);
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.put(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  rect(x: number, y: number, w: number, h: number, c: Cell): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, c);
  }
  /** Copy opaque pixels of `src` at an offset. */
  blit(src: Sprite, ox: number, oy: number): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.px[y * src.w + x]!;
        if (c !== 0) this.put(ox + x, oy + y, c);
      }
  }
  count(): number {
    let n = 0;
    for (let i = 0; i < this.px.length; i++) if (this.px[i] !== 0) n++;
    return n;
  }

  /** One-pixel outline around the silhouette in the ink tone of the neighbouring material. */
  outline(): void {
    const add: Array<[number, number, Cell]> = [];
    const dirs: Array<[number, number]> = [[0, 1], [-1, 0], [1, 0], [0, -1]];
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        if (this.px[y * this.w + x] !== 0) continue;
        for (const [dx, dy] of dirs) {
          const c = this.get(x + dx, y + dy);
          if (c !== 0 && cellRamp(c) !== 'shadow' && !(this.flags[(y + dy) * this.w + x + dx]! & 4)) { add.push([x, y, inkOf(c)]); break; }
        }
      }
    for (const [x, y, c] of add) this.put(x, y, c);
  }

  /** Darken the first two pixels under any later-drawn caster face (eaves, awnings, slabs). */
  contactShade(): void {
    const src = this.px.slice();
    for (let y = 1; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        const c = src[i]!;
        if (c === 0) continue;
        const up = i - this.w;
        if ((this.flags[up]! & 1) && this.order[up]! > this.order[i]!) this.px[i] = shift(c, -1);
        else if (y > 1 && (this.flags[up - this.w]! & 1) && this.order[up - this.w]! > this.order[i]! && ((x + y) & 1) === 0)
          this.px[i] = shift(c, -1);
      }
  }

  /** Light the topmost pixel row of faces flagged as lit edges. */
  rimLight(): void {
    const src = this.px.slice();
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        if (!(this.flags[i]! & 2) || src[i] === 0) continue;
        const below = y + 1 < this.h ? i + this.w : -1;
        if (below < 0 || this.order[below] !== this.order[i]) this.px[i] = shift(src[i]!, 1);
      }
  }

  bounds(): { x0: number; y0: number; x1: number; y1: number } | null {
    let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++)
        if (this.px[y * this.w + x] !== 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    return x1 < 0 ? null : { x0, y0, x1, y1 };
  }
}

// ---------------------------------------------------------------- 3D-ish face rasteriser

export type V3 = readonly [number, number, number];

export interface FaceSample {
  /** Normalised position on the face, 0..1. */
  s: number;
  t: number;
  /** Position on the face in screen-scale pixels measured from the face origin. */
  sx: number;
  sy: number;
  /** Face size in the same pixels. */
  w: number;
  h: number;
  /** Absolute sprite pixel. */
  x: number;
  y: number;
}
export type FaceFn = (p: FaceSample) => Cell;

export interface Face {
  /** Origin and the two edge vectors, in (u tiles, v tiles, z pixels). */
  o: V3;
  a: V3;
  b: V3;
  fn: FaceFn;
  mask?: (s: number, t: number) => boolean;
  /** Mark the face as casting contact shade on pixels below it. */
  caster?: boolean;
  /** Mark the top row of the face as a lit edge. */
  rim?: boolean;
  /** Flat decal on the ground plane: excluded from outlines so it blends into the terrain. */
  ground?: boolean;
}

/**
 * Canvas for one footprint of fw x fh tiles. World axes: +u runs down-right, +v runs down-left,
 * +z is up in screen pixels. Projection is exact 2:1: x = (u - v) * 32, y = (u + v) * 16 - z.
 * The sprite anchor is the south vertex of the footprint diamond (u = fw, v = fh, z = 0), which is the
 * pixel that must sit on gridToIso(gx + fw, gy + fh).
 */
export class IsoCanvas {
  readonly spr: Sprite;
  readonly ox: number;
  readonly oy: number;
  readonly anchor: { x: number; y: number };
  private nextOrder = 1;
  constructor(readonly fw: number, readonly fh: number, readonly maxH: number) {
    this.spr = new Sprite((fw + fh) * HALF_W, maxH + (fw + fh) * HALF_H);
    this.ox = fh * HALF_W;
    this.oy = maxH;
    this.anchor = { x: this.ox + (fw - fh) * HALF_W, y: this.oy + (fw + fh) * HALF_H };
  }
  p(u: number, v: number, z: number): [number, number] {
    return [this.ox + (u - v) * HALF_W, this.oy + (u + v) * HALF_H - z];
  }
  private vec(d: V3): [number, number] {
    return [(d[0] - d[1]) * HALF_W, (d[0] + d[1]) * HALF_H - d[2]];
  }

  face(f: Face): void {
    const [x0, y0] = this.p(f.o[0], f.o[1], f.o[2]);
    const [ax, ay] = this.vec(f.a);
    const [bx, by] = this.vec(f.b);
    const det = ax * by - ay * bx;
    if (Math.abs(det) < 1e-6) return;
    const lenA = Math.hypot(HALF_W * (Math.abs(f.a[0]) + Math.abs(f.a[1])), f.a[2]);
    const lenB = Math.hypot(HALF_W * (Math.abs(f.b[0]) + Math.abs(f.b[1])), f.b[2]);
    const xs = [x0, x0 + ax, x0 + bx, x0 + ax + bx];
    const ys = [y0, y0 + ay, y0 + by, y0 + ay + by];
    const minX = Math.max(0, Math.floor(Math.min(...xs)));
    const maxX = Math.min(this.spr.w - 1, Math.ceil(Math.max(...xs)));
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxY = Math.min(this.spr.h - 1, Math.ceil(Math.max(...ys)));
    const order = this.nextOrder++;
    for (let py = minY; py <= maxY; py++)
      for (let px = minX; px <= maxX; px++) {
        // Tiny bias breaks exact-boundary ties the same way for every face, so neighbours never gap or overlap.
        const dx = px + 0.5 + 1e-6 - x0;
        const dy = py + 0.5 + 1.3e-6 - y0;
        const s = (dx * by - dy * bx) / det;
        const t = (ax * dy - ay * dx) / det;
        if (s < 0 || s >= 1 || t < 0 || t >= 1) continue;
        if (f.mask && !f.mask(s, t)) continue;
        const c = f.fn({ s, t, sx: s * lenA, sy: t * lenB, w: lenA, h: lenB, x: px, y: py });
        if (c === 0) continue;
        const i = py * this.spr.w + px;
        this.spr.px[i] = c;
        this.spr.order[i] = order;
        this.spr.flags[i] = (f.caster ? 1 : 0) | (f.rim ? 2 : 0) | (f.ground ? 4 : 0);
      }
  }

  finish(): Sprite {
    this.spr.contactShade();
    this.spr.rimLight();
    this.spr.outline();
    return this.spr;
  }
}

// ---------------------------------------------------------------- organic shading helpers

const L = (() => {
  const v = [-0.5, -0.55, 0.67];
  const m = Math.hypot(...v);
  return v.map((c) => c / m) as [number, number, number];
})();

export interface BlobOpts {
  seed?: number;
  /** Silhouette raggedness 0..0.4. */
  rag?: number;
  /** Leaf-clump texture strength 0..1. */
  tex?: number;
  /** Shift the average tone, e.g. +0.4 for a brighter canopy. */
  bias?: number;
  /** Optional clip: only draw where predicate holds. */
  clip?: (x: number, y: number) => boolean;
  /** Do not overwrite existing pixels. */
  behind?: boolean;
}

/** Dithered, sphere-lit ellipse. Light comes from the upper left; the lower right falls into shade. */
export function blob(spr: Sprite, cx: number, cy: number, rx: number, ry: number, ramp: RampName, o: BlobOpts = {}): void {
  const seed = o.seed ?? 1;
  const rag = o.rag ?? 0.16;
  const tex = o.tex ?? 0.6;
  for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++)
    for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const r2 = nx * nx + ny * ny;
      const ang = Math.atan2(ny, nx);
      const edge = 1 - rag * vnoise((ang + Math.PI) * 2.2, seed * 3.1, seed);
      if (r2 > edge * edge) continue;
      if (o.clip && !o.clip(x, y)) continue;
      const nz = Math.sqrt(Math.max(0, 1 - r2));
      const d = nx * L[0] + ny * L[1] + nz * L[2];
      let v = 3 + d * 2.1 + (o.bias ?? 0) + (bayer(x, y) - 0.5) * 0.9;
      if (tex > 0) {
        const n = vnoise(x / 2.1 + seed * 7, y / 2.1 + seed * 5, seed);
        v += (n - 0.5) * 2.2 * tex;
      }
      const c = cell(ramp, clamp(v, 1, 5));
      if (o.behind) spr.putBehind(x, y, c);
      else spr.put(x, y, c);
    }
}

/** Fill the 64x32 diamond (or a taller canvas with the tile at y = oy) one pixel at a time. */
export function eachTilePixel(
  spr: Sprite,
  fn: (u: number, v: number, x: number, y: number) => Cell,
  oy = 0,
  ox = 32,
  fw = 1,
  fh = 1,
): void {
  for (let y = oy; y < oy + (fw + fh) * HALF_H; y++)
    for (let x = ox - fh * HALF_W; x < ox + fw * HALF_W; x++) {
      const dx = x + 0.5 - ox;
      const dy = y + 0.5 - oy;
      const u = (dx / HALF_W + dy / HALF_H) / 2;
      const v = (dy / HALF_H - dx / HALF_W) / 2;
      if (u < 0 || u >= fw || v < 0 || v >= fh) continue;
      const c = fn(u, v, x, y);
      if (c !== 0) spr.put(x, y, c);
    }
}

