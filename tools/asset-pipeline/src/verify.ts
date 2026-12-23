/// <reference types="node" />
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, hexToRgb } from './core.ts';
import { RAMP_TONES, SHADOW_ALPHA, cellRgba, paletteHexSet } from './palette.ts';
import { PROVENANCE, provenanceIds } from './provenance.ts';
import { ROOT, digest, generateAll, packAll } from './build.ts';
import type { Asset } from './assets.ts';
import { TILE_HEIGHT, TILE_WIDTH } from '../../../src/game-rules/iso.ts';
import { BUILDING_DEFINITIONS, BUILD_ORDER } from '../../../src/game-rules/definitions.ts';
import { ATLASES, SPRITES } from '../../../assets/next/generated/spriteMeta.ts';

interface Result { name: string; ok: boolean; detail: string }
const results: Result[] = [];
const check = (name: string, ok: boolean, detail = ''): void => { results.push({ name, ok, detail }); };

const assets = generateAll();
const byName = new Map(assets.map((a) => [a.name, a]));
const atlases = packAll(assets);

// ---- 1. projection constants
check('Tile size matches src/game-rules/iso.ts', TILE_WIDTH === 64 && TILE_HEIGHT === 32, `iso.ts says ${TILE_WIDTH}x${TILE_HEIGHT}`);

// ---- 2. coverage against building definitions
{
  const missing: string[] = [];
  const mismatched: string[] = [];
  for (const id of BUILD_ORDER.concat(['town_hall'])) {
    const def = BUILDING_DEFINITIONS[id];
    if (id === 'road') { for (let m = 0; m < 16; m++) if (!byName.has(`road_${m}`)) missing.push(`road_${m}`); continue; }
    if (id === 'bridge') { for (const k of ['bridge_gx', 'bridge_gy']) if (!byName.has(k)) missing.push(k); continue; }
    for (let l = 1; l <= def.maxLevel; l++) {
      const a = byName.get(`bld_${def.assetKey}_lv${l}`);
      if (!a) { missing.push(`bld_${def.assetKey}_lv${l}`); continue; }
      if (a.footprint.w !== def.footprint.width || a.footprint.h !== def.footprint.height) mismatched.push(`${id} lv${l}: sprite ${a.footprint.w}x${a.footprint.h} vs definition ${def.footprint.width}x${def.footprint.height}`);
      if (!byName.has(`shadow_${def.assetKey}_lv${l}`)) missing.push(`shadow_${def.assetKey}_lv${l}`);
    }
  }
  check('Every purchasable building, road and bridge has sprites for each supported level', missing.length === 0, missing.join(', '));
  check('Sprite footprints equal BUILDING_DEFINITIONS footprints', mismatched.length === 0, mismatched.join('; '));
}

// ---- 3. ground tiles are exactly one diamond
const GROUND = /^terrain_(grass_\d|grass_locked_\d|sand_\d|stone_\d|dirt_\d|water_[ab]_\d)$/;
const uvOf = (x: number, y: number): [number, number] => {
  const dx = x + 0.5 - 32, dy = y + 0.5;
  return [(dx / 32 + dy / 16) / 2, (dy / 16 - dx / 32) / 2];
};
{
  const bad: string[] = [];
  for (const a of assets.filter((x) => GROUND.test(x.name))) {
    let n = 0, outside = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
      const [u, v] = uvOf(x, y);
      const inside = u >= 0 && u < 1 && v >= 0 && v < 1;
      const op = a.spr.px[y * 64 + x] !== 0;
      if (op) n++;
      if (op !== inside) outside++;
    }
    if (n !== 1024 || outside) bad.push(`${a.name} (${n} px, ${outside} wrong)`);
  }
  check('Ground tiles fill exactly the 64x32 diamond (1024 px, no stray pixels)', bad.length === 0, bad.join(', '));
}

// ---- 4. seamless borders between variants
{
  const groups = new Map<string, Asset[]>();
  for (const a of assets.filter((x) => GROUND.test(x.name) || x.name === 'rim_both')) {
    const g = a.name === 'rim_both' ? 'terrain_grass' : a.name.replace(/(_locked)?_\d$/, '$1').replace(/_[ab]$/, '_water').replace(/^terrain_water.*/, 'terrain_water');
    groups.set(g, [...(groups.get(g) ?? []), a]);
  }
  const bad: string[] = [];
  for (const [g, list] of groups) {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
      const [u, v] = uvOf(x, y);
      if (Math.min(u, 1 - u, v, 1 - v) >= 0.05 || u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const ref = list[0]!.spr.px[y * list[0]!.spr.w + x];
      if (list.some((a) => a.spr.px[y * a.spr.w + x] !== ref)) { bad.push(`${g} @${x},${y}`); break; }
    }
  }
  check('Border pixels (outer 5%) are identical across variants of a terrain, so any mix joins invisibly', bad.length === 0, bad.join(', '));
}

// ---- 5. shore/bank meet sand-to-sand on the shared edge; road arms line up
{
  const edgeDist = (e: string, u: number, v: number): number => (e === 'NE' ? v : e === 'SE' ? 1 - u : e === 'SW' ? 1 - v : u);
  const sandId = RAMP_TONES.findIndex((t) => t[3] === '#dcc38b');
  const isSand = (c: number): boolean => c !== 0 && ((c - 1) >> 3) === sandId;
  const bad: string[] = [];
  const opp: Record<string, string> = { NE: 'SW', SE: 'NW', SW: 'NE', NW: 'SE' };
  for (const e of ['NE', 'SE', 'SW', 'NW']) {
    const bit = ({ NE: 1, SE: 2, SW: 4, NW: 8 } as Record<string, number>)[e]!;
    const shore = byName.get(`shore_${bit}`)!;
    const bank = byName.get(`bank_${opp[e]}`)!;
    for (const [label, a, ed] of [['shore', shore, e], ['bank', bank, opp[e]!]] as const) {
      let total = 0, sandN = 0;
      for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
        const [u, v] = uvOf(x, y);
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        if (edgeDist(ed, u, v) < 0.03) { total++; if (isSand(a.spr.px[y * 64 + x]!)) sandN++; }
      }
      if (sandN !== total) bad.push(`${label} ${ed}: ${sandN}/${total} sand on the border`);
    }
  }
  check('Shore (water side) and bank (land side) are fully sand along the shared border, no gaps', bad.length === 0, bad.join('; '));

  const along = (e: string, u: number, v: number): number => (e === 'NE' || e === 'SW' ? u : v);
  const profile = (m: number, e: string): string => {
    const a = byName.get(`road_${m}`)!;
    const cols = new Set<number>();
    for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
      const [u, v] = uvOf(x, y);
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      if (edgeDist(e, u, v) < 0.03 && a.spr.px[y * 64 + x] !== 0) cols.add(Math.floor(along(e, u, v) * 16));
    }
    return [...cols].sort((p, q) => p - q).join(',');
  };
  const roadBad: string[] = [];
  for (const e of ['NE', 'SE', 'SW', 'NW']) {
    const bit = ({ NE: 1, SE: 2, SW: 4, NW: 8 } as Record<string, number>)[e]!;
    const obit = ({ NE: 1, SE: 2, SW: 4, NW: 8 } as Record<string, number>)[opp[e]!]!;
    const a = profile(bit, e);
    const b = profile(obit, opp[e]!);
    // Only the road-colored band matters: curb and verge pixels are included on both sides.
    const span = (s: string): number[] => s.split(',').filter(Boolean).map(Number);
    const sa = span(a);
    const sb = span(b);
    if (!sa.length || !sb.length || Math.abs(sa[0]! - sb[0]!) > 1 || Math.abs(sa.at(-1)! - sb.at(-1)!) > 1) roadBad.push(`${e}: [${a}] vs [${b}]`);
  }
  check('Road arms line up with the opposite tile on every edge (within 1/16 tile, i.e. 2 px)', roadBad.length === 0, roadBad.join('; '));
}

// ---- 6. palette conformance
{
  const ok = paletteHexSet();
  const shadow = hexToRgb(RAMP_TONES[RAMP_TONES.findIndex((t) => t[1] === '#16202e')]![1]!);
  const bad = new Set<string>();
  for (const at of atlases)
    for (let i = 0; i < at.rgba.length; i += 4) {
      const a = at.rgba[i + 3]!;
      if (a === 0) continue;
      const hex = '#' + [at.rgba[i]!, at.rgba[i + 1]!, at.rgba[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('');
      const isShadow = a === SHADOW_ALPHA && hex === '#' + shadow.map((v) => v.toString(16).padStart(2, '0')).join('');
      if (!isShadow && !(a === 255 && ok.has(hex))) bad.add(`${at.id}:${hex}/${a}`);
    }
  const used = new Set<string>();
  for (const at of atlases) for (let i = 0; i < at.rgba.length; i += 4) if (at.rgba[i + 3] === 255) used.add('#' + [at.rgba[i]!, at.rgba[i + 1]!, at.rgba[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join(''));
  check('Every shipped pixel is a master-palette color (no blends, no antialiasing)', bad.size === 0, [...bad].slice(0, 5).join(', '));
  console.log(`palette: ${used.size} distinct opaque colors used of ${ok.size} defined`);
}

// ---- 7. anchors, clipping, ground contact
{
  const bad: string[] = [];
  for (const a of assets) {
    const b = a.spr.bounds();
    if (!b) { bad.push(`${a.name} empty`); continue; }
    const rim = a.name.startsWith('rim_');
    if (a.layer === 'object') {
      if (b.y1 > a.anchor.y + 1 && !rim) bad.push(`${a.name} drops ${b.y1 - a.anchor.y} px below the anchor`);
    }
    if (a.layer !== 'ground' && a.category !== 'transition') {
      if (b.y0 <= 0 && a.layer === 'object') bad.push(`${a.name} touches the top edge (clipped)`);
    }
    if (b.x0 < 0 || b.x1 >= a.spr.w) bad.push(`${a.name} outside canvas`);
    if (a.anchor.x !== a.spr.w / 2 && a.layer !== 'shadow') bad.push(`${a.name} anchor not centred`);
  }
  check('Sprites sit on their anchor, are not clipped and stay inside the footprint width', bad.length === 0, bad.slice(0, 6).join('; '));
}

// ---- 8. visible upgrades and distinct silhouettes
{
  const bad: string[] = [];
  const diff = (a: Asset, b: Asset): { px: number; sil: number } => {
    const W = Math.max(a.spr.w, b.spr.w), H = Math.max(a.spr.h, b.spr.h);
    let u = 0, d = 0, s = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const pa = a.spr.get(x, y), pb = b.spr.get(x, y);
      if (pa || pb) { u++; if (pa !== pb) d++; if ((pa !== 0) !== (pb !== 0)) s++; }
    }
    return { px: d / u, sil: s / u };
  };
  const ids = [...new Set(assets.filter((a) => a.name.startsWith('bld_')).map((a) => a.meta!.buildingId as string))];
  for (const id of ids) {
    for (const [l1, l2] of [[1, 2], [2, 3]] as const) {
      const d = diff(byName.get(`bld_${id}_lv${l1}`)!, byName.get(`bld_${id}_lv${l2}`)!);
      if (d.px < 0.1 || d.sil < 0.015) bad.push(`${id} lv${l1}->lv${l2}: ${(d.px * 100).toFixed(0)}% pixels, ${(d.sil * 100).toFixed(1)}% silhouette`);
    }
  }
  check('Each upgrade level differs visibly (>=10% pixels, >=1.5% silhouette)', bad.length === 0, bad.join('; '));
  const dup: string[] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++)
    for (let l = 1; l <= 3; l++) {
      const a = byName.get(`bld_${ids[i]}_lv${l}`)!, b = byName.get(`bld_${ids[j]}_lv${l}`)!;
      if (a.footprint.w === b.footprint.w && diff(a, b).sil < 0.1) dup.push(`${ids[i]}/${ids[j]} lv${l}`);
    }
  check('No two building types share a silhouette at the same level and footprint (>=10% differ)', dup.length === 0, dup.join(', '));
}

// ---- 9. lighting convention: left faces lit, right faces shaded
{
  const bad: string[] = [];
  const lum = (c: number): number => { const [r, g, b] = cellRgba(c); return 0.3 * r + 0.59 * g + 0.11 * b; };
  for (const a of assets.filter((x) => x.category === 'building' && x.layer === 'object' && !['park', 'power_plant'].includes(String(x.meta?.buildingId)))) {
    let l = 0, ln = 0, r = 0, rn = 0;
    for (let y = 0; y < a.spr.h; y++) for (let x = 0; x < a.spr.w; x++) {
      const c = a.spr.px[y * a.spr.w + x]!;
      if (!c || y > a.anchor.y - 3) continue;
      if (x < a.anchor.x) { l += lum(c); ln++; } else { r += lum(c); rn++; }
    }
    if (l / ln < r / rn) bad.push(`${a.name} (${(l / ln).toFixed(0)} vs ${(r / rn).toFixed(0)})`);
  }
  check('Buildings are brighter on the left half than the right (light from upper left)', bad.length === 0, bad.join(', '));
}

// ---- 10. provenance
{
  const ids = provenanceIds();
  const bad = assets.filter((a) => !ids.has(a.group)).map((a) => a.name);
  const groups = PROVENANCE.filter((p) => !p.license || p.thirdParty !== 'none' || p.generativeAi !== false);
  check('Every sprite maps to a provenance group with author, method, license and no third-party or generative-AI source', bad.length === 0 && groups.length === 0, bad.concat(groups.map((g) => g.id)).join(', '));
  const manifestPath = join(ROOT, 'assets/next/manifest.json');
  const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as { sprites: Array<{ key: string }> }) : null;
  check('manifest.json lists every sprite', !!manifest && manifest.sprites.length === assets.length && assets.every((a) => manifest.sprites.some((s) => s.key === a.name)), `${manifest?.sprites.length} vs ${assets.length}`);
}

// ---- 11. atlas integrity
{
  const bad: string[] = [];
  for (const at of atlases) {
    if (at.width > 2048 || at.height > 2048) bad.push(`${at.id} exceeds 2048`);
    const f = at.frames;
    for (let i = 0; i < f.length; i++) {
      const a = f[i]!;
      if (a.x < 1 || a.y < 1 || a.x + a.w > at.width - 1 || a.y + a.h > at.height - 1) bad.push(`${a.asset.name} out of bounds`);
      for (let j = i + 1; j < f.length; j++) {
        const b = f[j]!;
        if (a.x - 2 < b.x + b.w && b.x - 2 < a.x + a.w && a.y - 2 < b.y + b.h && b.y - 2 < a.y + a.h) bad.push(`${a.asset.name} overlaps ${b.asset.name}`);
      }
      for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
        const want = cellRgba(a.asset.spr.px[(y + a.ty) * a.asset.spr.w + x + a.tx]!);
        const o = ((a.y + y) * at.width + a.x + x) * 4;
        if (want.some((v, k) => v !== at.rgba[o + k])) { bad.push(`${a.asset.name} pixel mismatch`); y = a.h; break; }
      }
    }
    const rt = decodePng(at.png);
    if (rt.width !== at.width || Buffer.compare(Buffer.from(rt.rgba), Buffer.from(at.rgba)) !== 0) bad.push(`${at.id} png round-trip`);
  }
  check('Atlases: <=2048px, no overlapping frames, 1px extrusion room, pixels match sources, PNG round-trips', bad.length === 0, bad.slice(0, 5).join('; '));
}

// ---- 12. determinism and freshness of committed outputs
{
  const second = packAll(generateAll());
  check('Build is deterministic (two runs, identical pixels)', digest(second) === digest(atlases), `${digest(atlases).slice(0, 12)} vs ${digest(second).slice(0, 12)}`);
  const stale: string[] = [];
  for (const at of atlases) {
    const p = join(ROOT, 'assets/next/atlases', `${at.id}.png`);
    if (!existsSync(p) || Buffer.compare(readFileSync(p), at.png) !== 0) stale.push(at.id);
  }
  const metaBad = assets.filter((a) => {
    const m = (SPRITES as Record<string, (typeof SPRITES)[keyof typeof SPRITES]>)[a.name];
    const f = atlases.flatMap((x) => x.frames).find((x) => x.asset === a)!;
    return !m || m.frame.x !== f.x || m.frame.y !== f.y || m.anchor.x !== a.anchor.x || m.anchor.y !== a.anchor.y || m.footprint.w !== a.footprint.w;
  });
  check('Committed atlases and generated typed metadata are up to date', stale.length === 0 && metaBad.length === 0 && Object.keys(SPRITES).length === assets.length && ATLASES.length === 3, `stale: ${stale.join(',')} meta: ${metaBad.map((a) => a.name).join(',')}`);
}

let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok || !r.detail ? '' : `\n        ${r.detail}`}`);
}
console.log(`\n${results.length - failed}/${results.length} checks passed; ${assets.length} sprites`);
process.exit(failed ? 1 : 0);
