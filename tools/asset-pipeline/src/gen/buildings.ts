import { bayer, hash2 } from '../core.ts';
import { cell, type RampName } from '../palette.ts';
import { IsoCanvas, Sprite, blob, type FaceFn, type V3 } from '../sprite.ts';
import { column, plankFn, roofFn, solarFn, solid, wallFn, type Opening, type OpeningKind, type RoofStyle, type WallPattern, type WallSpec } from '../materials.ts';
import type { Asset } from '../assets.ts';
import { drawBench, drawBush, drawFlowers, drawLamp, drawOak } from './vegetation.ts';

type Box = { u0: number; v0: number; u1: number; v1: number; z0: number; z1: number };
interface Walls { ramp: RampName; pattern: WallPattern; trim?: RampName; plinth?: RampName; floorH?: number; bands?: WallSpec['bands']; seed?: number }

const row = (len: number, n: number, t: number, w: number, h: number, kind: OpeningKind = 'win', margin = 3, extra: Partial<Opening> = {}): Opening[] =>
  Array.from({ length: n }, (_, i) => ({ s: margin + ((len - 2 * margin) * (i + 0.5)) / n, t, w, h, kind, ...extra }));

class Bld extends IsoCanvas {
  /** Axis-aligned block with a sunlit left face (+v), a shaded right face (+u) and a top. */
  box(b: Box, w: Walls, lop: Opening[], rop: Opening[], top: FaceFn | null = solid('concrete', 4), o: { caster?: boolean } = {}): void {
    const H = b.z1 - b.z0;
    const L: WallSpec = { ...w, tone: 4, openings: lop };
    const R: WallSpec = { ...w, tone: 2, openings: rop };
    this.face({ o: [b.u0, b.v1, b.z0], a: [b.u1 - b.u0, 0, 0], b: [0, 0, H], fn: wallFn(L), caster: o.caster });
    this.face({ o: [b.u1, b.v1, b.z0], a: [0, -(b.v1 - b.v0), 0], b: [0, 0, H], fn: wallFn(R), caster: o.caster });
    if (top) this.face({ o: [b.u0, b.v0, b.z1], a: [b.u1 - b.u0, 0, 0], b: [0, b.v1 - b.v0, 0], fn: top, rim: true, caster: o.caster });
  }
  lenL(b: Box): number { return (b.u1 - b.u0) * 32; }
  lenR(b: Box): number { return (b.v1 - b.v0) * 32; }

  /** Gable roof. Ridge runs along `axis`; the visible triangular end is filled with `end`. */
  gable(axis: 'u' | 'v', b: Box, ze: number, rise: number, ov: number, ramp: RampName, style: RoofStyle, end?: WallSpec | null): void {
    const { u0, v0, u1, v1 } = b;
    const tri = (s: number, t: number): boolean => t <= 1 - Math.abs(2 * s - 1);
    if (axis === 'u') {
      const vm = (v0 + v1) / 2;
      const U0 = u0 - ov, U1 = u1 + ov, V0 = v0 - ov, V1 = v1 + ov;
      this.face({ o: [U0, V0, ze], a: [U1 - U0, 0, 0], b: [0, vm - V0, rise], fn: roofFn(ramp, 3, style), caster: true });
      if (end) this.face({ o: [u1, v1, ze], a: [0, -(v1 - v0), 0], b: [0, 0, rise], fn: wallFn(end), mask: tri });
      this.face({ o: [U0, V1, ze], a: [U1 - U0, 0, 0], b: [0, vm - V1, rise], fn: roofFn(ramp, 4, style), caster: true, rim: true });
    } else {
      const um = (u0 + u1) / 2;
      const U0 = u0 - ov, U1 = u1 + ov, V0 = v0 - ov, V1 = v1 + ov;
      this.face({ o: [U0, V1, ze], a: [0, -(V1 - V0), 0], b: [um - U0, 0, rise], fn: roofFn(ramp, 5, style), caster: true });
      if (end) this.face({ o: [u0, v1, ze], a: [u1 - u0, 0, 0], b: [0, 0, rise], fn: wallFn(end), mask: tri });
      this.face({ o: [U1, V1, ze], a: [0, -(V1 - V0), 0], b: [um - U1, 0, rise], fn: roofFn(ramp, 2, style), caster: true, rim: true });
    }
  }

  /** Hip roof over a box; a square plan collapses to a pyramid. */
  hip(b: Box, ze: number, rise: number, ov: number, ramp: RampName, style: RoofStyle): void {
    const U0 = b.u0 - ov, U1 = b.u1 + ov, V0 = b.v0 - ov, V1 = b.v1 + ov;
    const vm = (V0 + V1) / 2;
    const inset = (V1 - V0) / 2;
    const k = Math.min(0.5, inset / (U1 - U0));
    const ru0 = Math.min(U0 + inset, (U0 + U1) / 2);
    const ru1 = Math.max(U1 - inset, (U0 + U1) / 2);
    const trap = (s: number, t: number): boolean => s >= t * k && s <= 1 - t * k;
    this.face({ o: [U0, V0, ze], a: [U1 - U0, 0, 0], b: [0, vm - V0, rise], fn: roofFn(ramp, 3, style), mask: trap, caster: true });
    this.face({ o: [U0, V1, ze], a: [0, -(V1 - V0), 0], b: [ru0 - U0, 0, rise], fn: roofFn(ramp, 5, style), mask: (s, t) => t <= 1 - Math.abs(2 * s - 1), caster: true });
    this.face({ o: [U1, V1, ze], a: [0, -(V1 - V0), 0], b: [ru1 - U1, 0, rise], fn: roofFn(ramp, 2, style), mask: (s, t) => t <= 1 - Math.abs(2 * s - 1), caster: true });
    this.face({ o: [U0, V1, ze], a: [U1 - U0, 0, 0], b: [0, vm - V1, rise], fn: roofFn(ramp, 4, style), mask: trap, caster: true, rim: true });
  }

  /** Flat roof with a low parapet so the silhouette keeps a crisp rim. */
  parapetRoof(b: Box, ramp: RampName = 'concrete', lip = 3, deck: FaceFn = roofFn('concrete', 3, 'flat')): void {
    const t = 0.07;
    const w: Walls = { ramp, pattern: 'plain', seed: 9 };
    this.face({ o: [b.u0, b.v0, b.z1], a: [b.u1 - b.u0, 0, 0], b: [0, b.v1 - b.v0, 0], fn: deck });
    this.box({ ...b, u1: b.u0 + t, z0: b.z1, z1: b.z1 + lip }, w, [], [], solid(ramp, 5));
    this.box({ ...b, v1: b.v0 + t, z0: b.z1, z1: b.z1 + lip }, w, [], [], solid(ramp, 5));
    this.box({ ...b, u0: b.u1 - t, z0: b.z1, z1: b.z1 + lip }, w, [], [], solid(ramp, 5));
    this.box({ ...b, v0: b.v1 - t, z0: b.z1, z1: b.z1 + lip }, w, [], [], solid(ramp, 5));
  }

  /** Thin pole or mast between two heights. */
  mast(u: number, v: number, z0: number, z1: number, ramp: RampName = 'metal', r = 0.025): void {
    this.box({ u0: u - r, v0: v - r, u1: u + r, v1: v + r, z0, z1 }, { ramp, pattern: 'plain' }, [], [], solid(ramp, 5));
  }

  chimney(u: number, v: number, z0: number, z1: number, ramp: RampName = 'brick'): void {
    this.box({ u0: u - 0.05, v0: v - 0.05, u1: u + 0.05, v1: v + 0.05, z0, z1 }, { ramp, pattern: 'brick', seed: 4 }, [], [], solid('stone', 2));
  }

  /** Flat awning or balcony slab that casts a contact shade on the wall below. */
  slab(b: Box, ramp: RampName, tone = 4): void {
    this.box(b, { ramp, pattern: 'plain' }, [], [], solid(ramp, tone), { caster: true });
  }

  /** Ground-level decal: a diamond patch lying on the floor of the footprint. */
  patch(u0: number, v0: number, u1: number, v1: number, fn: FaceFn): void {
    this.face({ o: [u0, v0, 0], a: [u1 - u0, 0, 0], b: [0, v1 - v0, 0], fn, ground: true });
  }
  groundDot(u: number, v: number, ramp: RampName, tone = 4): void {
    const [x, y] = this.p(u, v, 0);
    this.spr.put(Math.round(x), Math.round(y), cell(ramp, tone));
    this.spr.put(Math.round(x), Math.round(y) + 1, cell('grass', 2));
  }
  /** Draw a 1x1-style prop (tree, bush) at footprint coordinates, after the structures behind it. */
  at(u: number, v: number, fn: (spr: Sprite, cx: number, by: number) => void): void {
    const [x, y] = this.p(u, v, 0);
    fn(this.spr, Math.round(x), Math.round(y));
  }
}

const stonePath = (): FaceFn => ({ sx, sy }) => {
  const x = Math.floor(sx);
  const y = Math.floor(sy);
  if (x % 6 === 0 || y % 4 === 0) return cell('stone', 2);
  return cell('stone', 3 + (hash2(Math.floor(x / 6), Math.floor(y / 4), 2) > 0.7 ? 1 : 0));
};
const lawn = (seed = 1): FaceFn => ({ x, y }) => {
  const h = hash2(x, y, seed);
  return cell('grass', h > 0.9 ? 4 : h < 0.16 ? 2 : 3);
};


interface Built { id: string; level: number; cv: Bld; fw: number; fh: number }

// =============================================================================== residential

function cottage(level: number): Built {
  const cv = new Bld(1, 1, 56);
  const b: Box = { u0: 0.18, v0: 0.2, u1: 0.82, v1: 0.8, z0: 0, z1: [12, 15, 23][level - 1]! };
  const lw = cv.lenL(b), rw = cv.lenR(b);
  const walls: Walls = { ramp: 'plaster', pattern: 'timber', trim: 'wood', plinth: 'stone', floorH: level === 3 ? 12 : 99 };
  if (level >= 2) cv.patch(0.08, 0.06, 0.92, 0.94, lawn(3));
  cv.patch(0.34, 0.8, 0.5, 1.02, stonePath());
  const lop = [
    ...row(lw, 1, 0, 6, 9, 'door', 3, { frame: 'wood' }).map((o) => ({ ...o, s: 6 })),
    { s: lw - 6, t: 5, w: 5, h: 5, kind: 'win' as const, lit: level === 3 },
    ...(level === 3 ? row(lw, 2, 14, 5, 5, 'win', 3, { lit: true }) : []),
  ];
  const rop = [...row(rw, 1, 4, 6, 6, 'win'), ...(level === 3 ? row(rw, 1, 14, 6, 5, 'win', 3, { lit: true }) : [])];
  cv.box(b, walls, lop, rop, null);
  const roof: RampName = level === 3 ? 'roofSlate' : 'roofTerra';
  const rise = [9, 11, 13][level - 1]!;
  cv.gable('u', b, b.z1, rise, 0.07, roof, level === 3 ? 'shingle' : 'tile',
    { ...walls, tone: 2, ramp: 'plaster', pattern: 'plain', openings: [{ s: rw / 2, t: 2, w: 5, h: 5, kind: 'round', frame: 'wood' }] });
  cv.chimney(0.66, 0.36, b.z1 + 3, b.z1 + rise + 5, level === 1 ? 'brick' : 'stone');
  if (level >= 2) {
    const dz = b.z1 + rise * 0.32;
    const d: Box = { u0: 0.4, v0: 0.6, u1: 0.58, v1: 0.74, z0: dz - 2, z1: dz + 7 };
    cv.box(d, { ramp: 'plaster', pattern: 'plain' }, row(cv.lenL(d), 1, 2, 5, 5, 'win', 2, { lit: level === 3 }), [], null);
    cv.gable('v', d, d.z1, 5, 0.04, roof, 'shingle', { ramp: 'plaster', pattern: 'plain', tone: 4, openings: [] });
    cv.groundDot(0.2, 0.86, 'red'); cv.groundDot(0.26, 0.9, 'gold'); cv.groundDot(0.7, 0.9, 'purple'); cv.groundDot(0.78, 0.86, 'red');
  }
  if (level === 3) {
    const p: Box = { u0: 0.3, v0: 0.8, u1: 0.62, v1: 0.97, z0: 10, z1: 11.5 };
    cv.mast(0.32, 0.95, 0, 10, 'wood'); cv.mast(0.6, 0.95, 0, 10, 'wood');
    cv.slab(p, 'roofSlate', 4);
    cv.at(0.84, 0.88, (s, x, y) => drawBush(s, x, y, 4, 'foliage'));
  }
  return { id: 'cottage', level, cv, fw: 1, fh: 1 };
}

function house(level: number): Built {
  const cv = new Bld(1, 1, 70);
  const main: Box = { u0: 0.14, v0: 0.18, u1: level === 3 ? 0.6 : 0.84, v1: 0.82, z0: 0, z1: [14, 25, 25][level - 1]! };
  const walls: Walls = level === 1 ? { ramp: 'brick', pattern: 'brick', plinth: 'stone' } : { ramp: 'plaster', pattern: 'plain', trim: 'wood', plinth: 'brick' };
  const lw = cv.lenL(main), rw = cv.lenR(main);
  cv.patch(0.04, 0.04, 0.96, 0.96, lawn(5));
  cv.patch(level === 3 ? 0.2 : 0.4, 0.82, level === 3 ? 0.34 : 0.54, 1.0, stonePath());
  if (level === 3) {
    // Garage wing with a green roof deck and solar modules.
    const g: Box = { u0: 0.6, v0: 0.3, u1: 0.9, v1: 0.84, z0: 0, z1: 12 };
    cv.box(g, { ramp: 'concrete', pattern: 'panel', plinth: 'stone' }, row(cv.lenL(g), 1, 0, 11, 9, 'garage', 2, { frame: 'metal' }), row(cv.lenR(g), 1, 4, 5, 5, 'win'), null);
    cv.face({ o: [g.u0, g.v0, g.z1], a: [g.u1 - g.u0, 0, 0], b: [0, g.v1 - g.v0, 0], fn: roofFn('roofGreen', 4, 'green') });
    cv.face({ o: [0.64, 0.82, 12], a: [0.22, 0, 0], b: [0, -0.4, 6], fn: solarFn(4), rim: true });
  }
  const lop = [
    ...(level === 1 ? [{ s: 7, t: 0, w: 6, h: 9, kind: 'door' as const }] : [{ s: lw - 8, t: 0, w: 6, h: 10, kind: 'door' as const, frame: 'roofSlate' as RampName }]),
    ...(level === 1 ? row(lw - 12, 2, 5, 5, 6, 'win', 3).map((o) => ({ ...o, s: o.s + 12 })) : row(lw - 12, 2, 3, 5, 6, 'win', 3, { frame: 'wood' })),
    ...(level >= 2 ? row(lw, 3, 15, 5, 6, 'win', 3, { frame: 'wood', lit: level === 3 }) : []),
  ];
  const rop = [...row(rw, 2, 5, 5, 6, 'win', 3), ...(level >= 2 ? row(rw, 2, 16, 5, 6, 'win', 3, { lit: true }) : [])];
  cv.box(main, walls, lop, rop, null);
  const roofRamp: RampName = level === 1 ? 'roofSlate' : level === 2 ? 'roofGreen' : 'roofTerra';
  if (level === 1) cv.hip(main, main.z1, 11, 0.07, roofRamp, 'shingle');
  else cv.gable('v', main, main.z1, level === 2 ? 12 : 14, 0.07, roofRamp, 'tile', { ...walls, tone: 4, openings: row(cv.lenL(main), 1, 2, 6, 6, 'win', 3, { frame: 'wood' }) });
  cv.chimney(level === 3 ? 0.42 : 0.62, 0.36, main.z1 + 4, main.z1 + 18, 'brick');
  if (level >= 2) {
    const bal: Box = { u0: 0.3, v0: 0.82, u1: 0.62, v1: 0.92, z0: 14, z1: 15.5 };
    if (level === 2) { cv.slab(bal, 'wood', 4); cv.mast(0.31, 0.91, 14, 18, 'wood'); cv.mast(0.61, 0.91, 14, 18, 'wood'); }
  }
  cv.at(level === 3 ? 0.12 : 0.9, 0.92, (s, x, y) => drawBush(s, x, y, 7, 'foliage', level === 3 ? 'red' : null));
  return { id: 'house', level, cv, fw: 1, fh: 1 };
}

function apartment(level: number): Built {
  const cv = new Bld(2, 2, 150);
  const floors = [3, 4, 6][level - 1]!;
  const fh = 14;
  const walls: Walls = { ramp: level === 1 ? 'brick' : 'plaster', pattern: level === 1 ? 'brick' : 'plain', trim: 'wood', plinth: 'stone', bands: level >= 2 ? [{ t: fh - 1, h: 1, ramp: 'brick', dt: 0 }] : [] };
  const mk = (z0: number, n: number, b0: Box, top: FaceFn | null, ground: boolean): void => {
    const lop: Opening[] = [];
    const rop: Opening[] = [];
    const lw = cv.lenL(b0), rw = cv.lenR(b0);
    for (let f = 0; f < n; f++) {
      const t = f * fh + 5;
      if (ground && f === 0) {
        lop.push({ s: lw * 0.2, t: 0, w: 8, h: 11, kind: 'door', frame: 'roofSlate' }, ...row(lw * 0.55, 2, 3, 13, 8, 'shop', 0).map((o) => ({ ...o, s: o.s + lw * 0.4 })));
        rop.push(...row(rw, 3, 3, 9, 8, 'shop', 4));
      } else {
        lop.push(...row(lw, 4, t, 6, 7, 'win', 4, { frame: 'wood', lit: hash2(f, 1, level) > 0.55 }));
        rop.push(...row(rw, 4, t, 6, 7, 'win', 4, { frame: 'wood', lit: hash2(f, 2, level) > 0.5 }));
      }
    }
    cv.box({ ...b0, z0, z1: z0 + n * fh }, walls, lop, rop, top);
  };
  cv.patch(0.1, 0.1, 1.9, 1.9, stonePath());
  const full: Box = { u0: 0.3, v0: 0.3, u1: 1.7, v1: 1.7, z0: 0, z1: 0 };
  if (level < 3) {
    mk(0, floors, full, null, true);
    cv.parapetRoof({ ...full, z1: floors * fh }, 'brick');
    if (level === 2) {
      cv.slab({ u0: 0.32, v0: 1.7, u1: 1.7, v1: 1.86, z0: 12, z1: 13.5 }, 'red', 4);
      for (let i = 0; i < 4; i++) cv.slab({ u0: 0.5 + i * 0.32, v0: 1.7, u1: 0.74 + i * 0.32, v1: 1.8, z0: 2 * fh + 3, z1: 2 * fh + 4.5 }, 'metal', 3);
    }
    // Rooftop stairwell.
    cv.box({ u0: 1.0, v0: 0.5, u1: 1.4, v1: 0.9, z0: floors * fh + 3, z1: floors * fh + 12 }, { ramp: 'plaster', pattern: 'plain' }, row(12, 1, 1, 5, 6, 'win', 2), [], solid('roofSlate', 4));
  } else {
    mk(0, 4, full, null, true);
    cv.parapetRoof({ ...full, z1: 4 * fh }, 'plaster');
    const up: Box = { u0: 0.55, v0: 0.55, u1: 1.45, v1: 1.45, z0: 0, z1: 0 };
    mk(4 * fh + 3, 2, up, null, false);
    cv.face({ o: [0.55, 0.55, 6 * fh + 3], a: [0.9, 0, 0], b: [0, 0.9, 0], fn: roofFn('grass', 3, 'green') });
    cv.box({ u0: 0.7, v0: 0.7, u1: 1.3, v1: 1.3, z0: 6 * fh + 3, z1: 6 * fh + 14 }, { ramp: 'glass', pattern: 'curtain', trim: 'metal' }, [], [], solid('glass', 4));
    cv.at(0.8, 1.55, (s, x, y) => drawBush(s, x, y - 4 * fh - 3, 5, 'foliage'));
    cv.at(1.6, 0.7, (s, x, y) => drawBush(s, x, y - 4 * fh - 3, 8, 'blossom'));
    cv.at(0.5, 1.9, (s, x, y) => drawLamp(s, x, y, true));
  }
  return { id: 'apartment', level, cv, fw: 2, fh: 2 };
}

// =============================================================================== technology

function workshop(level: number): Built {
  const cv = new Bld(1, 1, 64);
  const b: Box = { u0: 0.14, v0: 0.2, u1: 0.86, v1: 0.82, z0: 0, z1: [11, 13, 26][level - 1]! };
  const lw = cv.lenL(b), rw = cv.lenR(b);
  const walls: Walls = { ramp: 'wood', pattern: 'plank', trim: 'metal', plinth: 'stone' };
  cv.patch(0.06, 0.1, 0.94, 0.96, ({ x, y }) => cell('dirt', hash2(x, y, 1) > 0.85 ? 4 : hash2(x, y, 2) < 0.1 ? 2 : 3));
  const lop: Opening[] = [
    { s: 6, t: 0, w: 6, h: 9, kind: 'door', frame: 'metal' },
    { s: lw - 9, t: 3, w: 12, h: 7, kind: 'shop', frame: 'metal', lit: level >= 2 },
    ...(level === 3 ? row(lw, 3, 15, 5, 6, 'win', 3, { lit: true, frame: 'metal' }) : []),
  ];
  const rop: Opening[] = [...row(rw, 2, 3, 5, 6, 'win', 3, { frame: 'metal' }), ...(level === 3 ? row(rw, 2, 15, 5, 6, 'win', 3, { lit: true, frame: 'metal' }) : [])];
  cv.box(b, walls, lop, rop, null);
  cv.gable('u', b, b.z1, level === 3 ? 9 : 7, 0.06, 'roofGreen', 'metal', { ...walls, tone: 2, openings: [{ s: rw / 2, t: 1, w: 4, h: 4, kind: 'round', lit: level === 3 }] });
  // Sign board in gold: a flat slab facing the street.
  cv.face({ o: [0.18, 0.82, b.z1 - 4], a: [0.3, 0, 0], b: [0, 0, 5], fn: ({ sx, sy }) => (sx < 1 || sy < 1 || sx > 8.5 || sy > 4 ? cell('wood', 2) : (Math.floor(sx) % 3 === 1 && sy > 1 && sy < 4 ? cell('wood', 1) : cell('gold', 4))) });
  cv.chimney(0.7, 0.34, b.z1 + 2, b.z1 + 15, 'metal');
  if (level >= 2) {
    cv.mast(0.3, 0.3, b.z1 + 2, b.z1 + 22, 'metal');
    cv.face({ o: [0.3, 0.3, b.z1 + 18], a: [0.12, 0, 0], b: [0, 0, 1], fn: solid('metal', 4) });
    cv.at(0.9, 0.9, (s, x, y) => { s.rect(x - 4, y - 5, 5, 5, cell('wood', 4)); s.rect(x - 4, y - 5, 5, 1, cell('wood', 5)); s.rect(x + 2, y - 4, 4, 4, cell('wood', 3)); });
  }
  if (level === 3) {
    cv.face({ o: [0.3, 0.7, b.z1 + 2], a: [0.22, 0, 0], b: [0, -0.2, 5], fn: ({ sx, sy }) => cell(sx < 1 || sy < 1 ? 'metal' : 'glass', 3 + (((sx + sy) | 0) % 5 < 2 ? 1 : 0)), rim: true });
    cv.face({ o: [0.14, 0.82, 5], a: [0.7, 0, 0], b: [0, 0, 1], fn: solid('neon', 4) });
    cv.groundDot(0.2, 0.92, 'neon', 5);
  }
  return { id: 'workshop', level, cv, fw: 1, fh: 1 };
}

function studio(level: number): Built {
  const cv = new Bld(2, 2, 110);
  const fh = 15;
  const base: Box = { u0: 0.3, v0: 0.3, u1: 1.7, v1: 1.7, z0: 0, z1: 0 };
  const w1: Walls = { ramp: 'plaster', pattern: 'panel', trim: 'neon', plinth: 'concrete' };
  cv.patch(0.1, 0.1, 1.9, 1.9, ({ x, y }) => cell('stone', hash2(x >> 2, y >> 1, 3) > 0.8 ? 4 : 3));
  const glassBand = (b: Box, t: number, h: number): [Opening[], Opening[]] => [
    [{ s: cv.lenL(b) / 2 + 4, t, w: cv.lenL(b) - 22, h, kind: 'shop', frame: 'metal' }, { s: 8, t: 0, w: 7, h: 11, kind: 'door', frame: 'neon' }],
    [{ s: cv.lenR(b) / 2, t, w: cv.lenR(b) - 12, h, kind: 'shop', frame: 'metal' }],
  ];
  const n = level;
  const b1: Box = { ...base, z1: fh };
  const [l1, r1] = glassBand(b1, 3, 9);
  cv.box(b1, w1, l1, r1, null);
  if (level === 1) {
    cv.parapetRoof(b1, 'neon');
    cv.face({ o: [0.3, 1.7, 9], a: [0.9, 0, 0], b: [0, 0, 3], fn: solid('neon', 4) });
  } else {
    cv.slab({ u0: 0.3, v0: 0.3, u1: 1.78, v1: 1.78, z0: fh, z1: fh + 2 }, 'metal', 4);
    const upper: Box = { u0: 0.45, v0: 0.45, u1: 1.85, v1: 1.7, z0: fh + 2, z1: fh + 2 + fh * (n - 1) };
    cv.box(upper, { ...w1, ramp: 'concrete', pattern: level === 3 ? 'curtain' : 'panel' },
      level === 3 ? [] : row(cv.lenL(upper), 4, 5, 8, 8, 'win', 4, { frame: 'metal', lit: true }),
      level === 3 ? [] : row(cv.lenR(upper), 3, 5, 8, 8, 'win', 4, { frame: 'metal' }), null);
    cv.parapetRoof({ ...upper, z1: upper.z1 }, 'metal');
    cv.face({ o: [0.6, 0.6, upper.z1], a: [0.5, 0, 0], b: [0, 0.5, 0], fn: roofFn('grass', 3, 'green') });
    cv.at(0.75, 0.75, (s, x, y) => drawBush(s, x, y - upper.z1, 3, 'foliage'));
    if (level === 3) {
      cv.face({ o: [0.45, 1.7, upper.z1 - 8], a: [1.0, 0, 0], b: [0, 0, 6], fn: ({ sx, sy }) => (sy < 1 || sy > 5 ? cell('metal', 3) : cell('neon', Math.floor(sx / 3) % 2 ? 5 : 4)) });
      cv.mast(1.6, 0.6, upper.z1, upper.z1 + 16, 'metal');
      cv.face({ o: [1.6, 0.6, upper.z1 + 12], a: [0.15, 0, 0], b: [0, 0, 2], fn: solid('neon', 5) });
    }
  }
  return { id: 'studio', level, cv, fw: 2, fh: 2 };
}

function dome(cv: Bld, u: number, v: number, z: number, rpx: number, hpx: number, ramp: RampName, seed = 1): void {
  const [cx, cy] = cv.p(u, v, z);
  const x0 = Math.round(cx);
  const y0 = Math.round(cy);
  blob(cv.spr, x0, y0, rpx, rpx * 0.5, ramp, { seed, rag: 0, tex: 0.05, clip: (_x, y) => y >= y0 });
  blob(cv.spr, x0, y0, rpx, hpx, ramp, { seed, rag: 0, tex: 0.05, clip: (_x, y) => y < y0 });
}

function researchLab(level: number): Built {
  const cv = new Bld(2, 2, 140);
  const w: Walls = { ramp: 'concrete', pattern: 'panel', trim: 'metal', plinth: 'stone' };
  cv.patch(0.1, 0.1, 1.9, 1.9, ({ x, y }) => cell('concrete', hash2(x >> 2, y >> 2, 6) > 0.7 ? 4 : 3));
  const wing = (b: Box, floors: number, litSeed: number): void => {
    const h = b.z1 - b.z0;
    const n = Math.max(1, Math.floor(h / 14));
    void floors;
    const lop = Array.from({ length: n }, (_, f) => row(cv.lenL(b), 3, f * 14 + 4, 7, 7, 'win', 4, { frame: 'metal', lit: hash2(f, litSeed, 1) > 0.5 })).flat();
    const rop = Array.from({ length: n }, (_, f) => row(cv.lenR(b), 3, f * 14 + 4, 7, 7, 'win', 4, { frame: 'metal', lit: hash2(f, litSeed, 2) > 0.5 })).flat();
    cv.box(b, w, lop, rop, null);
    cv.parapetRoof(b, 'concrete', 2);
  };
  if (level === 1) {
    wing({ u0: 0.3, v0: 0.5, u1: 1.7, v1: 1.7, z0: 0, z1: 28 }, 2, 1);
    dome(cv, 1.0, 1.1, 30, 15, 15, 'glass', 2);
    cv.at(1.8, 0.35, (s, x, y) => drawBush(s, x, y, 2));
  } else if (level === 2) {
    wing({ u0: 0.3, v0: 0.3, u1: 1.0, v1: 1.7, z0: 0, z1: 42 }, 3, 2);
    wing({ u0: 1.0, v0: 0.9, u1: 1.7, v1: 1.7, z0: 0, z1: 28 }, 2, 3);
    dome(cv, 1.35, 1.3, 30, 11, 11, 'glass', 3);
    // Satellite dish on the tall wing.
    cv.mast(0.55, 0.55, 44, 52, 'metal');
    const [dx, dy] = cv.p(0.55, 0.55, 54);
    blob(cv.spr, Math.round(dx), Math.round(dy), 7, 3.5, 'concrete', { rag: 0, tex: 0 });
    cv.spr.put(Math.round(dx), Math.round(dy) - 1, cell('neon', 4));
  } else {
    wing({ u0: 0.3, v0: 0.3, u1: 1.0, v1: 1.7, z0: 0, z1: 56 }, 4, 4);
    wing({ u0: 1.0, v0: 0.9, u1: 1.7, v1: 1.7, z0: 0, z1: 32 }, 2, 5);
    dome(cv, 1.35, 1.3, 34, 12, 14, 'neon', 4);
    cv.mast(0.65, 0.65, 58, 86, 'metal');
    cv.face({ o: [0.65, 0.65, 78], a: [0.14, 0, 0], b: [0, 0, 1], fn: solid('metal', 4) });
    cv.spr.put(...(cv.p(0.65, 0.65, 88).map(Math.round) as [number, number]), cell('red', 5));
    for (let i = 0; i < 3; i++) cv.face({ o: [0.3, 1.7, 8 + i * 14], a: [0.7, 0, 0], b: [0, 0, 1], fn: solid('neon', 4) });
  }
  return { id: 'research_lab', level, cv, fw: 2, fh: 2 };
}

function techHq(level: number): Built {
  const cv = new Bld(2, 2, 200);
  const cw: Walls = { ramp: 'glass', pattern: 'curtain', trim: 'metal', plinth: 'concrete', seed: 4 };
  cv.patch(0.1, 0.1, 1.9, 1.9, ({ x, y }) => cell('stone', hash2(x >> 2, y >> 1, 3) > 0.82 ? 4 : 3));
  const tower = (b: Box): void => {
    cv.box(b, cw, [{ s: 8, t: 0, w: 8, h: 12, kind: 'door', frame: 'gold' }], [], null);
    cv.parapetRoof(b, 'metal', 2, solid('metal', 3));
  };
  if (level === 1) {
    tower({ u0: 0.35, v0: 0.35, u1: 1.65, v1: 1.65, z0: 0, z1: 66 });
    cv.slab({ u0: 0.35, v0: 1.65, u1: 1.0, v1: 1.8, z0: 13, z1: 14.5 }, 'gold', 4);
  } else if (level === 2) {
    tower({ u0: 0.3, v0: 0.3, u1: 1.7, v1: 1.7, z0: 0, z1: 30 });
    tower({ u0: 0.5, v0: 0.5, u1: 1.5, v1: 1.5, z0: 30, z1: 74 });
    tower({ u0: 0.7, v0: 0.7, u1: 1.3, v1: 1.3, z0: 74, z1: 100 });
    cv.mast(1.0, 1.0, 100, 124, 'metal');
  } else {
    tower({ u0: 0.3, v0: 0.3, u1: 1.7, v1: 1.7, z0: 0, z1: 32 });
    tower({ u0: 0.5, v0: 0.5, u1: 1.5, v1: 1.5, z0: 32, z1: 88 });
    tower({ u0: 0.7, v0: 0.7, u1: 1.3, v1: 1.3, z0: 88, z1: 128 });
    // Gold crown ring and beacon.
    cv.box({ u0: 0.66, v0: 0.66, u1: 1.34, v1: 1.34, z0: 128, z1: 133 }, { ramp: 'gold', pattern: 'panel' }, [], [], solid('gold', 5));
    cv.box({ u0: 0.8, v0: 0.8, u1: 1.2, v1: 1.2, z0: 133, z1: 143 }, { ramp: 'neon', pattern: 'panel' }, [], [], solid('neon', 5));
    cv.mast(1.0, 1.0, 143, 168, 'metal');
    cv.spr.put(...(cv.p(1.0, 1.0, 170).map(Math.round) as [number, number]), cell('red', 5));
    cv.face({ o: [0.5, 1.5, 86], a: [1.0, 0, 0], b: [0, 0, 2], fn: solid('gold', 4) });
  }
  return { id: 'tech_hq', level, cv, fw: 2, fh: 2 };
}

// =============================================================================== infrastructure

function solarArray(level: number): Built {
  const cv = new Bld(1, 1, 60);
  cv.patch(0.05, 0.05, 0.95, 0.95, ({ x, y }) => cell('stone', hash2(x >> 1, y >> 1, 8) > 0.8 ? 4 : 3));
  cv.box({ u0: 0.12, v0: 0.12, u1: 0.34, v1: 0.3, z0: 0, z1: 11 }, { ramp: 'concrete', pattern: 'panel', trim: 'metal' }, row(6, 1, 4, 4, 4, 'slit'), [], solid('concrete', 5));
  const panels = [1, 2, 3][level - 1]!;
  for (let i = 0; i < panels; i++) {
    const v0 = 0.4 + (panels === 1 ? 0.12 : i * (panels === 2 ? 0.26 : 0.18));
    const vh = panels === 1 ? 0.4 : panels === 2 ? 0.22 : 0.15;
    cv.mast(0.32, v0 + vh, 0, 3, 'metal', 0.02);
    cv.mast(0.86, v0 + vh, 0, 3, 'metal', 0.02);
    cv.face({ o: [0.3, v0 + vh, 3], a: [0.58, 0, 0], b: [0, -vh, 7 + level], fn: solarFn(4), rim: true });
  }
  if (level >= 2) {
    cv.box({ u0: 0.6, v0: 0.1, u1: 0.84, v1: 0.26, z0: 0, z1: 8 }, { ramp: 'metal', pattern: 'panel' }, row(7, 1, 3, 3, 2, 'slit'), [], solid('metal', 4));
    cv.face({ o: [0.6, 0.26, 4], a: [0.24, 0, 0], b: [0, 0, 1], fn: solid('neon', 5) });
  }
  if (level === 3) {
    cv.mast(0.2, 0.9, 0, 40, 'concrete', 0.03);
    const [hx, hy] = cv.p(0.2, 0.9, 40).map(Math.round) as [number, number];
    for (const [dx, dy] of [[0, -14], [12, 7], [-12, 7]] as const) cv.spr.line(hx, hy, hx + dx, hy + dy, cell('concrete', 4));
    cv.spr.rect(hx - 1, hy - 1, 3, 3, cell('metal', 3));
  }
  return { id: 'power_plant', level, cv, fw: 1, fh: 1 };
}

// =============================================================================== community & civic

function park(level: number): Built {
  const cv = new Bld(1, 1, 60);
  cv.patch(0, 0, 1, 1, ({ x, y }) => { const h = hash2(x, y, 4); return cell('grass', h > 0.9 ? 5 : h > 0.7 ? 4 : h < 0.1 ? 2 : 3); });
  // Winding path.
  cv.patch(0.42, 0.0, 0.58, 1.0, ({ x, y }) => (hash2(x >> 1, y, 9) > 0.1 ? cell('sand', hash2(x, y, 5) > 0.8 ? 4 : 3) : cell('sand', 2)));
  if (level >= 2) {
    cv.patch(0.0, 0.44, 1.0, 0.56, ({ x, y }) => (hash2(x >> 1, y, 9) > 0.1 ? cell('sand', hash2(x, y, 5) > 0.8 ? 4 : 3) : cell('sand', 2)));
    // Round fountain basin on the crossing.
    const [fx, fy] = cv.p(0.5, 0.5, 0).map(Math.round) as [number, number];
    blob(cv.spr, fx, fy, 11, 5.5, 'stone', { rag: 0, tex: 0 });
    blob(cv.spr, fx, fy - 1, 8.5, 4, 'water', { rag: 0, tex: 0.2, bias: 0.4 });
    cv.spr.rect(fx - 1, fy - 7, 3, 7, cell('stone', 4));
    cv.spr.rect(fx - 1, fy - 10, 3, 3, cell('water', 5));
    cv.spr.put(fx - 3, fy - 5, cell('water', 5)); cv.spr.put(fx + 3, fy - 5, cell('water', 5));
  } else {
    cv.at(0.72, 0.3, (s, x, y) => drawBench(s, x, y));
  }
  cv.at(0.12, 0.22, (s, x, y) => drawOak(s, x, y, level === 1 ? 0.6 : 0.2, 3));
  if (level >= 2) cv.at(0.88, 0.82, (s, x, y) => drawOak(s, x, y, 0.2, 8, 'blossom'));
  cv.at(0.18, 0.88, (s, x, y) => drawFlowers(s, x, y, level, ['red', 'gold', 'purple']));
  if (level === 3) {
    // Gazebo with a green shingle cap and lamp posts.
    const g = { u0: 0.62, v0: 0.12, u1: 0.9, v1: 0.4 };
    for (const [u, v] of [[g.u0, g.v1], [g.u1, g.v1], [g.u1, g.v0], [g.u0, g.v0]] as const) cv.mast(u, v, 0, 18, 'wood', 0.02);
    cv.hip({ ...g, z0: 0, z1: 0 }, 18, 9, 0.05, 'roofGreen', 'shingle');
    cv.at(0.12, 0.62, (s, x, y) => drawLamp(s, x, y, true));
    cv.at(0.86, 0.9, (s, x, y) => drawLamp(s, x, y, true));
    cv.at(0.7, 0.62, (s, x, y) => drawBench(s, x, y));
  }
  return { id: 'park', level, cv, fw: 1, fh: 1 };
}

function library(level: number): Built {
  const cv = new Bld(1, 1, 80);
  const h = [14, 18, 20][level - 1]!;
  const b: Box = { u0: 0.14, v0: 0.2, u1: 0.84, v1: 0.8, z0: 0, z1: h };
  const w: Walls = { ramp: 'stone', pattern: 'block', trim: 'wood', plinth: 'cobble' };
  cv.patch(0.06, 0.08, 0.94, 1.0, stonePath());
  const lw = cv.lenL(b), rw = cv.lenR(b);
  cv.box(b, w, [{ s: lw / 2, t: 0, w: 6, h: 10, kind: 'arch', frame: 'roofGreen' }, ...row(lw, 2, 4, 4, 8, 'win', 2).map((o, i) => ({ ...o, s: i === 0 ? 4 : lw - 4 })), ...(level >= 2 ? row(lw, 3, 12, 4, 5, 'win', 3) : [])],
    row(rw, 3, 5, 4, 9, 'win', 3, { lit: level === 3 }), null);
  cv.gable('v', b, h, 10, 0.06, 'roofGreen', 'shingle', { ...w, tone: 4, openings: [{ s: lw / 2, t: 2, w: 5, h: 5, kind: 'round', frame: 'gold' }] });
  // Porch columns and pediment.
  for (const u of [0.26, 0.42, 0.58, 0.72]) cv.box({ u0: u - 0.03, v0: 0.84, u1: u + 0.03, v1: 0.9, z0: 0, z1: 11 }, { ramp: 'plaster', pattern: 'plain' }, [], [], solid('plaster', 5));
  cv.slab({ u0: 0.2, v0: 0.82, u1: 0.8, v1: 0.93, z0: 11, z1: 13 }, 'plaster', 5);
  if (level >= 2) {
    cv.box({ u0: 0.4, v0: 0.3, u1: 0.62, v1: 0.5, z0: h + 2, z1: h + 20 }, w, [{ s: 3.5, t: 11, w: 5, h: 5, kind: 'round', frame: 'gold' }], [], null);
    cv.hip({ u0: 0.4, v0: 0.3, u1: 0.62, v1: 0.5, z0: 0, z1: 0 }, h + 20, 8, 0.03, 'roofGreen', 'shingle');
  }
  if (level === 3) {
    dome(cv, 0.51, 0.4, h + 28, 5, 7, 'gold', 5);
    cv.mast(0.51, 0.4, h + 36, h + 44, 'gold', 0.02);
    cv.at(0.9, 0.9, (s, x, y) => drawBush(s, x, y, 2, 'foliage', 'red'));
  }
  return { id: 'library', level, cv, fw: 1, fh: 1 };
}

function communityCenter(level: number): Built {
  const cv = new Bld(2, 2, 120);
  const w: Walls = { ramp: 'plaster', pattern: 'timber', trim: 'wood', plinth: 'stone', floorH: 22 };
  cv.patch(0.1, 0.1, 1.9, 1.9, ({ x, y }) => cell('stone', hash2(x >> 2, y >> 1, 3) > 0.8 ? 4 : 3));
  const b: Box = { u0: 0.3, v0: 0.4, u1: 1.7, v1: 1.6, z0: 0, z1: level === 1 ? 20 : 24 };
  const lw = cv.lenL(b), rw = cv.lenR(b);
  cv.box(b, w, [{ s: lw / 2, t: 0, w: 10, h: 14, kind: 'arch', frame: 'roofTerra' }, ...row(lw, 2, 6, 7, 9, 'win', 4, { lit: level === 3 }).map((o, i) => ({ ...o, s: i === 0 ? 9 : lw - 9 }))], row(rw, 3, 6, 7, 9, 'win', 4, { lit: true }), null);
  cv.gable('v', b, b.z1, 20, 0.1, 'roofTerra', 'tile', { ...w, tone: 4, openings: [{ s: lw / 2, t: 4, w: 8, h: 8, kind: 'round', frame: 'gold', lit: true }] });
  cv.chimney(1.4, 0.7, b.z1 + 6, b.z1 + 26);
  // Banners.
  for (const [u, col] of [[0.5, 'red'], [1.5, 'neon']] as const) cv.face({ o: [u, 1.6, 6], a: [0.1, 0, 0], b: [0, 0, 12], fn: ({ sx, sy }) => (sy < 1 ? cell('gold', 3) : cell(col, sx < 1.2 ? 4 : 3)) });
  if (level >= 2) {
    cv.box({ u0: 0.3, v0: 1.0, u1: 0.8, v1: 1.5, z0: b.z1, z1: b.z1 + 26 }, w, [{ s: 8, t: 14, w: 7, h: 7, kind: 'round', frame: 'gold', lit: true }], [{ s: 8, t: 14, w: 7, h: 7, kind: 'round', frame: 'gold', lit: true }], null);
    cv.hip({ u0: 0.3, v0: 1.0, u1: 0.8, v1: 1.5, z0: 0, z1: 0 }, b.z1 + 26, 16, 0.06, 'roofTerra', 'tile');
    cv.mast(0.55, 1.25, b.z1 + 42, b.z1 + 54, 'gold', 0.02);
  }
  if (level === 3) {
    const [fx, fy] = cv.p(1.5, 1.82, 0).map(Math.round) as [number, number];
    blob(cv.spr, fx, fy, 12, 6, 'stone', { rag: 0, tex: 0 });
    blob(cv.spr, fx, fy - 1, 9, 4.5, 'water', { rag: 0, tex: 0.2, bias: 0.4 });
    cv.spr.rect(fx - 1, fy - 8, 3, 8, cell('stone', 4));
    cv.spr.rect(fx - 2, fy - 11, 5, 3, cell('water', 5));
    cv.at(0.3, 1.8, (s, x, y) => drawLamp(s, x, y, true));
    cv.at(1.9, 1.3, (s, x, y) => drawOak(s, x, y, 0.5, 4, 'blossom'));
    for (const u of [0.95, 1.1]) { cv.mast(u, 1.8, 0, 26, 'wood', 0.02); cv.face({ o: [u, 1.8, 18], a: [0.12, 0, 0], b: [0, 0, 7], fn: solid(u < 1 ? 'red' : 'gold', 4) }); }
  }
  return { id: 'community_center', level, cv, fw: 2, fh: 2 };
}

function townHall(level: number): Built {
  const cv = new Bld(2, 2, 160);
  const w: Walls = { ramp: 'plaster', pattern: 'block', trim: 'gold', plinth: 'stone', bands: [{ t: 22, h: 2, ramp: 'gold', dt: -1 }] };
  cv.patch(0.05, 0.05, 1.95, 1.95, stonePath());
  const main: Box = { u0: 0.3, v0: 0.4, u1: 1.7, v1: 1.65, z0: 0, z1: level === 1 ? 26 : 30 };
  const lw = cv.lenL(main), rw = cv.lenR(main);
  const mid = lw / 2;
  cv.box(main, w, [
    { s: mid, t: 0, w: 10, h: 15, kind: 'arch', frame: 'wood' },
    ...[10, 18, lw - 10, lw - 18].map((s) => ({ s, t: 6, w: 5, h: 10, kind: 'win' as const, frame: 'gold' as RampName, lit: level === 3 })),
    ...(level >= 2 ? [10, 18, lw - 10, lw - 18, mid - 10, mid + 10].map((s) => ({ s, t: 20, w: 5, h: 6, kind: 'win' as const, frame: 'gold' as RampName })) : []),
  ], row(rw, 4, 6, 5, 10, 'win', 4, { frame: 'gold', lit: true }), null);
  cv.hip(main, main.z1, level === 1 ? 14 : 12, 0.08, 'roofSlate', 'shingle');
  // Portico.
  for (const s of [0.78, 0.96, 1.14, 1.32]) cv.box({ u0: s - 0.04, v0: 1.68, u1: s + 0.04, v1: 1.78, z0: 0, z1: 22 }, { ramp: 'plaster', pattern: 'plain' }, [], [], solid('plaster', 5));
  cv.box({ u0: 0.7, v0: 1.64, u1: 1.4, v1: 1.82, z0: 22, z1: 27 }, { ramp: 'plaster', pattern: 'block', bands: [{ t: 1, h: 1, ramp: 'gold', dt: 0 }] }, [], [], solid('plaster', 5), { caster: true });
  cv.slab({ u0: 0.8, v0: 1.7, u1: 1.3, v1: 1.82, z0: 27, z1: 29 }, 'roofSlate', 4);
  if (level >= 2) {
    const t: Box = { u0: 0.9, v0: 0.7, u1: 1.2, v1: 1.0, z0: main.z1 + 5, z1: main.z1 + 40 };
    cv.box(t, { ramp: 'plaster', pattern: 'block', trim: 'gold' }, [{ s: 5, t: 24, w: 8, h: 8, kind: 'round', frame: 'gold', lit: true }, { s: 5, t: 8, w: 3, h: 9, kind: 'win', frame: 'gold' }], [{ s: 5, t: 24, w: 8, h: 8, kind: 'round', frame: 'gold' }], null);
    cv.hip(t, t.z1, 16, 0.04, 'roofGold', 'shingle');
    cv.mast(1.05, 0.85, t.z1 + 15, t.z1 + 28, 'gold', 0.02);
    cv.face({ o: [1.05, 0.85, t.z1 + 22], a: [0.13, 0, 0], b: [0, 0, 5], fn: solid('red', 4) });
  }
  if (level === 3) {
    dome(cv, 1.05, 0.85, main.z1 + 44, 11, 14, 'gold', 3);
    cv.at(0.2, 1.85, (s, x, y) => drawLamp(s, x, y, true));
    cv.at(1.85, 1.9, (s, x, y) => drawLamp(s, x, y, true));
    cv.at(1.9, 0.35, (s, x, y) => drawOak(s, x, y, 0.6, 7));
  }
  return { id: 'town_hall', level, cv, fw: 2, fh: 2 };
}

// =============================================================================== shadows & packaging

/** Cast shadow: footprint swept along the light direction (light from the left, so shadows fall to the right). */
function shadowFor(b: Built, heightPx: number): Asset {
  const sxl = Math.min(56, Math.round(heightPx * 0.5));
  const syl = Math.round(heightPx * 0.14);
  const w = (b.fw + b.fh) * 32 + sxl + 2;
  const h = (b.fw + b.fh) * 16 + syl + 2;
  const spr = new Sprite(w, h);
  const ox = b.fh * 32;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      for (let k = 0; k <= 14; k++) {
        const tx = (sxl * k) / 14;
        const ty = (syl * k) / 14;
        const dx = x + 0.5 - tx - ox;
        const dy = y + 0.5 - ty;
        const u = (dx / 32 + dy / 16) / 2;
        const v = (dy / 16 - dx / 32) / 2;
        if (u >= 0.04 && u < b.fw - 0.04 && v >= 0.04 && v < b.fh - 0.04) {
          const fade = 1 - (k / 14) * 0.6;
          if (bayer(x, y) < fade) spr.put(x, y, cell('shadow', 3));
          break;
        }
      }
    }
  return {
    name: `shadow_${b.id}_lv${b.level}`, atlas: 'buildings', category: 'building', layer: 'shadow', spr,
    anchor: { x: ox + 0 + (b.fw - b.fh) * 32, y: (b.fw + b.fh) * 16 }, footprint: { w: b.fw, h: b.fh }, group: 'buildings', meta: { buildingId: b.id, level: b.level },
  };
}

export function generateBuildings(): Asset[] {
  const out: Asset[] = [];
  const makers: Array<(l: number) => Built> = [townHall, cottage, house, apartment, workshop, studio, researchLab, techHq, solarArray, park, library, communityCenter];
  for (const make of makers)
    for (let level = 1; level <= 3; level++) {
      const b = make(level);
      const spr = b.cv.finish();
      const bounds = spr.bounds();
      if (!bounds) throw new Error(`${b.id} lv${level} is empty`);
      const heightPx = b.cv.anchor.y - bounds.y0;
      out.push({
        name: `bld_${b.id}_lv${level}`, atlas: 'buildings', category: 'building', layer: 'object', spr,
        anchor: { ...b.cv.anchor }, footprint: { w: b.fw, h: b.fh }, group: 'buildings', meta: { buildingId: b.id, level, heightPx },
      });
      out.push(shadowFor(b, heightPx));
    }
  return out;
}
