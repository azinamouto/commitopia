// Runtime performance baseline (Sprint 0, Phase 5). Read-only measurement; never ships to the app.
// Usage: node scripts/perf-baseline.mjs <prodDistDir> <e2eDistDir> <outJson>
// Serves both dist dirs on loopback with Vite's preview server.
//   prodDistDir production build (no test bridge)  -> load time, idle FPS, pan/zoom, heap
//   e2eDistDir  production build compiled with VITE_E2E=true -> placement and dense-map runs (needs tile geometry)
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { preview } from 'vite';

const [prodDir, e2eDir, outPath] = process.argv.slice(2);
if (!prodDir || !e2eDir || !outPath) throw new Error('usage: perf-baseline.mjs <prodDist> <e2eDist> <out.json>');

async function serve(dir, port) {
  const server = await preview({ configFile: false, root: process.cwd(), build: { outDir: dir }, preview: { port, strictPort: true, host: '127.0.0.1' } });
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
const prodSrv = await serve(prodDir, 4174);
const e2eSrv = await serve(e2eDir, 4175);
const prodUrl = prodSrv.url;
const e2eUrl = e2eSrv.url;

const LOAD_RUNS = 5;
const STORAGE_KEY = 'commitopia.city_state.v1';

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

function summarize(deltas) {
  if (deltas.length === 0) return { frames: 0 };
  const s = [...deltas].sort((a, b) => a - b);
  const total = deltas.reduce((a, b) => a + b, 0);
  return {
    frames: deltas.length,
    durationMs: round(total, 0),
    avgFps: round(1000 / (total / deltas.length)),
    frameMs: { mean: round(total / deltas.length), p50: round(pct(s, 50)), p95: round(pct(s, 95)), p99: round(pct(s, 99)), max: round(s[s.length - 1]) },
    framesOver20ms: deltas.filter((d) => d > 20).length,
    framesOver33ms: deltas.filter((d) => d > 33.4).length,
    framesOver50ms: deltas.filter((d) => d > 50).length,
  };
}

async function installRecorder(page) {
  await page.evaluate(() => {
    window.__perf = { deltas: [], running: false, last: 0 };
    const loop = (t) => {
      const p = window.__perf;
      if (p.running) {
        if (p.last) p.deltas.push(t - p.last);
        p.last = t;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
const startRec = (page) => page.evaluate(() => { window.__perf.deltas = []; window.__perf.last = 0; window.__perf.running = true; });
const stopRec = async (page) => {
  const d = await page.evaluate(() => { window.__perf.running = false; return window.__perf.deltas; });
  return summarize(d);
};
const heap = (page) => page.evaluate(() => (performance.memory ? { usedMB: Math.round(performance.memory.usedJSHeapSize / 10485.76) / 100, totalMB: Math.round(performance.memory.totalJSHeapSize / 10485.76) / 100 } : null));

async function newPage(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`console.${m.type()}: ${m.text()}`); });
  return { ctx, page, errors, url };
}

// PERF_UNCAPPED=1 removes the 60 Hz vsync cap so frame times show real headroom instead of the display limit.
const uncapped = process.env.PERF_UNCAPPED === '1';
const browser = await chromium.launch({ args: ['--enable-precise-memory-info', ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [])] });
const result = { mode: uncapped ? 'uncapped (no vsync)' : 'vsync-capped', browserVersion: browser.version(), startedAt: new Date().toISOString() };

{
  const { ctx, page } = await newPage(browser, prodUrl);
  await page.goto(prodUrl);
  result.environment = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { userAgent: navigator.userAgent, devicePixelRatio: window.devicePixelRatio, hardwareConcurrency: navigator.hardwareConcurrency, webglRenderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null, webglVendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null };
  });
  await ctx.close();
}

// ---- 1. Initial load (production build, cold context each run, title screen -> playable) ----
const loads = [];
for (let i = 0; i < LOAD_RUNS; i++) {
  const { ctx, page } = await newPage(browser, prodUrl);
  const t0 = Date.now();
  await page.goto(`${prodUrl}/?autostart=1`, { waitUntil: 'load' });
  const loadEventMs = Date.now() - t0;
  await page.getByTestId('commitopia-canvas-host').locator('canvas').waitFor({ state: 'visible' });
  const canvasVisibleMs = Date.now() - t0;
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    const res = performance.getEntriesByType('resource');
    return {
      domContentLoadedMs: n.domContentLoadedEventEnd,
      loadEventEndMs: n.loadEventEnd,
      fcpMs: fcp ? fcp.startTime : null,
      resourceCount: res.length,
      transferBytes: res.reduce((a, r) => a + (r.transferSize || 0), 0) + n.transferSize,
      decodedBytes: res.reduce((a, r) => a + (r.decodedBodySize || 0), 0),
    };
  });
  loads.push({ run: i + 1, wallLoadEventMs: loadEventMs, wallCanvasVisibleMs: canvasVisibleMs, ...nav });
  await ctx.close();
}
const med = (k) => { const s = loads.map((l) => l[k]).filter((v) => v != null).sort((a, b) => a - b); return s.length ? round(s[Math.floor(s.length / 2)]) : null; };
result.load = {
  runs: loads,
  median: { domContentLoadedMs: med('domContentLoadedMs'), fcpMs: med('fcpMs'), loadEventEndMs: med('loadEventEndMs'), canvasVisibleMs: med('wallCanvasVisibleMs'), transferBytes: med('transferBytes'), decodedBytes: med('decodedBytes') },
};

// ---- 2. Idle, pan, zoom, heap (production build) ----
{
  const { ctx, page, errors } = await newPage(browser, prodUrl);
  await page.goto(`${prodUrl}/?autostart=1`, { waitUntil: 'load' });
  await page.getByTestId('commitopia-canvas-host').locator('canvas').waitFor({ state: 'visible' });
  await page.waitForTimeout(1500);
  await installRecorder(page);
  const heapStart = await heap(page);

  await startRec(page); await page.waitForTimeout(10_000);
  result.idle10s = { ...(await stopRec(page)), heapAtStart: heapStart, heapAfter: await heap(page) };

  // Pan: 6 drag gestures of ~300px each, 40 intermediate mouse moves per drag.
  await page.mouse.move(720, 450);
  await startRec(page);
  for (let g = 0; g < 6; g++) {
    const dir = g % 2 === 0 ? 1 : -1;
    await page.mouse.move(720, 450); await page.mouse.down();
    await page.mouse.move(720 + dir * 300, 450 + dir * 100, { steps: 40 });
    await page.mouse.up();
  }
  result.pan = await stopRec(page);

  // Zoom: wheel in/out in 10 notches each way, 100 ms apart (the camera eases).
  await page.mouse.move(720, 450);
  await startRec(page);
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(100); }
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(100); }
  await page.waitForTimeout(500);
  result.zoom = await stopRec(page);

  // Keyboard pan 2 s.
  await startRec(page);
  await page.keyboard.down('d'); await page.waitForTimeout(2000); await page.keyboard.up('d');
  result.keyboardPan = await stopRec(page);

  // Pointer-input latency: time from synthetic wheel dispatch to the next rendered frame.
  result.heapAfterInteraction = await heap(page);
  result.consoleErrorsProd = errors;
  await ctx.close();
}

// ---- 3. Placement + dense map (VITE_E2E build for tile geometry) ----
async function freeTiles(page, limit, loose = false) {
  return page.evaluate(([n, loose]) => {
    const b = window.__COMMITOPIA_E2E__; const c = b.city();
    const rect = document.querySelector('canvas').getBoundingClientRect();
    const margin = Math.floor((c.gridSize - c.unlockedGridSize) / 2);
    const lo = margin; const hi = margin + c.unlockedGridSize - 1; const out = [];
    for (const t of c.tiles) {
      if (t.x < lo || t.x > hi || t.y < lo || t.y > hi || t.terrain !== 'grass') continue;
      const m = loose ? 0 : 1; // loose: only skip tiles inside a (up to 2x2) footprint
      if (c.buildings.some((bb) => t.x >= bb.x - m && t.x <= bb.x + 1 + m && t.y >= bb.y - m && t.y <= bb.y + 1 + m)) continue;
      const p = b.tileToClient(t.x, t.y); const px = rect.left + p.x; const py = rect.top + p.y;
      if (px < 5 || py < 5 || px > rect.width - 5 || py > rect.height - 5) continue;
      const top = document.elementFromPoint(px, py); if (!top || top.tagName !== 'CANVAS') continue;
      out.push({ x: t.x, y: t.y, px, py, d: Math.hypot(t.x - 7.5, t.y - 7.5) });
    }
    out.sort((a, b2) => a.d - b2.d); return out.slice(0, n);
  }, [limit, loose]);
}

async function placementRun(page, count, loose = false) {
  await page.getByRole('tab', { name: 'Housing', exact: true }).click();
  await page.getByRole('button', { name: /^Build Cottage/ }).click();
  const tiles = await freeTiles(page, count * 4, loose);
  const latencies = [];
  await startRec(page);
  let placed = 0;
  let failed = 0;
  for (const t of tiles) {
    if (placed >= count) break;
    const before = await page.evaluate(() => window.__COMMITOPIA_E2E__.city().buildings.length);
    await page.mouse.move(t.px, t.py, { steps: 5 });
    // Click -> state change latency, measured in-page to avoid Playwright round-trip noise.
    await page.evaluate(() => { window.__clickT = performance.now(); });
    await page.mouse.click(t.px, t.py);
    const lat = await page.evaluate(async (b0) => {
      const t0 = window.__clickT;
      for (let i = 0; i < 120; i++) { if (window.__COMMITOPIA_E2E__.city().buildings.length > b0) return performance.now() - t0; await new Promise((r) => requestAnimationFrame(r)); }
      return null;
    }, before);
    if (lat != null) { latencies.push(lat); placed++; } else { failed++; }
    await page.waitForTimeout(150);
  }
  const frames = await stopRec(page);
  const s = latencies.sort((a, b) => a - b);
  return { requested: count, candidateTiles: tiles.length, placed, failedClicks: failed, clickToStateMs: s.length ? { min: round(s[0]), median: round(s[Math.floor(s.length / 2)]), max: round(s[s.length - 1]) } : null, frames };
}

{
  const { ctx, page, errors } = await newPage(browser, e2eUrl);
  await page.goto(`${e2eUrl}/?autostart=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.__COMMITOPIA_E2E__));
  await page.waitForTimeout(1200);
  await installRecorder(page);
  // Starter coins/materials only afford a few cottages; the dense run below lifts the balance.
  result.placementStarter = { buildingCountBefore: await page.evaluate(() => window.__COMMITOPIA_E2E__.city().buildings.length), ...(await placementRun(page, 3)) };

  // Dense map: inject a valid save with a full 16x16 territory and many 1x1 buildings, then reload.
  const dense = await page.evaluate(() => {
    const c = JSON.parse(JSON.stringify(window.__COMMITOPIA_E2E__.city()));
    c.unlockedGridSize = c.gridSize;
    for (const k of Object.keys(c.resources)) if (k !== 'xp' && typeof c.resources[k] === 'number') c.resources[k] = 1_000_000; // xp is tied to level by the validator
    const occupied = new Set();
    for (const b of c.buildings) for (let dx = -1; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) occupied.add(`${b.x + dx},${b.y + dy}`);
    let n = 0;
    for (const t of c.tiles) {
      if (t.terrain !== 'grass' || occupied.has(`${t.x},${t.y}`)) continue;
      // 1x1 definitions only; alternating ids keep the sprite mix varied.
      const id = n % 3 === 0 ? 'road' : n % 3 === 1 ? 'park' : 'road';
      c.buildings.push({ id: `perf-${n}`, definitionId: id, x: t.x, y: t.y, level: 1, rotation: 0, status: 'active', buildStartedAt: 0, buildEndsAt: 0 });
      n++;
    }
    return { json: JSON.stringify(c), added: n, total: c.buildings.length };
  });
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [STORAGE_KEY, dense.json]);
  await page.goto(`${e2eUrl}/?autostart=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.__COMMITOPIA_E2E__));
  await page.waitForTimeout(1500);
  const loaded = await page.evaluate(() => { const c = window.__COMMITOPIA_E2E__.city(); return { buildings: c.buildings.length, unlocked: c.unlockedGridSize }; });
  await installRecorder(page);
  result.dense = { injected: { added: dense.added, totalExpected: dense.total }, loaded, heap: await heap(page) };
  if (loaded.buildings < dense.total) result.dense.warning = 'save was not accepted as injected (validator trimmed or rejected it); numbers below are for the loaded city';

  await startRec(page); await page.waitForTimeout(8000); result.dense.idle8s = await stopRec(page);
  await page.mouse.move(720, 450); await startRec(page);
  for (let g = 0; g < 6; g++) { const dir = g % 2 === 0 ? 1 : -1; await page.mouse.move(720, 450); await page.mouse.down(); await page.mouse.move(720 + dir * 300, 450 + dir * 100, { steps: 40 }); await page.mouse.up(); }
  result.dense.pan = await stopRec(page);
  await startRec(page);
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(100); }
  for (let i = 0; i < 10; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(100); }
  await page.waitForTimeout(500);
  result.dense.zoom = await stopRec(page);
  await page.getByRole('button', { name: 'Recenter camera' }).click(); await page.waitForTimeout(1000);
  result.dense.placement = await placementRun(page, 3, true);
  result.dense.heapAfter = await heap(page);
  result.consoleErrorsE2eBuild = errors;
  await ctx.close();
}

result.finishedAt = new Date().toISOString();
writeFileSync(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
await browser.close();
await prodSrv.close();
await e2eSrv.close();
