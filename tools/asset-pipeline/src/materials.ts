import { clamp, hash2 } from './core.ts';
import { cell, type Cell, type RampName } from './palette.ts';
import type { FaceFn } from './sprite.ts';

export type OpeningKind = 'win' | 'door' | 'arch' | 'shop' | 'slit' | 'round' | 'garage';
export interface Opening {
  /** Centre along the face, screen pixels from the left edge of the face. */
  s: number;
  /** Bottom edge above the face base, pixels. */
  t: number;
  w: number;
  h: number;
  kind: OpeningKind;
  lit?: boolean;
  frame?: RampName;
}

export type WallPattern = 'plain' | 'brick' | 'timber' | 'plank' | 'panel' | 'curtain' | 'block';
export interface WallSpec {
  ramp: RampName;
  /** 4 = sunlit left face, 2 = shaded right face. */
  tone: number;
  pattern: WallPattern;
  trim?: RampName;
  openings?: Opening[];
  /** Horizontal stripes: bottom, height, ramp. */
  bands?: Array<{ t: number; h: number; ramp: RampName; dt?: number }>;
  /** Foundation course of this ramp for the lowest 3 pixels. */
  plinth?: RampName;
  floorH?: number;
  seed?: number;
}

const tn = (t: number): number => clamp(t, 1, 5);

function opening(o: Opening, spec: WallSpec, dx: number, dy: number): Cell {
  const frame = o.frame ?? spec.trim ?? 'wood';
  const ft = spec.tone;
  const border = dx < 1 || dx >= o.w - 1 || dy < 1 || dy >= o.h - 1;
  switch (o.kind) {
    case 'win':
    case 'shop': {
      if (dy === 0) return cell(frame, tn(ft + 1));
      if (border) return cell(frame, tn(ft));
      if (o.kind === 'win' && (dx === Math.floor(o.w / 2) || (o.h >= 8 && dy === Math.floor(o.h / 2)))) return cell(frame, tn(ft));
      if (o.lit) return cell('glow', tn(spec.tone === 4 ? 4 : 3));
      let g = spec.tone === 4 ? 3 : 2;
      if ((dx + dy) % 7 < 2) g += 1;
      if (dy >= o.h - 3) g -= 1;
      return cell('glass', tn(g));
    }
    case 'slit':
      return border ? cell(frame, tn(ft - 1)) : cell('glass', 1);
    case 'round': {
      const r = o.w / 2;
      const d = Math.hypot(dx + 0.5 - r, dy + 0.5 - r);
      if (d > r) return -1;
      if (d > r - 1) return cell(frame, tn(ft));
      return o.lit ? cell('glow', 4) : cell('glass', spec.tone === 4 ? 3 : 2);
    }
    case 'door':
    case 'arch': {
      if (o.kind === 'arch' && dy >= o.h - o.w / 2) {
        const r = o.w / 2;
        if (Math.hypot(dx + 0.5 - r, dy - (o.h - r)) > r) return -1;
      }
      if (border) return cell(frame, tn(ft - 1));
      if (dx === o.w - 3 && dy === Math.floor(o.h / 2)) return cell('gold', 4);
      return cell(frame, tn(ft - (dx % 3 === 0 ? 1 : 0)));
    }
    case 'garage':
      if (border) return cell(spec.trim ?? 'metal', tn(ft));
      return cell('metal', tn(ft - (dy % 3 === 0 ? 1 : 0)));
  }
}

/** Wall texture. Coordinates are screen pixels, so brick and plank rhythm stays true to the 2:1 projection. */
export function wallFn(spec: WallSpec): FaceFn {
  const seed = spec.seed ?? 3;
  return ({ sx, sy }) => {
    const x = Math.floor(sx);
    const y = Math.floor(sy);
    for (const o of spec.openings ?? []) {
      const dx = x - Math.round(o.s - o.w / 2);
      const dy = y - o.t;
      if (dx >= 0 && dx < o.w && dy >= 0 && dy < o.h) {
        const c = opening(o, spec, dx, dy);
        if (c !== -1) return c;
      }
    }
    if (spec.plinth && y < 3) return cell(spec.plinth, tn(spec.tone - (y === 0 ? 1 : 0)));
    for (const b of spec.bands ?? []) if (y >= b.t && y < b.t + b.h) return cell(b.ramp, tn(spec.tone + (b.dt ?? 0)));
    const base = spec.tone;
    const h = hash2(x, y, seed);
    switch (spec.pattern) {
      case 'plain':
        return cell(spec.ramp, tn(base + (h > 0.965 ? 1 : h < 0.04 ? -1 : 0)));
      case 'brick': {
        const row = Math.floor(y / 4);
        const bx = x + (row & 1) * 4;
        if (y % 4 === 0 || bx % 8 === 0) return cell(spec.ramp, tn(base - 1));
        const bh = hash2(Math.floor(bx / 8), row, seed);
        return cell(spec.ramp, tn(base + (bh > 0.78 ? 1 : bh < 0.2 ? -1 : 0)));
      }
      case 'timber': {
        const fh = spec.floorH ?? 18;
        const trim = spec.trim ?? 'wood';
        if (y % fh < 2 || x % 14 < 2) return cell(trim, tn(base - 1 + (y % fh === 1 ? 1 : 0)));
        return cell(spec.ramp, tn(base + (h > 0.96 ? 1 : h < 0.05 ? -1 : 0)));
      }
      case 'plank':
        return cell(spec.ramp, tn(base - (y % 3 === 0 ? 1 : 0) + (h > 0.93 ? 1 : 0)));
      case 'panel':
        return cell(spec.ramp, tn(base - (x % 7 === 0 ? 1 : 0) + (x % 7 === 1 ? 1 : 0)));
      case 'curtain': {
        const cx = x % 6;
        const cy = y % 8;
        if (cx === 0 || cy === 0) return cell(spec.trim ?? 'metal', tn(base));
        const lit = hash2(Math.floor(x / 6), Math.floor(y / 8), seed + 5) > 0.82 && (spec.openings?.length ?? 0) >= 0;
        if (lit && spec.tone === 4) return cell('glow', 3);
        let g = base - 1;
        if ((cx + cy + Math.floor(y / 8) * 3) % 7 < 2) g += 1;
        return cell('glass', tn(g));
      }
      case 'block': {
        const row = Math.floor(y / 6);
        const bx = x + (row & 1) * 5;
        if (y % 6 === 0 || bx % 10 === 0) return cell(spec.ramp, tn(base - 1));
        const bh = hash2(Math.floor(bx / 10), row, seed);
        return cell(spec.ramp, tn(base + (bh > 0.8 ? 1 : bh < 0.15 ? -1 : 0)));
      }
    }
  };
}

export type RoofStyle = 'shingle' | 'tile' | 'thatch' | 'metal' | 'flat' | 'green';

/** Roof texture; `sx` runs along the eave, `sy` up the slope. */
export function roofFn(ramp: RampName, tone: number, style: RoofStyle, seed = 5): FaceFn {
  return ({ sx, sy }) => {
    const x = Math.floor(sx);
    const y = Math.floor(sy);
    switch (style) {
      case 'shingle': {
        const row = Math.floor(y / 3);
        const bx = x + (row & 1) * 3;
        if (y % 3 === 0) return cell(ramp, tn(tone - 1));
        const h = hash2(Math.floor(bx / 6), row, seed);
        return cell(ramp, tn(tone + (h > 0.8 ? 1 : h < 0.18 ? -1 : 0)));
      }
      case 'tile': {
        if (x % 5 === 0) return cell(ramp, tn(tone - 1));
        if (y % 4 === 3) return cell(ramp, tn(tone + 1));
        return cell(ramp, tn(tone + (hash2(Math.floor(x / 5), Math.floor(y / 4), seed) > 0.85 ? 1 : 0)));
      }
      case 'thatch':
        return cell(ramp, tn(tone - (hash2(x, 0, seed) > 0.5 ? 0 : 1) - (y % 5 === 0 ? 1 : 0)));
      case 'metal':
        return cell(ramp, tn(tone + (x % 6 === 0 ? 1 : x % 6 === 1 ? -1 : 0)));
      case 'green': {
        const h = hash2(x, y, seed);
        return cell(ramp, tn(tone + (h > 0.8 ? 1 : h < 0.25 ? -1 : 0)));
      }
      case 'flat': {
        const h = hash2(x, y, seed);
        return cell(ramp, tn(tone + (h > 0.92 ? 1 : h < 0.07 ? -1 : 0)));
      }
    }
  };
}

export const solid = (ramp: RampName, tone: number): FaceFn => () => cell(ramp, tone);

/** Deck planks, running along the face's `s` axis. */
export function plankFn(ramp: RampName, tone: number, plankW = 4): FaceFn {
  return ({ sx, sy }) => {
    const x = Math.floor(sx);
    const y = Math.floor(sy);
    const k = Math.floor(sy / plankW);
    if (y % plankW === 0) return cell(ramp, tn(tone - 1));
    if ((x + k * 7) % 17 === 0) return cell(ramp, tn(tone - 1));
    return cell(ramp, tn(tone + (hash2(k, Math.floor(x / 9), 4) > 0.7 ? 1 : 0)));
  };
}

/** Solar module grid with a diagonal glint. */
export function solarFn(tone: number): FaceFn {
  return ({ sx, sy }) => {
    const x = Math.floor(sx);
    const y = Math.floor(sy);
    if (x % 6 === 0 || y % 5 === 0) return cell('metal', tn(tone));
    return cell('solar', tn(tone - 1 + ((x + y * 2) % 11 < 3 ? 2 : 0)));
  };
}

/** Round pillars, roof ribs and similar thin vertical shapes read better with a light/dark split. */
export const column = (ramp: RampName, tone: number): FaceFn => ({ sx, sy }) =>
  cell(ramp, tn(sx < 1 ? tone + 1 : sx > 2.5 ? tone - 1 : tone) + (sy < 1 ? -1 : 0));
