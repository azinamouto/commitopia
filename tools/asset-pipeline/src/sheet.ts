import { encodePng, hexToRgb } from './core.ts';
import { cellRgba } from './palette.ts';
import type { Asset } from './assets.ts';

export interface SheetOpts {
  cols: number;
  scale: number;
  bg: string;
  /** Optional tile drawn under every asset (anchored identically), e.g. grass under overlays. */
  under?: Asset;
  /** Draw a 1px marker at each anchor to make anchor errors visible. */
  anchors?: boolean;
  /** Cell size in unscaled pixels; derived from the assets when omitted. */
  cellW?: number;
  cellH?: number;
}

/** Contact sheet for documentation and review. Each sprite is drawn untrimmed with its anchor on a shared baseline. */
export function renderSheet(assets: Asset[], o: SheetOpts): { png: Buffer; width: number; height: number } {
  const cw = o.cellW ?? Math.max(...assets.map((a) => a.spr.w)) + 8;
  const left = Math.max(...assets.map((a) => a.anchor.x));
  const above = Math.max(...assets.map((a) => a.anchor.y));
  const below = Math.max(...assets.map((a) => a.spr.h - a.anchor.y));
  const ch = o.cellH ?? above + below + 8;
  const rows = Math.ceil(assets.length / o.cols);
  const W = cw * o.cols * o.scale;
  const H = ch * rows * o.scale;
  const rgba = new Uint8Array(W * H * 4);
  const [br, bg, bb] = hexToRgb(o.bg);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = br; rgba[i * 4 + 1] = bg; rgba[i * 4 + 2] = bb; rgba[i * 4 + 3] = 255; }
  const plot = (x: number, y: number, r: number, g: number, b: number, a: number): void => {
    for (let dy = 0; dy < o.scale; dy++)
      for (let dx = 0; dx < o.scale; dx++) {
        const X = x * o.scale + dx;
        const Y = y * o.scale + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const k = (Y * W + X) * 4;
        const al = a / 255;
        rgba[k] = Math.round(rgba[k]! * (1 - al) + r * al);
        rgba[k + 1] = Math.round(rgba[k + 1]! * (1 - al) + g * al);
        rgba[k + 2] = Math.round(rgba[k + 2]! * (1 - al) + b * al);
      }
  };
  const draw = (a: Asset, ax: number, ay: number): void => {
    for (let y = 0; y < a.spr.h; y++)
      for (let x = 0; x < a.spr.w; x++) {
        const c = a.spr.px[y * a.spr.w + x]!;
        if (c === 0) continue;
        const [r, g, b, al] = cellRgba(c);
        plot(ax + x - a.anchor.x, ay + y - a.anchor.y, r, g, b, al);
      }
  };
  assets.forEach((a, i) => {
    const col = i % o.cols;
    const row = Math.floor(i / o.cols);
    const ax = col * cw + Math.max(left, Math.floor(cw / 2)) ;
    const ay = row * ch + above + 4;
    if (o.under) draw(o.under, ax, ay);
    draw(a, ax, ay);
    if (o.anchors) plot(ax, ay, 255, 0, 255, 255);
  });
  return { png: encodePng(W, H, rgba), width: W, height: H };
}
