'use strict';
// Isolated preview. Reads only assets/next atlases and metadata through preview-data.js.
// It never imports game code, so it shows exactly what a consumer of the atlases sees.
(function () {
  const D = window.ART_PREVIEW;
  const q = new URLSearchParams(location.search);
  const view = q.get('view') || 'scene';
  const sceneId = q.get('scene') || 'dense';
  const zoom = Math.max(1, Math.min(6, parseInt(q.get('zoom') || '2', 10)));
  const light = q.get('light') === 'dusk' ? 'dusk' : 'day';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || q.get('motion') === 'off';
  const BG = '#1a130d';

  const url = (patch) => { const p = new URLSearchParams(q); for (const k in patch) p.set(k, patch[k]); return '?' + p.toString(); };
  const nav = document.getElementById('nav');
  [['scene', 'City scenes'], ['buildings', 'Buildings'], ['terrain', 'Terrain'], ['nature', 'Vegetation'], ['palette', 'Palette']].forEach(([v, label]) => {
    const a = document.createElement('a');
    a.textContent = label; a.href = url({ view: v });
    if (v === view) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
  });

  const controls = document.getElementById('controls');
  const btn = (label, patch, on) => { const a = document.createElement('a'); a.textContent = label; a.href = url(patch); if (on) a.setAttribute('aria-current', 'page'); controls.appendChild(a); };
  if (view === 'scene') D.scenes.forEach((s) => btn(s.id, { scene: s.id }, s.id === sceneId));
  [1, 2, 3, 4].forEach((z) => btn(z + 'x', { zoom: z }, z === zoom));
  btn('Day', { light: 'day' }, light === 'day');
  btn('Dusk', { light: 'dusk' }, light === 'dusk');

  const images = {};
  const load = Promise.all(Object.entries(D.atlases).map(([k, a]) => new Promise((res, rej) => {
    const im = new Image(); im.onload = () => { images[k] = im; res(); }; im.onerror = () => rej(new Error('atlas ' + k)); im.src = a.image;
  })));

  /** Draw frame `key` with its anchor on (x, y), in unscaled units. */
  function draw(ctx, key, x, y, z) {
    const f = D.frames[key];
    if (!f) throw new Error('Missing frame ' + key);
    ctx.drawImage(images[f.a], f.x, f.y, f.w, f.h, Math.round((x - f.ax + f.tx) * z), Math.round((y - f.ay + f.ty) * z), f.w * z, f.h * z);
  }
  function extent(key) {
    const f = D.frames[key];
    return { x0: -f.ax + f.tx, y0: -f.ay + f.ty, x1: -f.ax + f.tx + f.w, y1: -f.ay + f.ty + f.h };
  }

  function sceneCanvas(scene, z, frame) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [k, x, y] of scene.items) { const e = extent(k); x0 = Math.min(x0, x + e.x0); y0 = Math.min(y0, y + e.y0); x1 = Math.max(x1, x + e.x1); y1 = Math.max(y1, y + e.y1); }
    const pad = 16;
    const c = document.createElement('canvas');
    c.width = (x1 - x0 + pad * 2) * z; c.height = (y1 - y0 + pad * 2) * z;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, c.width, c.height);
    for (const [k, x, y, anim] of scene.items) {
      const key = anim ? k.replace(/_\d$/, '_' + (frame % 4)) : k;
      draw(ctx, key, x - x0 + pad, y - y0 + pad, z);
    }
    if (light === 'dusk') { ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = '#8f93c9'; ctx.fillRect(0, 0, c.width, c.height); ctx.globalCompositeOperation = 'source-over'; }
    return c;
  }

  function spriteCanvas(key, z, under) {
    const f = D.frames[key];
    const e = extent(key);
    const pad = 4;
    // Footprint diamond relative to the anchor, so ground tiles can be laid under multi-tile sprites.
    const fx0 = -f.fh * 32, fx1 = f.fw * 32, fy0 = -(f.fw + f.fh) * 16;
    const X0 = Math.min(e.x0, under ? fx0 : e.x0) - pad, Y0 = Math.min(e.y0, under ? fy0 : e.y0) - pad;
    const X1 = Math.max(e.x1, under ? fx1 : e.x1) + pad, Y1 = Math.max(e.y1, under ? 0 : e.y1) + pad;
    const c = document.createElement('canvas');
    c.width = (X1 - X0) * z; c.height = (Y1 - Y0) * z;
    const ctx = c.getContext('2d'); ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = BG; ctx.fillRect(0, 0, c.width, c.height);
    if (under) {
      const order = [];
      for (let i = 0; i < f.fw; i++) for (let j = 0; j < f.fh; j++) order.push([i, j]);
      order.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
      for (const [i, j] of order) draw(ctx, under, -X0 + (i + 1 - f.fw) * 32 - (j + 1 - f.fh) * 32, -Y0 + (i + 1 - f.fw + j + 1 - f.fh) * 16, z);
    }
    draw(ctx, key, -X0, -Y0, z);
    return c;
  }
  function fig(key, z, under, caption) {
    const el = document.createElement('figure');
    el.appendChild(spriteCanvas(key, z, under));
    const cap = document.createElement('figcaption'); cap.textContent = caption || key; el.appendChild(cap);
    return el;
  }
  const section = (title) => { const h = document.createElement('h2'); h.textContent = title; main.appendChild(h); const g = document.createElement('div'); g.className = 'grid'; main.appendChild(g); return g; };
  const main = document.getElementById('main');
  const keys = Object.keys(D.frames);

  load.then(() => {
    if (view === 'scene') {
      const scene = D.scenes.find((s) => s.id === sceneId) || D.scenes[0];
      const info = document.createElement('div');
      info.className = 'meta';
      info.textContent = scene.title + ' | ' + scene.size + 'x' + scene.size + ' tiles | ' + scene.counts.buildings + ' buildings, ' + scene.counts.trees + ' trees, ' + scene.counts.roads + ' road tiles, ' + scene.counts.bridges + ' bridge tiles | ' + zoom + 'x nearest-neighbour | ' + light;
      main.appendChild(info);
      const wrap = document.createElement('div'); wrap.className = 'scene'; main.appendChild(wrap);
      let frame = 0;
      const paint = () => { const c = sceneCanvas(scene, zoom, frame); wrap.replaceChildren(c); };
      paint();
      if (!reduced) setInterval(() => { frame++; paint(); }, 333);
    } else if (view === 'buildings') {
      const ids = [...new Set(keys.filter((k) => k.startsWith('bld_')).map((k) => k.replace(/^bld_|_lv\d$/g, '')))];
      for (const id of ids) {
        const g = section(id.replace(/_/g, ' ') + ' (' + D.frames['bld_' + id + '_lv1'].fw + 'x' + D.frames['bld_' + id + '_lv1'].fh + ')');
        for (let l = 1; l <= 3; l++) g.appendChild(fig('bld_' + id + '_lv' + l, Math.min(zoom + 1, 4), 'terrain_grass_0', 'level ' + l));
      }
    } else if (view === 'terrain') {
      const groups = [['Ground', /^terrain_(grass_\d|sand|stone|dirt)/], ['Locked', /^terrain_grass_locked/], ['Water (4 animation frames)', /^terrain_water_a/], ['Island rim', /^rim_/], ['Shore overlays on water', /^shore/], ['Bank and blend overlays on grass', /^(bank|blend)_/], ['Roads', /^road_/], ['Bridges', /^bridge_/]];
      for (const [title, re] of groups) {
        const g = section(title);
        keys.filter((k) => re.test(k)).forEach((k) => {
          const under = /^(shore)/.test(k) ? 'terrain_water_a_0' : /^(bank|blend|road)/.test(k) ? 'terrain_grass_0' : /^bridge/.test(k) ? 'terrain_water_a_0' : null;
          g.appendChild(fig(k, Math.min(zoom + 1, 4), under));
        });
      }
    } else if (view === 'nature') {
      const g = section('Vegetation, props and shadows');
      keys.filter((k) => D.frames[k].a === 'nature').forEach((k) => g.appendChild(fig(k, Math.min(zoom + 1, 4), 'terrain_grass_0')));
    } else {
      const wrap = document.createElement('div'); wrap.className = 'ramps'; main.appendChild(wrap);
      for (const [name, tones] of Object.entries(D.ramps)) {
        const row = document.createElement('div');
        const l = document.createElement('label'); l.textContent = name; row.appendChild(l);
        const sw = document.createElement('span'); sw.className = 'swatches';
        tones.forEach((hex, i) => { const s = document.createElement('span'); s.style.background = '#' + hex; s.title = 'tone ' + i + ' #' + hex; sw.appendChild(s); });
        row.appendChild(sw); wrap.appendChild(row);
      }
    }
    document.body.dataset.ready = '1';
  }).catch((e) => { main.textContent = 'Preview failed: ' + e.message; });
})();
