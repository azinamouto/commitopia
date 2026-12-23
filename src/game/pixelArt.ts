import type Phaser from 'phaser';
import type { BuildingId } from '../contracts';

/**
 * Procedural true-isometric pixel-art texture generator.
 * Base tile diamond: 64 × 32 px (2:1 isometric projection).
 * Every building sprite is authored with sunlit left faces, shaded right faces,
 * crisp dark outlines, and distinct Level 1 / 2 / 3 architectural silhouettes.
 */

const W = 64;
const H = 32;
const HW = 32;
const HH = 16;

interface IsoBoxOpts {
  cx: number;
  baseY: number;
  rx: number; // grid width in tile fractions (1 = full tile)
  ry: number; // grid depth in tile fractions
  h: number;  // vertical height in pixels
  topColor: string;
  leftColor: string;
  rightColor: string;
  outline?: string;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

function px(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawPoly(
  ctx: CanvasRenderingContext2D,
  pts: Array<[number, number]>,
  fill: string,
  stroke?: string,
) {
  ctx.beginPath();
  ctx.moveTo(Math.round(pts[0][0]) + 0.5, Math.round(pts[0][1]) + 0.5);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(Math.round(pts[i][0]) + 0.5, Math.round(pts[i][1]) + 0.5);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/**
 * Draws an isometric diamond base centered at (cx, cy).
 */
function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fill: string,
  stroke?: string,
) {
  const top: [number, number] = [cx + (rx - ry) * 0, cy - (rx + ry) * HH * 0.5];
  // Compute diamond from bottom corner (cx, cy + (rx+ry)*HH/2)
  const ox = (rx - ry) * HW * 0.5;
  const bot: [number, number] = [cx + ox, cy + (rx + ry) * HH * 0.5];
  const left: [number, number] = [cx - ry * HW * 0.5 - rx * HW * 0.5 + ox, cy + (ry - rx) * HH * 0.5];
  void top;
  void bot;
  void left;
  // Standard unit-centered diamond using footprint (rx, ry) anchored at its bottom corner (cx, cy)
  const pBot: [number, number] = [cx, cy];
  const pLeft: [number, number] = [cx - ry * HW, cy - ry * HH];
  const pRight: [number, number] = [cx + rx * HW, cy - rx * HH];
  const pTop: [number, number] = [cx + (rx - ry) * HW, cy - (rx + ry) * HH];
  drawPoly(ctx, [pTop, pRight, pBot, pLeft], fill, stroke);
}

/**
 * Draws an extruded isometric rectangular prism anchored at the bottom corner of its footprint.
 * In screen space: +rx goes up-right (+HW, -HH), +ry goes up-left (-HW, -HH).
 */
function drawIsoBox(ctx: CanvasRenderingContext2D, o: IsoBoxOpts) {
  const out = o.outline ?? '#241c15';
  const bx = o.cx;
  const by = o.baseY;
  const pBot: [number, number] = [bx, by];
  const pLeft: [number, number] = [bx - o.ry * HW, by - o.ry * HH];
  const pRight: [number, number] = [bx + o.rx * HW, by - o.rx * HH];
  const pTop: [number, number] = [bx + (o.rx - o.ry) * HW, by - (o.rx + o.ry) * HH];

  // Top face
  drawPoly(
    ctx,
    [
      [pTop[0], pTop[1] - o.h],
      [pRight[0], pRight[1] - o.h],
      [pBot[0], pBot[1] - o.h],
      [pLeft[0], pLeft[1] - o.h],
    ],
    o.topColor,
    out,
  );
  // Left face (sunlit)
  drawPoly(
    ctx,
    [
      [pLeft[0], pLeft[1] - o.h],
      [pBot[0], pBot[1] - o.h],
      pBot,
      pLeft,
    ],
    o.leftColor,
    out,
  );
  // Right face (shaded)
  drawPoly(
    ctx,
    [
      [pBot[0], pBot[1] - o.h],
      [pRight[0], pRight[1] - o.h],
      pRight,
      pBot,
    ],
    o.rightColor,
    out,
  );
}

/**
 * Draws a gabled pitched isometric roof atop an IsoBox.
 */
function drawGableRoof(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topBaseY: number,
  rx: number,
  ry: number,
  peakH: number,
  litSlope: string,
  shadeSlope: string,
  gableColor: string,
  outline = '#241c15',
) {
  const pBot: [number, number] = [cx, topBaseY];
  const pLeft: [number, number] = [cx - ry * HW, topBaseY - ry * HH];
  const pRight: [number, number] = [cx + rx * HW, topBaseY - rx * HH];
  const pTop: [number, number] = [cx + (rx - ry) * HW, topBaseY - (rx + ry) * HH];

  // Ridge runs parallel to rx axis (from mid(pLeft,pBot) to mid(pTop,pRight))? Actually
  // running ridge along ry gives dramatic sunlit left slope and shaded right gable.
  const ridgeFront: [number, number] = [
    (pBot[0] + pRight[0]) / 2,
    (pBot[1] + pRight[1]) / 2 - peakH,
  ];
  const ridgeBack: [number, number] = [
    (pLeft[0] + pTop[0]) / 2,
    (pLeft[1] + pTop[1]) / 2 - peakH,
  ];

  // Back/right slope
  drawPoly(ctx, [ridgeBack, pTop, pRight, ridgeFront], shadeSlope, outline);
  // Front-left sunlit slope
  drawPoly(ctx, [pLeft, ridgeBack, ridgeFront, pBot], litSlope, outline);
  // Gable triangle on right-facing front wall
  drawPoly(ctx, [pBot, ridgeFront, pRight], gableColor, outline);
}

/**
 * Draws a hip/pyramid roof atop an IsoBox.
 */
function drawPyramidRoof(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topBaseY: number,
  rx: number,
  ry: number,
  peakH: number,
  litSlope: string,
  shadeSlope: string,
  outline = '#241c15',
) {
  const pBot: [number, number] = [cx, topBaseY];
  const pLeft: [number, number] = [cx - ry * HW, topBaseY - ry * HH];
  const pRight: [number, number] = [cx + rx * HW, topBaseY - rx * HH];
  const pTop: [number, number] = [cx + (rx - ry) * HW, topBaseY - (rx + ry) * HH];
  const apex: [number, number] = [
    (pLeft[0] + pRight[0]) / 2,
    (pTop[1] + pBot[1]) / 2 - peakH,
  ];
  drawPoly(ctx, [pLeft, pTop, apex], shadeSlope, outline);
  drawPoly(ctx, [pTop, pRight, apex], shadeSlope, outline);
  drawPoly(ctx, [pLeft, apex, pBot], litSlope, outline);
  drawPoly(ctx, [pBot, apex, pRight], litSlope, outline);
}

function drawIsoWindow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  side: 'left' | 'right',
  glass = '#7bd3ea',
  frame = '#2e241b',
) {
  const dy = side === 'left' ? h * 0.4 : -h * 0.4;
  drawPoly(
    ctx,
    [
      [x, y],
      [x + w, y + (side === 'left' ? w * 0.5 : -w * 0.5)],
      [x + w, y + h + (side === 'left' ? w * 0.5 : -w * 0.5)],
      [x, y + h],
    ],
    frame,
  );
  void dy;
  drawPoly(
    ctx,
    [
      [x + 1, y + 1],
      [x + w - 1, y + 1 + (side === 'left' ? (w - 2) * 0.5 : -(w - 2) * 0.5)],
      [x + w - 1, y + h - 1 + (side === 'left' ? (w - 2) * 0.5 : -(w - 2) * 0.5)],
      [x + 1, y + h - 1],
    ],
    glass,
  );
}

function makeTerrainTile(
  top: string,
  leftRim: string,
  rightRim: string,
  specks: Array<{ x: number; y: number; c: string; w?: number; h?: number }>,
  slabH = 14,
): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(W, H + slabH);
  // Top diamond
  drawPoly(ctx, [[HW, 0], [W - 1, HH], [HW, H - 1], [1, HH]], top);
  // Left earth/cliff rim
  drawPoly(ctx, [[1, HH], [HW, H - 1], [HW, H - 1 + slabH], [1, HH + slabH]], leftRim);
  // Right shaded cliff rim
  drawPoly(ctx, [[HW, H - 1], [W - 1, HH], [W - 1, HH + slabH], [HW, H - 1 + slabH]], rightRim);
  // Crisp sunlit top edge lip
  ctx.strokeStyle = 'rgba(255,255,235,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(2, HH);
  ctx.lineTo(HW, 1);
  ctx.lineTo(W - 2, HH);
  ctx.stroke();

  for (const s of specks) {
    px(ctx, s.x, s.y, s.w ?? 2, s.h ?? 1, s.c);
  }
  return c;
}

function makeWaterTile(phase: 0 | 1): HTMLCanvasElement {
  const slabH = 14;
  const [c, ctx] = makeCanvas(W, H + slabH);
  drawPoly(ctx, [[HW, 0], [W - 1, HH], [HW, H - 1], [1, HH]], phase === 0 ? '#3f8eb3' : '#3a86ab');
  drawPoly(ctx, [[1, HH], [HW, H - 1], [HW, H - 1 + slabH], [1, HH + slabH]], '#2a6280');
  drawPoly(ctx, [[HW, H - 1], [W - 1, HH], [W - 1, HH + slabH], [HW, H - 1 + slabH]], '#214d66');

  // Subtle pixel wave ripples
  const off = phase === 0 ? 0 : 4;
  px(ctx, 18 + off, 14, 7, 1, '#79c8e3');
  px(ctx, 33 - off, 19, 9, 1, '#9cd9ec');
  px(ctx, 25 + off, 10, 5, 1, '#6bb8d6');
  px(ctx, 38 - off, 13, 4, 1, '#9cd9ec');
  // Bank undercut shimmer
  px(ctx, 12, 17, 6, 1, '#2c6f8e');
  px(ctx, 44, 16, 6, 1, '#2c6f8e');
  return c;
}

function makeRoadTile(mask: number): HTMLCanvasElement {
  // mask bits: 1 = N (-y), 2 = E (+x), 4 = S (+y), 8 = W (-x)
  const [c, ctx] = makeCanvas(W, H);
  // Subtle sidewalk grass-hugging curb base
  drawPoly(ctx, [[HW, 1], [W - 2, HH], [HW, H - 1], [2, HH]], 'rgba(72, 62, 50, 0.22)');

  const drawArm = (toX: number, toY: number, width: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(HW, HH);
    ctx.lineTo(toX, toY);
    ctx.stroke();
  };

  // Edge midpoints in isometric diamond
  const n: [number, number] = [HW + 16, HH - 8]; // -y goes up-right
  const e: [number, number] = [HW + 16, HH + 8]; // +x goes down-right
  const s: [number, number] = [HW - 16, HH + 8]; // +y goes down-left
  const w: [number, number] = [HW - 16, HH - 8]; // -x goes up-left

  const arms: Array<[number, [number, number]]> = [
    [1, n],
    [2, e],
    [4, s],
    [8, w],
  ];

  // Curb outline
  px(ctx, HW - 10, HH - 5, 20, 10, '#6e6253');
  for (const [bit, pt] of arms) {
    if (mask & bit) drawArm(pt[0], pt[1], 13, '#6e6253');
  }
  // Stone fill
  px(ctx, HW - 8, HH - 4, 16, 8, '#c7b89c');
  for (const [bit, pt] of arms) {
    if (mask & bit) drawArm(pt[0], pt[1], 9, '#c7b89c');
  }
  // Warm cobble texture flecks
  px(ctx, HW - 5, HH - 2, 3, 2, '#d9ccb2');
  px(ctx, HW + 2, HH - 1, 3, 2, '#b3a386');
  px(ctx, HW - 1, HH + 1, 4, 1, '#a6967a');
  px(ctx, HW - 4, HH + 1, 2, 1, '#d9ccb2');
  if (mask & 1) px(ctx, HW + 8, HH - 5, 3, 2, '#b3a386');
  if (mask & 2) px(ctx, HW + 8, HH + 3, 3, 2, '#d9ccb2');
  if (mask & 4) px(ctx, HW - 11, HH + 3, 3, 2, '#b3a386');
  if (mask & 8) px(ctx, HW - 11, HH - 5, 3, 2, '#d9ccb2');

  return c;
}

function makeBridgeTile(): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(W, H + 16);
  // Support pilings directly beneath the deck anchored into the river
  px(ctx, 18, 19, 3, 9, '#5e4028');
  px(ctx, 30, 25, 3, 8, '#47301e');
  px(ctx, 42, 23, 3, 8, '#533822');

  // Wooden deck aligned along X axis (flush with connected stone roads)
  drawPoly(ctx, [[10, 15], [26, 7], [54, 21], [38, 29]], '#a67144', '#2e1d10');
  // Deck planks
  for (let i = 0; i < 7; i++) {
    const t = i / 7;
    const x1 = 12 + t * 26;
    const y1 = 16 + t * 13;
    ctx.strokeStyle = i % 2 === 0 ? '#784e2b' : '#bd8754';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + 14, y1 - 7);
    ctx.stroke();
  }
  // Side wooden railings
  drawPoly(ctx, [[10, 11], [38, 25], [38, 29], [10, 15]], '#c9935d', '#3a2413');
  drawPoly(ctx, [[26, 3], [54, 17], [54, 21], [26, 7]], '#875933', '#3a2413');
  // Rail posts
  px(ctx, 11, 9, 2, 6, '#6e4524');
  px(ctx, 24, 15, 2, 6, '#6e4524');
  px(ctx, 36, 22, 2, 6, '#6e4524');
  px(ctx, 27, 2, 2, 6, '#59371c');
  px(ctx, 40, 8, 2, 6, '#59371c');
  px(ctx, 52, 14, 2, 6, '#59371c');
  return c;
}

function makeDecorSprite(kind: string): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(64, 64);
  const cx = 32;
  const by = 48;

  if (kind === 'tree_oak') {
    // Ground shadow
    ctx.fillStyle = 'rgba(20,30,15,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx + 2, by, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Trunk
    px(ctx, cx - 2, by - 14, 5, 14, '#6e472b');
    px(ctx, cx + 1, by - 14, 2, 14, '#4d301c');
    // Layered pixel oak canopy
    px(ctx, cx - 10, by - 26, 20, 12, '#3d7231');
    px(ctx, cx - 12, by - 23, 24, 8, '#4f8c3d');
    px(ctx, cx - 8, by - 32, 16, 10, '#62a648');
    px(ctx, cx - 5, by - 34, 10, 6, '#7dc25b');
    px(ctx, cx - 9, by - 28, 5, 4, '#7dc25b');
    px(ctx, cx + 4, by - 20, 6, 6, '#2f5925');
    return c;
  }

  if (kind === 'tree_pine') {
    ctx.fillStyle = 'rgba(20,30,15,0.28)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, by, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    px(ctx, cx - 2, by - 10, 4, 10, '#5d3b22');
    // Tiered conifer triangles
    drawPoly(ctx, [[cx, by - 26], [cx + 11, by - 8], [cx - 11, by - 8]], '#2d5c40', '#1c3b28');
    drawPoly(ctx, [[cx, by - 34], [cx + 9, by - 18], [cx - 9, by - 18]], '#3b7552', '#1c3b28');
    drawPoly(ctx, [[cx, by - 40], [cx + 6, by - 26], [cx - 6, by - 26]], '#4f9668', '#1c3b28');
    px(ctx, cx - 3, by - 32, 2, 3, '#69b581');
    px(ctx, cx - 5, by - 21, 3, 2, '#5da874');
    return c;
  }

  if (kind === 'bush') {
    px(ctx, cx - 7, by - 6, 14, 6, '#39692d');
    px(ctx, cx - 5, by - 9, 10, 5, '#54913f');
    px(ctx, cx - 4, by - 8, 4, 2, '#78b85a');
    px(ctx, cx + 2, by - 5, 2, 2, '#d9564e');
    px(ctx, cx - 2, by - 6, 2, 1, '#f2c14e');
    return c;
  }

  if (kind === 'flowers') {
    const spots = [
      [-6, -4, '#f2c14e'],
      [-2, -7, '#ffffff'],
      [4, -5, '#e87d6d'],
      [7, -2, '#f2c14e'],
      [-8, -1, '#9fd9e8'],
      [1, -2, '#f2c14e'],
    ] as const;
    for (const [dx, dy, col] of spots) {
      px(ctx, cx + dx, by + dy, 2, 2, col);
      px(ctx, cx + dx, by + dy + 2, 1, 2, '#437a31');
    }
    return c;
  }

  // rock
  drawPoly(ctx, [[cx - 7, by], [cx - 5, by - 7], [cx + 2, by - 9], [cx + 8, by - 3], [cx + 6, by]], '#8c8982', '#3e3c38');
  drawPoly(ctx, [[cx - 5, by - 7], [cx + 2, by - 9], [cx + 1, by - 3], [cx - 3, by - 2]], '#b5b1a8');
  return c;
}

function makeCitizenSprite(shirtColor: string, hairColor: string, frame: 0 | 1): HTMLCanvasElement {
  const [c, ctx] = makeCanvas(16, 24);
  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(8, 21, 4, 2, 0, 0, Math.PI * 2);
  ctx.fill();
  // Legs (animated walk step)
  const lOff = frame === 0 ? 0 : 1;
  const rOff = frame === 0 ? 1 : 0;
  px(ctx, 6, 16 + lOff, 2, 4, '#2f394a');
  px(ctx, 9, 16 + rOff, 2, 4, '#242b38');
  // Torso
  px(ctx, 5, 11, 6, 6, shirtColor);
  px(ctx, 5, 11, 1, 6, 'rgba(255,255,255,0.2)');
  // Head & hair
  px(ctx, 5, 5, 6, 6, '#f0c8a0');
  px(ctx, 5, 4, 6, 3, hairColor);
  px(ctx, 6, 8, 1, 1, '#261e1a');
  px(ctx, 9, 8, 1, 1, '#261e1a');
  return c;
}

function makeBuildingCanvas(id: BuildingId, level: number): HTMLCanvasElement {
  const is2x2 = ['town_hall', 'apartment', 'studio', 'research_lab', 'tech_hq', 'community_center'].includes(id);
  const cw = is2x2 ? 128 : 80;
  const ch = is2x2 ? 128 : 96;
  const cx = is2x2 ? 64 : 40;
  const baseY = is2x2 ? 112 : 80;
  const [c, ctx] = makeCanvas(cw, ch);

  // Subtle footprint shadow
  drawDiamond(ctx, cx, baseY + 1, is2x2 ? 1.98 : 0.98, is2x2 ? 1.98 : 0.98, 'rgba(20,24,18,0.22)');

  if (id === 'town_hall') {
    const bodyH = 26 + (level - 1) * 10;
    // Stone base plinth
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.85,
      ry: 1.85,
      h: 6,
      topColor: '#dcd2be',
      leftColor: '#b5a892',
      rightColor: '#8f8370',
    });
    // Main cream civic hall
    drawIsoBox(ctx, {
      cx,
      baseY: baseY - 6,
      rx: 1.55,
      ry: 1.55,
      h: bodyH,
      topColor: '#efe5cf',
      leftColor: '#eadcc0',
      rightColor: '#c9b796',
    });
    // Timber / stone accent columns on left wall
    drawIsoWindow(ctx, cx - 32, baseY - 6 - bodyH + 8, 8, 11, 'left', level >= 2 ? '#ffe394' : '#7ac9e8');
    drawIsoWindow(ctx, cx - 18, baseY - 6 - bodyH + 15, 8, 11, 'left', level >= 2 ? '#ffe394' : '#7ac9e8');
    // Entry porch steps & grand arched oak door on right with glowing lanterns
    drawIsoWindow(ctx, cx + 12, baseY - 24, 10, 16, 'right', '#5c3c24', '#382212');
    px(ctx, cx + 10, baseY - 19, 2, 3, '#ffd978');
    px(ctx, cx + 23, baseY - 25, 2, 3, '#ffd978');
    drawIsoWindow(ctx, cx + 28, baseY - 6 - bodyH + 11, 8, 10, 'right', '#7ac9e8');
    drawIsoWindow(ctx, cx + 4, baseY - 6 - bodyH + 19, 6, 7, 'right', level >= 2 ? '#ffe394' : '#8ed6f0');
    // Terracotta or gilded slate roof
    drawPyramidRoof(
      ctx,
      cx,
      baseY - 6 - bodyH,
      1.68,
      1.68,
      20,
      level === 3 ? '#2c6f82' : level === 2 ? '#b85038' : '#c95d3e',
      level === 3 ? '#1e4e5c' : level === 2 ? '#8c3723' : '#96422b',
    );
    // Clock tower / spire at center
    const towerY = baseY - 14 - bodyH;
    drawIsoBox(ctx, {
      cx,
      baseY: towerY,
      rx: 0.55,
      ry: 0.55,
      h: 18 + (level - 1) * 7,
      topColor: '#f5ecd7',
      leftColor: '#ebe0c6',
      rightColor: '#bfb092',
    });
    // Clock face
    px(ctx, cx - 7, towerY - 12 - (level - 1) * 4, 5, 5, '#fff6dc');
    px(ctx, cx - 5, towerY - 11 - (level - 1) * 4, 1, 3, '#2b2117');
    px(ctx, cx - 5, towerY - 10 - (level - 1) * 4, 2, 1, '#2b2117');
    // Flag/spire
    drawPyramidRoof(
      ctx,
      cx,
      towerY - 18 - (level - 1) * 7,
      0.62,
      0.62,
      14,
      level === 3 ? '#f0be5b' : '#4a7a96',
      level === 3 ? '#b88628' : '#315468',
    );
    px(ctx, cx - 1, towerY - 38 - (level - 1) * 7, 2, 8, '#3b2c1d');
    px(ctx, cx + 1, towerY - 38 - (level - 1) * 7, 6, 4, level >= 2 ? '#f0be5b' : '#d9564e');
    return c;
  }

  if (id === 'cottage') {
    const h = 16 + (level - 1) * 5;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 0.78,
      ry: 0.78,
      h,
      topColor: '#efe5ce',
      leftColor: level >= 3 ? '#f7eed7' : '#eadcc2',
      rightColor: '#c7b597',
    });
    // Wood beam corner trim
    drawIsoWindow(ctx, cx - 16, baseY - h + 6, 6, 6, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx + 7, baseY - 12, 6, 10, 'right', '#6e472b', '#362112');
    // Roof color evolves per upgrade level
    const lit = level === 3 ? '#3b7f96' : level === 2 ? '#b85b37' : '#cf6942';
    const shade = level === 3 ? '#275769' : level === 2 ? '#8a4024' : '#9c4c2e';
    drawGableRoof(ctx, cx, baseY - h, 0.86, 0.86, 14 + level * 2, lit, shade, '#dfd0b4');
    // Chimney
    px(ctx, cx - 8, baseY - h - 18, 5, 11, '#8c7e70');
    px(ctx, cx - 9, baseY - h - 19, 7, 2, '#5c5249');
    if (level >= 2) {
      // Cozy flower box
      px(ctx, cx - 17, baseY - h + 13, 8, 2, '#4f8c3d');
      px(ctx, cx - 15, baseY - h + 12, 2, 2, '#f2c14e');
    }
    return c;
  }

  if (id === 'house') {
    const h = 24 + (level - 1) * 7;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 0.84,
      ry: 0.84,
      h,
      topColor: '#e8eff2',
      leftColor: level === 3 ? '#f5e7c9' : '#d6e3e8',
      rightColor: level === 3 ? '#cfc09f' : '#aebfc7',
    });
    drawIsoWindow(ctx, cx - 17, baseY - h + 6, 6, 6, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx - 17, baseY - h + 16, 6, 6, 'left', '#8fd5eb');
    drawIsoWindow(ctx, cx + 6, baseY - h + 7, 6, 6, 'right', '#8fd5eb');
    drawIsoWindow(ctx, cx + 12, baseY - 12, 6, 10, 'right', '#6e472b', '#362112');
    drawPyramidRoof(
      ctx,
      cx,
      baseY - h,
      0.9,
      0.9,
      15,
      level === 3 ? '#c98830' : '#4a6e82',
      level === 3 ? '#945f1c' : '#314c5c',
    );
    return c;
  }

  if (id === 'apartment') {
    const floors = 2 + level;
    const h = 22 + floors * 10;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.72,
      ry: 1.72,
      h,
      topColor: '#c9bfa9',
      leftColor: level === 3 ? '#e3d5ba' : '#d9cfc0',
      rightColor: level === 3 ? '#b5a68c' : '#a89f90',
    });
    // Window grid across floors
    for (let f = 0; f < floors; f++) {
      const wy = baseY - 16 - f * 10;
      for (let col = 0; col < 3; col++) {
        drawIsoWindow(
          ctx,
          cx - 38 + col * 11,
          wy - (2 - col) * 5.5,
          6,
          6,
          'left',
          (f + col) % 2 === 0 ? '#ffe49e' : '#7ecbe0',
        );
        drawIsoWindow(
          ctx,
          cx + 10 + col * 11,
          wy - col * 5.5,
          6,
          6,
          'right',
          (f + col) % 3 === 0 ? '#ffe49e' : '#6db9cf',
        );
      }
    }
    // Rooftop terrace & garden
    drawDiamond(ctx, cx, baseY - h, 1.5, 1.5, '#768275');
    if (level >= 2) {
      drawDiamond(ctx, cx - 8, baseY - h - 2, 0.7, 0.7, '#589643');
    }
    drawIsoBox(ctx, {
      cx: cx + 12,
      baseY: baseY - h - 8,
      rx: 0.45,
      ry: 0.45,
      h: 8,
      topColor: '#a89f90',
      leftColor: '#8c8375',
      rightColor: '#6b6357',
    });
    return c;
  }

  if (id === 'workshop') {
    const h = 18 + (level - 1) * 5;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 0.85,
      ry: 0.85,
      h,
      topColor: '#5c6670',
      leftColor: '#d97a45',
      rightColor: '#a8592d',
    });
    // Wide glass studio window + glowing monitor tint
    drawIsoWindow(ctx, cx - 19, baseY - h + 6, 12, 8, 'left', '#5ce1e6', '#25313d');
    drawIsoWindow(ctx, cx + 6, baseY - 11, 7, 10, 'right', '#424d59', '#25313d');
    // Slanted shed roof / rooftop skylight
    drawIsoBox(ctx, {
      cx,
      baseY: baseY - h,
      rx: 0.9,
      ry: 0.9,
      h: 4,
      topColor: level >= 2 ? '#4d768a' : '#4a5561',
      leftColor: '#363f47',
      rightColor: '#272e35',
    });
    // Rooftop antenna / dish
    px(ctx, cx + 6, baseY - h - 14, 2, 10, '#cfd8e0');
    px(ctx, cx + 5, baseY - h - 16, 4, 3, level === 3 ? '#f0be5b' : '#5ce1e6');
    return c;
  }

  if (id === 'studio') {
    const h = 28 + (level - 1) * 9;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.75,
      ry: 1.75,
      h,
      topColor: '#485a6b',
      leftColor: '#e8edf2',
      rightColor: '#b7c3cf',
    });
    // Banded horizontal glass floors
    const bands = 1 + level;
    for (let i = 0; i < bands; i++) {
      const by = baseY - 12 - i * 10;
      drawPoly(ctx, [[cx - 46, by - 22], [cx - 4, by - 1], [cx - 4, by - 7], [cx - 46, by - 28]], '#49a5bd', '#253a45');
      drawPoly(ctx, [[cx + 4, by - 1], [cx + 46, by - 22], [cx + 46, by - 28], [cx + 4, by - 7]], '#357e94', '#253a45');
    }
    // Roof terrace & emblem beacon
    drawIsoBox(ctx, {
      cx,
      baseY: baseY - h - 4,
      rx: 0.9,
      ry: 0.9,
      h: 7,
      topColor: '#d1703c',
      leftColor: '#b35b2e',
      rightColor: '#87421f',
    });
    return c;
  }

  if (id === 'research_lab') {
    const h = 30 + (level - 1) * 8;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.75,
      ry: 1.75,
      h,
      topColor: '#dce8ed',
      leftColor: '#edf4f7',
      rightColor: '#b8cbd4',
    });
    // Glowing cyan lab windows
    drawIsoWindow(ctx, cx - 34, baseY - h + 8, 12, 10, 'left', '#66e0d4', '#26444d');
    drawIsoWindow(ctx, cx - 18, baseY - h + 16, 10, 10, 'left', '#66e0d4', '#26444d');
    drawIsoWindow(ctx, cx + 10, baseY - h + 14, 14, 12, 'right', '#49b5ad', '#26444d');
    // Observatory dome
    const dy = baseY - h - 22;
    ctx.fillStyle = '#4097a8';
    ctx.beginPath();
    ctx.arc(cx, dy + 8, 18 + (level - 1) * 2, Math.PI, 0);
    ctx.lineTo(cx + 18 + (level - 1) * 2, dy + 16);
    ctx.lineTo(cx - 18 - (level - 1) * 2, dy + 16);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#20454d';
    ctx.stroke();
    px(ctx, cx - 10, dy - 2, 6, 4, '#8ee0eb');
    px(ctx, cx - 1, dy - 18, 2, 9, '#d6e3e8');
    px(ctx, cx - 2, dy - 20, 4, 3, '#f0be5b');
    return c;
  }

  if (id === 'tech_hq') {
    const h = 44 + (level - 1) * 10;
    // Tiered flagship tower
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.8,
      ry: 1.8,
      h: 16,
      topColor: '#364d61',
      leftColor: '#486882',
      rightColor: '#2d4254',
    });
    drawIsoBox(ctx, {
      cx,
      baseY: baseY - 16,
      rx: 1.28,
      ry: 1.28,
      h,
      topColor: '#67b5cc',
      leftColor: '#569bb0',
      rightColor: '#366a7a',
    });
    // Vertical glass ribs
    for (let i = 0; i < 4; i++) {
      const f = i * 10;
      drawIsoWindow(ctx, cx - 24, baseY - 26 - f, 10, 6, 'left', '#d8f5fc', '#1d3642');
      drawIsoWindow(ctx, cx + 10, baseY - 26 - f, 10, 6, 'right', '#a6e4f2', '#1d3642');
    }
    // Crown spire
    drawPyramidRoof(ctx, cx, baseY - 16 - h, 1.0, 1.0, 18, '#f0be5b', '#b88628', '#4a3510');
    px(ctx, cx - 1, baseY - 48 - h, 2, 16, '#fff0c7');
    return c;
  }

  if (id === 'power_plant') {
    // Ground concrete pad
    drawDiamond(ctx, cx, baseY, 0.88, 0.88, '#9c9e9a', '#4f524e');
    // Angled photovoltaic solar panels
    const panelCount = level;
    for (let i = 0; i < panelCount; i++) {
      const oy = -i * 6;
      const ox = i * 2 - (panelCount - 1);
      drawPoly(
        ctx,
        [
          [cx - 18 + ox, baseY - 16 + oy],
          [cx - 2 + ox, baseY - 24 + oy],
          [cx + 16 + ox, baseY - 15 + oy],
          [cx + ox, baseY - 7 + oy],
        ],
        '#295c8f',
        '#193552',
      );
      // Grid gleam lines
      ctx.strokeStyle = '#6db6ed';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 10 + ox, baseY - 12 + oy);
      ctx.lineTo(cx + 6 + ox, baseY - 20 + oy);
      ctx.stroke();
    }
    // Battery inverter box
    drawIsoBox(ctx, {
      cx: cx + 12,
      baseY: baseY - 2,
      rx: 0.25,
      ry: 0.25,
      h: 9,
      topColor: '#e6ecee',
      leftColor: '#cfd8db',
      rightColor: '#98a6ab',
    });
    px(ctx, cx + 13, baseY - 7, 2, 2, '#53d188');
    return c;
  }

  if (id === 'park') {
    // Lush lawn & stone walking border
    drawDiamond(ctx, cx, baseY, 0.94, 0.94, '#6fb04d', '#3e6928');
    drawDiamond(ctx, cx, baseY - 4, 0.65, 0.65, '#d4c6a9', '#8a7e68');
    // Central fountain
    drawDiamond(ctx, cx, baseY - 6, 0.38, 0.38, '#55b8d9', '#2b677a');
    px(ctx, cx - 2, baseY - 18 - (level - 1) * 3, 4, 8, '#e3dac8');
    px(ctx, cx - 1, baseY - 22 - (level - 1) * 3, 2, 4, '#a6ebff');
    // Corner trees/hedges
    px(ctx, cx - 20, baseY - 18, 9, 9, '#3e752d');
    px(ctx, cx - 18, baseY - 21, 6, 5, '#68ad49');
    if (level >= 2) {
      px(ctx, cx + 12, baseY - 18, 9, 9, '#3e752d');
      px(ctx, cx + 14, baseY - 21, 6, 5, '#68ad49');
    }
    if (level >= 3) {
      px(ctx, cx - 4, baseY - 28, 8, 3, '#f2c14e');
    }
    return c;
  }

  if (id === 'library') {
    const h = 22 + (level - 1) * 6;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 0.88,
      ry: 0.88,
      h,
      topColor: '#e6d8c3',
      leftColor: '#d9c6a9',
      rightColor: '#b39e80',
    });
    // Tall arched reading windows
    drawIsoWindow(ctx, cx - 19, baseY - h + 6, 5, 11, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx - 10, baseY - h + 10, 5, 11, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx + 7, baseY - 12, 8, 11, 'right', '#6e472b');
    drawPyramidRoof(
      ctx,
      cx,
      baseY - h,
      0.95,
      0.95,
      14,
      level >= 2 ? '#3f7d6e' : '#4b8269',
      level >= 2 ? '#29574b' : '#325947',
    );
    return c;
  }

  if (id === 'community_center') {
    const h = 22 + (level - 1) * 6;
    drawIsoBox(ctx, {
      cx,
      baseY,
      rx: 1.7,
      ry: 1.7,
      h,
      topColor: '#f2e8d5',
      leftColor: '#e8dcc3',
      rightColor: '#c4b599',
    });
    drawIsoWindow(ctx, cx - 34, baseY - h + 7, 12, 9, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx - 16, baseY - h + 15, 12, 9, 'left', '#ffe49e');
    drawIsoWindow(ctx, cx + 12, baseY - 16, 12, 13, 'right', '#c96d38', '#422210');
    drawGableRoof(ctx, cx, baseY - h, 1.78, 1.78, 18, '#d16a43', '#99492c', '#e8dcc3');
    // Colorful market pennant
    px(ctx, cx - 22, baseY - h - 10, 2, 10, '#3b2c1d');
    px(ctx, cx - 20, baseY - h - 10, 7, 4, '#4db38b');
    px(ctx, cx + 18, baseY - h - 10, 2, 10, '#3b2c1d');
    px(ctx, cx + 20, baseY - h - 10, 7, 4, '#e6a837');
    return c;
  }

  // fallback for road/bridge thumbnails
  if (id === 'road') return makeRoadTile(15);
  return makeBridgeTile();
}

function makeScaffoldCanvas(is2x2: boolean): HTMLCanvasElement {
  const cw = is2x2 ? 128 : 80;
  const ch = is2x2 ? 128 : 96;
  const cx = is2x2 ? 64 : 40;
  const baseY = is2x2 ? 112 : 80;
  const [c, ctx] = makeCanvas(cw, ch);
  drawDiamond(ctx, cx, baseY, is2x2 ? 1.85 : 0.9, is2x2 ? 1.85 : 0.9, '#b5a284', '#695840');
  const poles = is2x2
    ? [
        [cx - 46, baseY - 26],
        [cx + 46, baseY - 26],
        [cx, baseY - 52],
        [cx, baseY],
      ]
    : [
        [cx - 22, baseY - 12],
        [cx + 22, baseY - 12],
        [cx, baseY - 24],
        [cx, baseY],
      ];
  const h = is2x2 ? 32 : 22;
  for (const [x, y] of poles) {
    px(ctx, x - 1, y - h, 3, h, '#c99352');
    px(ctx, x, y - h, 1, h, '#6e4722');
  }
  ctx.strokeStyle = '#e0ab65';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(poles[0][0], poles[0][1] - h + 6);
  ctx.lineTo(poles[3][0], poles[3][1] - h + 6);
  ctx.lineTo(poles[1][0], poles[1][1] - h + 6);
  ctx.stroke();
  return c;
}

const thumbnailCache = new Map<string, string>();

/**
 * Generates and caches crisp pixel-art data URLs for the construction toolbar
 * and inspector so UI icons match in-world isometric buildings 1-to-1.
 */
export function getBuildingThumbnail(id: BuildingId, level = 1): string {
  const key = `${id}_lv${level}`;
  const cached = thumbnailCache.get(key);
  if (cached) return cached;
  const canvas = makeBuildingCanvas(id, level);
  const url = canvas.toDataURL('image/png');
  thumbnailCache.set(key, url);
  return url;
}

export function registerPixelArtTextures(scene: Phaser.Scene): void {
  const addCanvas = (key: string, canvas: HTMLCanvasElement) => {
    if (scene.textures.exists(key)) return;
    const tex = scene.textures.addCanvas(key, canvas);
    tex?.setFilter(1); // NEAREST
  };

  addCanvas(
    'terrain_grass_0',
    makeTerrainTile('#6fa653', '#8c6947', '#694c32', [
      { x: 18, y: 14, c: '#7fb861', w: 2, h: 1 },
      { x: 40, y: 18, c: '#5c8f43', w: 3, h: 1 },
      { x: 30, y: 9, c: '#86c265', w: 2, h: 1 },
    ]),
  );
  addCanvas(
    'terrain_grass_1',
    makeTerrainTile('#669c4c', '#856241', '#61452d', [
      { x: 24, y: 19, c: '#7ab35c', w: 2, h: 1 },
      { x: 37, y: 11, c: '#54853d', w: 2, h: 1 },
      { x: 46, y: 16, c: '#7ab35c', w: 2, h: 1 },
    ]),
  );
  addCanvas(
    'terrain_grass_locked',
    makeTerrainTile('#567d57', '#5c5347', '#453e35', [
      { x: 22, y: 15, c: '#658f66', w: 2, h: 1 },
      { x: 38, y: 17, c: '#486b49', w: 2, h: 1 },
    ]),
  );
  addCanvas(
    'terrain_stone',
    makeTerrainTile('#c7bba6', '#8f8472', '#6e6456', [
      { x: 22, y: 12, c: '#dbd0bd', w: 6, h: 2 },
      { x: 34, y: 18, c: '#a89c88', w: 6, h: 2 },
      { x: 26, y: 20, c: '#a89c88', w: 4, h: 1 },
    ]),
  );
  addCanvas(
    'terrain_sand',
    makeTerrainTile('#d9c28c', '#9e8453', '#7d673e', [
      { x: 20, y: 16, c: '#ebd8ab', w: 3, h: 1 },
      { x: 38, y: 13, c: '#c4aa70', w: 2, h: 1 },
    ]),
  );
  addCanvas('terrain_water_0', makeWaterTile(0));
  addCanvas('terrain_water_1', makeWaterTile(1));

  // Auto-tiling roads for all 16 neighbor bitmasks
  for (let mask = 0; mask < 16; mask++) {
    addCanvas(`road_${mask}`, makeRoadTile(mask));
  }
  addCanvas('bridge_1', makeBridgeTile());

  // Environmental props
  for (const decor of ['tree_oak', 'tree_pine', 'bush', 'flowers', 'rock']) {
    addCanvas(`decor_${decor}`, makeDecorSprite(decor));
  }

  // Construction scaffolding
  addCanvas('scaffold_1x1', makeScaffoldCanvas(false));
  addCanvas('scaffold_2x2', makeScaffoldCanvas(true));

  // Buildings across all 3 upgrade levels
  const ids: BuildingId[] = [
    'town_hall',
    'cottage',
    'house',
    'apartment',
    'workshop',
    'studio',
    'research_lab',
    'tech_hq',
    'power_plant',
    'park',
    'library',
    'community_center',
  ];
  for (const id of ids) {
    for (let lvl = 1; lvl <= 3; lvl++) {
      addCanvas(`bld_${id}_lv${lvl}`, makeBuildingCanvas(id, lvl));
    }
  }

  // Animated citizen sprites
  const palettes = [
    ['#d9564e', '#402c1e'],
    ['#4ca3c7', '#291d14'],
    ['#e6a837', '#5e3c1f'],
    ['#4db38b', '#1e1b1a'],
  ];
  palettes.forEach(([shirt, hair], idx) => {
    addCanvas(`citizen_${idx}_0`, makeCitizenSprite(shirt, hair, 0));
    addCanvas(`citizen_${idx}_1`, makeCitizenSprite(shirt, hair, 1));
  });
}
