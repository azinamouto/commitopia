import { cell } from '../palette.ts';
import { IsoCanvas, type FaceFn } from '../sprite.ts';
import { solid, wallFn } from '../materials.ts';
import type { Asset } from '../assets.ts';

const across = (axis: 'u' | 'v'): FaceFn => ({ sx, sy }) => {
  const k = Math.floor(axis === 'u' ? sx : sy);
  if (k % 4 === 0) return cell('wood', 2);
  return cell('wood', 3 + (((k >> 2) * 7 + (axis === 'u' ? Math.floor(sy / 5) : Math.floor(sx / 5))) % 5 === 0 ? 1 : 0));
};

/** Wooden plank bridge on a water tile. `axis` is the direction of travel: 'u' links NW and SE, 'v' links NE and SW. */
function bridge(axis: 'u' | 'v'): Asset {
  const cv = new IsoCanvas(1, 1, 28);
  const wood = { ramp: 'wood' as const, pattern: 'plank' as const };
  const z0 = 1;
  const z1 = 5;
  const [lo, hi] = [0.2, 0.8];
  const box = (u0: number, v0: number, u1: number, v1: number, a: number, b: number, top: FaceFn): void => {
    cv.face({ o: [u0, v1, a], a: [u1 - u0, 0, 0], b: [0, 0, b - a], fn: wallFn({ ...wood, tone: 4 }) });
    cv.face({ o: [u1, v1, a], a: [0, -(v1 - v0), 0], b: [0, 0, b - a], fn: wallFn({ ...wood, tone: 2 }) });
    cv.face({ o: [u0, v0, b], a: [u1 - u0, 0, 0], b: [0, v1 - v0, 0], fn: top, rim: true });
  };
  const post = (u: number, v: number): void => box(u - 0.03, v - 0.03, u + 0.03, v + 0.03, z1, z1 + 9, solid('wood', 5));
  // Shadow on the water under the deck.
  cv.face({ o: axis === 'u' ? [0, lo + 0.06, 0] : [lo + 0.06, 0, 0], a: axis === 'u' ? [1, 0, 0] : [hi - lo, 0, 0], b: axis === 'u' ? [0, hi - lo, 0] : [0, 1, 0], fn: solid('shadow', 3), ground: true });
  const rail = (side: 'back' | 'front'): void => {
    const c = side === 'back' ? lo : hi;
    for (const t of [0.06, 0.5, 0.94]) axis === 'u' ? post(t, c) : post(c, t);
    if (axis === 'u') box(0.02, c - 0.015, 0.98, c + 0.015, z1 + 6, z1 + 8, solid('wood', 4));
    else box(c - 0.015, 0.02, c + 0.015, 0.98, z1 + 6, z1 + 8, solid('wood', 4));
  };
  rail('back');
  if (axis === 'u') box(0, lo, 1, hi, z0, z1, across('u'));
  else box(lo, 0, hi, 1, z0, z1, across('v'));
  rail('front');
  // Lantern on the near post.
  const spr = cv.finish();
  if (axis === 'u') { const [x, y] = cv.p(0.94, hi, z1 + 9); spr.rect(Math.round(x) - 1, Math.round(y) - 3, 3, 3, cell('glow', 4)); }
  return {
    name: `bridge_${axis === 'u' ? 'gx' : 'gy'}`, atlas: 'terrain', category: 'infrastructure', layer: 'object', spr,
    anchor: { ...cv.anchor }, footprint: { w: 1, h: 1 }, group: 'infrastructure', meta: { connects: axis === 'u' ? 'NW-SE' : 'NE-SW', mask: axis === 'u' ? 10 : 5 },
  };
}

export function generateInfrastructure(): Asset[] {
  return [bridge('u'), bridge('v')];
}
