import { bayer, hash2 } from '../core.ts';
import { cell, type RampName } from '../palette.ts';
import { IsoCanvas, Sprite, blob } from '../sprite.ts';
import type { Asset } from '../assets.ts';

/** Centre of a 1x1 tile in canvas pixels for a canvas built by `tileCanvas`. */
export interface Ground { cx: number; by: number }

export function tileCanvas(maxH: number): { cv: IsoCanvas; g: Ground } {
  const cv = new IsoCanvas(1, 1, maxH);
  return { cv, g: { cx: 32, by: cv.oy + 16 } };
}

function trunk(spr: Sprite, cx: number, by: number, h: number, w: number, ramp: RampName = 'wood', flare = true): void {
  for (let k = 0; k < h; k++) {
    const y = by - k;
    const half = flare && k < 2 ? Math.ceil(w / 2) + 1 : Math.ceil(w / 2);
    for (let x = cx - half; x < cx - half + half * 2 + (w % 2 === 0 ? 0 : 0); x++) {
      const rel = x - (cx - half);
      const tone = rel < half * 0.6 ? 4 : rel < half * 1.4 ? 3 : 2;
      spr.put(x, y, cell(ramp, tone - (k < 1 ? 1 : 0)));
    }
  }
}

export function drawOak(spr: Sprite, cx: number, by: number, s: number, seed: number, ramp: RampName = 'foliage'): void {
  const th = Math.round(6 + 4 * s);
  trunk(spr, cx, by, th, 3 + (s > 1 ? 1 : 0));
  const R = 8 + 4.5 * s;
  const top = by - th - R * 0.55;
  const parts: Array<[number, number, number]> = [
    [-0.62, 0.35, 0.72], [0.66, 0.4, 0.7], [0, 0.45, 0.8], [-0.4, -0.35, 0.72], [0.45, -0.3, 0.68], [0, -0.7, 0.62],
  ];
  parts.forEach(([dx, dy, k], i) => {
    blob(spr, cx + dx * R, top + dy * R, R * k, R * k * 0.88, ramp, { seed: seed + i, rag: 0.22, tex: 0.9, bias: -0.15 + (dy < 0 ? 0.35 : 0) });
  });
}

export function drawPine(spr: Sprite, cx: number, by: number, s: number, seed: number): void {
  trunk(spr, cx, by, 4, 2, 'wood', false);
  const tiers = 3 + Math.round(s);
  const tierH = 8;
  let y = by - 3;
  for (let k = 0; k < tiers; k++) {
    const wMax = 6 + (k + 1) * 2.4 + s * 1.2;
    for (let r = 0; r < tierH + 2; r++) {
      const w = Math.max(1, Math.round(wMax * ((r + 1) / (tierH + 2))));
      const yy = y - (tierH + 1) + r;
      for (let x = -w; x <= w; x++) {
        const rag = hash2(x + k * 9, yy, seed) > 0.88 && Math.abs(x) === w;
        if (rag) continue;
        let tone = x < -w * 0.15 ? 4 : x > w * 0.3 ? 2 : 3;
        if (tone === 3 && bayer(cx + x, yy) < 0.4) tone = 4;
        if (r === tierH + 1) tone = 1;
        else if (r === tierH && x > 0) tone = Math.min(tone, 2);
        if (hash2(x, yy, seed + 2) > 0.93 && tone > 2) tone -= 1;
        spr.put(cx + x, yy, cell('pine', tone));
      }
    }
    y -= 6 + (k === 0 ? 0 : 0);
  }
  // Tip.
  spr.put(cx, y - tierH, cell('pine', 4));
  spr.put(cx, y - tierH + 1, cell('pine', 4));
}

export function drawBirch(spr: Sprite, cx: number, by: number, seed: number, ramp: RampName = 'foliage'): void {
  const th = 14;
  trunk(spr, cx, by, th, 3, 'bark');
  for (let k = 3; k < th; k += 3) if (hash2(k, seed, 1) > 0.3) spr.put(cx - 1 + (k % 2), by - k, cell('bark', 1));
  const parts: Array<[number, number, number]> = [[0, -2, 7], [-5, 1, 5], [5, 2, 5.5], [-1, -10, 5], [3, -6, 5]];
  parts.forEach(([dx, dy, r], i) => blob(spr, cx + dx, by - th - 2 + dy, r, r * 0.9, ramp, { seed: seed + i, rag: 0.3, tex: 1, bias: 0.5 }));
}

export function drawBush(spr: Sprite, cx: number, by: number, seed: number, ramp: RampName = 'foliage', berry: RampName | null = null): void {
  blob(spr, cx - 4, by - 3, 5.5, 4.5, ramp, { seed, rag: 0.25 });
  blob(spr, cx + 4, by - 3, 5.5, 4.5, ramp, { seed: seed + 1, rag: 0.25 });
  blob(spr, cx, by - 6, 6, 5, ramp, { seed: seed + 2, rag: 0.25, bias: 0.2 });
  if (berry) for (let i = 0; i < 5; i++) spr.put(cx - 6 + Math.floor(hash2(i, seed, 3) * 12), by - 8 + Math.floor(hash2(i, seed, 4) * 6), cell(berry, 4));
}

export function drawFlowers(spr: Sprite, cx: number, by: number, seed: number, colors: RampName[]): void {
  for (let i = 0; i < 9; i++) {
    const x = cx - 8 + Math.floor(hash2(i, seed, 1) * 16);
    const y = by - 3 + Math.floor(hash2(i, seed, 2) * 7 - 3);
    const c = colors[i % colors.length]!;
    spr.put(x, y + 1, cell('grass', 2));
    spr.put(x, y, cell(c, 4));
    if (i % 3 === 0) spr.put(x, y - 1, cell(c, 5));
  }
  for (let i = 0; i < 6; i++) spr.put(cx - 9 + Math.floor(hash2(i, seed, 5) * 18), by + Math.floor(hash2(i, seed, 6) * 5 - 2), cell('grass', 4));
}

export function drawRock(spr: Sprite, cx: number, by: number, w: number, seed: number): void {
  blob(spr, cx, by - w * 0.35, w, w * 0.62, 'stone', { seed, rag: 0.3, tex: 0.5, bias: 0.1 });
  spr.put(cx - 2, by - w * 0.5, cell('stone', 5));
  for (let x = -w; x <= w; x++) spr.putBehind(cx + x, by, cell('grass', 2));
}

export function drawLamp(spr: Sprite, cx: number, by: number, lit = true): void {
  for (let k = 0; k < 22; k++) { spr.put(cx, by - k, cell('metal', 3)); spr.put(cx + 1, by - k, cell('metal', 2)); }
  spr.rect(cx - 1, by - 1, 4, 2, cell('metal', 2));
  spr.rect(cx - 2, by - 26, 6, 5, cell('metal', 2));
  spr.rect(cx - 1, by - 25, 4, 3, cell(lit ? 'glow' : 'glass', lit ? 4 : 3));
  spr.rect(cx - 2, by - 27, 6, 1, cell('metal', 3));
  spr.put(cx, by - 28, cell('metal', 3));
}

export function drawBench(spr: Sprite, cx: number, by: number): void {
  for (let i = 0; i < 11; i++) {
    const x = cx - 5 + i;
    const y = by - 3 - Math.floor(i / 2) + 2;
    spr.put(x, y, cell('wood', 4));
    spr.put(x, y + 1, cell('wood', 3));
    spr.put(x, y - 3, cell('wood', 3));
    spr.put(x, y - 4, cell('wood', 4));
  }
  spr.rect(cx - 5, by - 1, 1, 3, cell('metal', 2));
  spr.rect(cx + 4, by - 6, 1, 3, cell('metal', 2));
}

function done(cv: IsoCanvas, name: string, category: Asset['category'], group = 'vegetation'): Asset {
  const spr = cv.finish();
  return { name, atlas: 'nature', category, layer: 'object', spr, anchor: { ...cv.anchor }, footprint: { w: 1, h: 1 }, group };
}

function ellipseShadow(name: string, rx: number, ry: number): Asset {
  const spr = new Sprite(64, 40);
  const cx = 32 + rx * 0.35;
  const cy = 16 + 2;
  for (let y = 0; y < 40; y++)
    for (let x = 0; x < 64; x++) {
      const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
      if (d < 1 && bayer(x, y) < 1.15 - d * 0.5) spr.put(x, y, cell('shadow', 3));
    }
  return { name, atlas: 'nature', category: 'vegetation', layer: 'shadow', spr, anchor: { x: 32, y: 32 }, footprint: { w: 1, h: 1 }, group: 'vegetation' };
}

export function generateVegetation(): Asset[] {
  const out: Asset[] = [];
  const tree = (name: string, maxH: number, fn: (spr: Sprite, g: Ground) => void, category: Asset['category'] = 'vegetation'): void => {
    const { cv, g } = tileCanvas(maxH);
    fn(cv.spr, g);
    out.push(done(cv, name, category));
  };
  tree('tree_oak_s', 40, (s, g) => drawOak(s, g.cx, g.by, 0.2, 3));
  tree('tree_oak_m', 54, (s, g) => drawOak(s, g.cx, g.by, 1, 8));
  tree('tree_oak_l', 66, (s, g) => drawOak(s, g.cx, g.by, 1.8, 13));
  tree('tree_oak_autumn', 54, (s, g) => drawOak(s, g.cx, g.by, 1.1, 21, 'leafWarm'));
  tree('tree_blossom', 54, (s, g) => drawOak(s, g.cx, g.by, 1.0, 34, 'blossom'));
  tree('tree_pine_s', 54, (s, g) => drawPine(s, g.cx, g.by, 0, 4));
  tree('tree_pine_l', 72, (s, g) => drawPine(s, g.cx, g.by, 2, 9));
  tree('tree_birch', 56, (s, g) => drawBirch(s, g.cx, g.by, 6));
  tree('bush_a', 20, (s, g) => drawBush(s, g.cx, g.by, 2));
  tree('bush_berry', 20, (s, g) => drawBush(s, g.cx, g.by, 5, 'foliage', 'red'), 'prop');
  tree('bush_blossom', 20, (s, g) => drawBush(s, g.cx, g.by, 7, 'blossom'), 'prop');
  tree('flowers_mixed', 14, (s, g) => drawFlowers(s, g.cx, g.by, 1, ['red', 'gold', 'purple', 'plaster']), 'prop');
  tree('flowers_wild', 14, (s, g) => drawFlowers(s, g.cx, g.by, 4, ['gold', 'plaster']), 'prop');
  tree('rock_a', 16, (s, g) => drawRock(s, g.cx, g.by, 8, 2), 'prop');
  tree('rock_b', 16, (s, g) => { drawRock(s, g.cx - 5, g.by + 1, 6, 5); drawRock(s, g.cx + 6, g.by - 1, 4.5, 8); }, 'prop');
  tree('grass_tall', 16, (s, g) => {
    for (let i = 0; i < 9; i++) {
      const x = g.cx - 10 + Math.floor(hash2(i, 1, 9) * 20);
      const h = 4 + Math.floor(hash2(i, 2, 9) * 6);
      const lean = hash2(i, 3, 9) > 0.5 ? 1 : -1;
      for (let k = 0; k < h; k++) s.put(x + Math.floor((k * lean) / 4), g.by + 2 - k, cell('grass', k > h - 3 ? 5 : k > 1 ? 4 : 2));
    }
  }, 'prop');
  tree('reeds', 30, (s, g) => {
    for (let i = 0; i < 7; i++) {
      const x = g.cx - 8 + i * 3 + (i % 2);
      const h = 14 + Math.floor(hash2(i, 1, 4) * 12);
      for (let k = 0; k < h; k++) s.put(x + Math.floor(k / 9) * (i % 2 ? 1 : -1), g.by + 2 - k, cell('grass', k < 3 ? 2 : 3 + (k % 3 === 0 ? 1 : 0)));
      s.rect(x + (i % 2 ? 1 : -1), g.by + 2 - h, 2, 3, cell('wood', 3));
    }
  }, 'prop');
  tree('lily_pads', 8, (s, g) => {
    for (const [dx, dy] of [[-8, -1], [4, 3], [10, -3]] as const) {
      for (let x = -3; x <= 3; x++) for (let y = -1; y <= 1; y++) if (x * x / 9 + y * y < 1.1) s.put(g.cx + dx + x, g.by + dy + y, cell('grass', 3 - (y > 0 ? 1 : 0)));
      s.put(g.cx + dx + 1, g.by + dy - 1, cell('blossom', 4));
    }
  }, 'prop');
  tree('lamp_post', 40, (s, g) => drawLamp(s, g.cx, g.by), 'prop');
  tree('bench', 20, (s, g) => drawBench(s, g.cx, g.by), 'prop');
  out.push(ellipseShadow('shadow_tree_s', 12, 6), ellipseShadow('shadow_tree_m', 17, 8), ellipseShadow('shadow_tree_l', 22, 10));
  return out;
}
