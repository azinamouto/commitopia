# Commitopia Runtime Performance Baseline (Sprint 0, Phase 5)

Measured on 2026-12-24 (CST) on the Sprint 0 code state, before any optimization. Raw data: `docs/perf/perf-capped.json`, `docs/perf/perf-uncapped.json`. Script: `scripts/perf-baseline.mjs`.

**Read this first.** This is a baseline on a development machine in **headless Chromium with software WebGL (SwiftShader)**. It is NOT the target low-spec laptop required by the Sprint 0 gate. It records a reproducible reference, not a pass for low-spec hardware.

## Environment

| Item | Value |
|---|---|
| CPU | 11th Gen Intel Core i7-1185G7 @ 3.00 GHz, 8 logical cores |
| RAM | 31.7 GB |
| OS | Windows 10.0.26300 |
| Node | v22.16.0 |
| Browser | Playwright 1.66.1 Chromium 161.0.8219.4, headless |
| WebGL | ANGLE (Vulkan 1.3, SwiftShader Device, software rasterizer). No GPU acceleration. |
| Viewport / DPR | 1440x900, devicePixelRatio 1 |
| Game | Phaser 4.3.0, Vite 8.4.5 production build served by `vite preview` on 127.0.0.1 (no network latency, no compression) |

## Method

- Build: `npm run build` (production). A second production build with `VITE_E2E=true` (tile-geometry bridge) is used only for the placement and dense-map runs. The bridge is read-only.
- Frame time: an in-page `requestAnimationFrame` recorder stores the delta between frames while each scenario runs. This is page frame cadence, not GPU time. Phaser renders on the same rAF loop, so a slow render shows up as long deltas.
- Two modes, same script:
  - **vsync-capped** (default): frames are limited to 60 Hz. Shows whether 60 FPS is held, but hides headroom.
  - **uncapped** (`PERF_UNCAPPED=1`, flags `--disable-frame-rate-limit --disable-gpu-vsync`): shows headroom. Absolute FPS here is a software-renderer number and not comparable to real GPUs.
- Load: 5 cold runs (fresh browser context each), `/?autostart=1`. "Canvas visible" is wall time from `goto` start until the Phaser canvas is visible. Heap is `performance.memory` (Chromium, `--enable-precise-memory-info`).
- Scenarios: idle 10 s; pan = 6 mouse drags (300 px, 40 move steps each); zoom = 10 wheel notches in then 10 out, 100 ms apart; keyboard pan = `D` held 2 s; placement = 3 cottages placed by real canvas clicks; dense map = full 16x16 territory with 188 buildings (11 starter + 3 placed earlier + 174 injected roads/parks, via a valid localStorage save), then idle/pan/zoom/placement again.
- Placement latency = in-page time from click dispatch until `city().buildings` grows.
- Commands:
  ```
  npm run build
  $env:VITE_E2E='true'; npx vite build --outDir <scratch>\dist-e2e --emptyOutDir
  node scripts/perf-baseline.mjs <repo>\dist <scratch>\dist-e2e docs/perf/perf-capped.json
  $env:PERF_UNCAPPED='1'; node scripts/perf-baseline.mjs <repo>\dist <scratch>\dist-e2e docs/perf/perf-uncapped.json
  ```

## Build size (measured)

| File | Bytes | Gzip (Vite report) |
|---|---|---|
| `dist/assets/index-CR9WNbRz.js` | 1,888,316 (1.88 MB) | 514.43 kB |
| `dist/assets/index-tizpUSpz.css` | 22,020 | 5.31 kB |
| `dist/index.html` | 1,347 | 0.61 kB |

One JS chunk, no code splitting. Vite warns it is over 500 kB. Image/audio files in `dist/`: none (sprites are generated at runtime). Fonts come from Google Fonts over the network (`index.html`); their load time was not measured here.

## Initial load (measured, 5 runs, median shown, local server)

| Metric | Capped run | Uncapped run |
|---|---|---|
| DOMContentLoaded | 236 ms | 233 ms |
| First contentful paint | 340 ms | 320 ms |
| Load event end | 495 ms | 464 ms |
| Canvas visible (playable) | 582 ms | 535 ms |
| Transfer size (uncompressed, 3 resources) | 519,512 B | 519,512 B |
| Decoded size | 1,927,316 B | 1,927,316 B |

Per-run canvas-visible (capped): 751, 571, 583, 579, 582 ms. Uncapped: 573, 549, 535, 526, 491 ms. Real network load time: **not measured** (localhost only). Low-spec CPU load time: **not measured**.

## Frame time (measured). Mean / p95 / p99 / max in ms

### Vsync-capped (60 Hz limit)

| Scenario | Frames | Avg FPS | Mean | p95 | p99 | Max | Frames >33 ms |
|---|---|---|---|---|---|---|---|
| Idle 10 s, starter city | 600 | 60.0 | 16.67 | 16.7 | 16.8 | 16.8 | 0 |
| Pan (drag) | 250 | 60.0 | 16.67 | 16.7 | 16.8 | 16.8 | 0 |
| Zoom (wheel) | 213 | 60.0 | 16.67 | 16.8 | 16.8 | 16.8 | 0 |
| Keyboard pan 2 s | 120 | 60.0 | 16.67 | 16.8 | 16.8 | 16.8 | 0 |
| Placement x3, starter | 47 | 58.8 | 17.02 | 16.7 | 33.3 | 33.3 | 0 (1 frame >20 ms) |
| Dense idle 8 s | 478 | 59.9 | 16.70 | 16.8 | 16.8 | 33.3 | 0 (1 frame >20 ms) |
| Dense pan | 245 | 60.0 | 16.67 | 16.7 | 16.8 | 16.8 | 0 |
| Dense zoom | 210 | 60.0 | 16.67 | 16.7 | 16.8 | 16.8 | 0 |
| Dense placement x3 | 47 | 60.0 | 16.67 | 16.7 | 16.8 | 16.8 | 0 |

### Uncapped (headroom, software WebGL)

| Scenario | Frames | Avg FPS | Mean | p95 | p99 | Max | Frames >33 ms |
|---|---|---|---|---|---|---|---|
| Idle 10 s | 1395 | 139 | 7.18 | 8.8 | 11.0 | 24.3 | 0 |
| Pan (drag) | 3573 | 134 | 7.44 | 9.9 | 12.0 | 15.8 | 0 |
| Zoom (wheel) | 412 | 134 | 7.48 | 9.3 | 10.6 | 13.2 | 0 |
| Keyboard pan 2 s | 443 | 219 | 4.56 | 6.5 | 7.8 | 11.5 | 0 |
| Placement x3 | 112 | 115 | 8.67 | 9.8 | 17.2 | 55.1 | 1 |
| Dense idle 8 s | 858 | 107 | 9.32 | 11.1 | 14.7 | 18.2 | 0 |
| Dense pan | 2682 | 109 | 9.15 | 11.5 | 14.1 | 17.5 | 0 |
| Dense zoom | 354 | 111 | 9.02 | 10.6 | 12.8 | 14.6 | 0 |
| Dense placement x3 | 95 | 92 | 10.92 | 12.3 | 29.6 | 29.6 | 0 |

Reading: going from 11 to 188 buildings (16x16 territory) costs about 17 to 23% of uncapped throughput (idle 139 to 107 FPS, pan 134 to 109, zoom 134 to 111). 60 FPS holds in the capped mode in every scenario. The pan/zoom durations vary between runs because Playwright's synthetic mouse moves set the pace, not the game.

## Interaction responsiveness (measured)

- Placement click to state change (in-page, includes React/Zustand update): capped run median 8.1 ms (starter, range 7.3 to 66.1) and 19.0 ms (dense). Uncapped run median 110.7 ms (starter) and 116.8 ms (dense). The uncapped figures are inflated by heavy software-render frames between the click and the next poll; treat 8 to 120 ms as the observed range. A single click-to-state measurement is a state-update latency, not click-to-pixel latency. Click-to-pixel: **not measured**.
- Pan and zoom: no dropped frames (>33 ms) in any capped scenario. Camera input-to-pixel latency: **not measured**.

## Memory (measured, JS heap via `performance.memory`)

| Point | Used | Total |
|---|---|---|
| Starter city after load (capped) | 16.1 MB | 19.5 MB |
| After 10 s idle (capped) | 13.4 MB | 15.3 MB |
| After pan/zoom/keyboard (capped) | 13.1 MB | 15.5 MB |
| Dense city loaded (capped) | 15.6 MB | 25.9 MB |
| Dense after pan/zoom/placement (capped) | 17.5 MB | 28.0 MB |
| Dense loaded (uncapped run) | 26.9 MB | 32.7 MB |

Heap values move with garbage collection, so a single sample can fall by several MB. No monotonic growth was seen over the short runs. A long-session leak test (minutes to hours): **not measured**. GPU/texture memory and total process memory: **not measured** (`performance.memory` covers the JS heap only).

## Console errors (measured)

Zero `pageerror`, `console.error` or `console.warning` entries in both builds, in both modes, across all scenarios.

## Limitations and not measured

- Not the target low-spec laptop. No CPU throttling was applied. A throttled run (CDP `Emulation.setCPUThrottlingRate`) was not done, so low-spec claims cannot be made.
- Software WebGL, headless. Real GPUs, integrated GPUs and headed Chrome were not measured. Safari and Firefox: not measured.
- Dense map uses 1x1 roads and parks, not a mix of 2x2 buildings, and no moving citizens beyond what the starter scene runs. The 188-building count is not a stress limit; the largest possible city (16x16) was not filled to capacity.
- 5 load runs and one run per scenario per mode. No confidence intervals. Run-to-run noise on load time was visible (first capped run 751 ms vs about 580 ms).
- Network, CDN fonts, gzip/brotli transfer, mobile devices: not measured.
- Phaser CPU time per frame (update vs render split): not measured; only frame cadence.
- Citizen pathing cost at scale: not measured separately.

## Findings for later sprints (no optimization done now)

1. Single 1.88 MB JS chunk (514 kB gzip). Code splitting is the obvious first target for low-spec load time.
2. Frame cost grows with building count (about 17 to 23% less uncapped throughput at 188 buildings), so DT-106 should test with a full map.
3. A real-hardware or CPU-throttled run is needed before the Sprint 0 gate "performance baseline on the target low-spec laptop" can be called satisfied.

## Owner-approved gate exception (2026-12-24)

The owner accepted the development-machine measurements above as the **provisional baseline** and deferred physical low-spec laptop verification to Sprint 7 (DT-704). Recorded as D-21 in `docs/DECISION_LOG.md`.

- Status: **deferred, not passed.** Nothing in this document validates performance on low-spec hardware.
- Sprint 1 DT-106 performance budgets are set relative to this baseline and must be re-measured on real hardware before the closed alpha.
