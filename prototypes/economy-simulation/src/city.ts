import type { BuildingDef, BuildingId, DividendConfig, EconomyConfig, Terrain } from './types.ts';
import { emptyBundle } from './types.ts';
import type { Bundle } from './types.ts';

export interface Placed {
  uid: number;
  def: BuildingId;
  x: number;
  y: number;
  level: number;
}

export interface City {
  gridMax: number;
  unlocked: number;
  terrain: Terrain[];
  occ: Int32Array; // tile -> uid, 0 = free
  buildings: Map<number, Placed>;
  nextUid: number;
}

// River copied from src/game-rules/worldFactory.ts so terrain-limited placement matches production.
const RIVER: Array<[number, number]> = [
  [11, 0], [11, 1], [11, 2], [10, 3], [11, 3], [10, 4], [10, 5], [10, 6], [10, 7],
  [10, 8], [11, 8], [11, 9], [11, 10], [12, 11], [12, 12], [12, 13], [12, 14], [12, 15],
];

export function buildTerrain(gridMax: number): Terrain[] {
  const river = new Set(RIVER.map(([x, y]) => `${x},${y}`));
  const t: Terrain[] = [];
  for (let y = 0; y < gridMax; y++) {
    for (let x = 0; x < gridMax; x++) {
      let terr: Terrain = 'grass';
      if (river.has(`${x},${y}`)) terr = 'water';
      else {
        const adj = river.has(`${x - 1},${y}`) || river.has(`${x + 1},${y}`) || river.has(`${x},${y - 1}`) || river.has(`${x},${y + 1}`);
        if (adj && (x + y) % 3 === 0) terr = 'sand';
      }
      if (x >= 6 && x <= 7 && y >= 6 && y <= 7) terr = 'stone';
      t.push(terr);
    }
  }
  return t;
}

export function newCity(cfg: EconomyConfig, unlocked = 12): City {
  const g = cfg.sim.gridMax;
  const city: City = {
    gridMax: g,
    unlocked,
    terrain: buildTerrain(g),
    occ: new Int32Array(g * g),
    buildings: new Map(),
    nextUid: 1,
  };
  addBuilding(cfg, city, 'town_hall', cfg.sim.townHall.x, cfg.sim.townHall.y, 1);
  return city;
}

export function inUnlocked(city: City, x: number, y: number): boolean {
  const off = (city.gridMax - city.unlocked) >> 1;
  return x >= off && y >= off && x < off + city.unlocked && y < off + city.unlocked;
}

export function canPlace(city: City, def: BuildingDef, x: number, y: number): boolean {
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!inUnlocked(city, tx, ty)) return false;
      const i = ty * city.gridMax + tx;
      if (city.occ[i] !== 0) return false;
      if (!def.allowedTerrain.includes(city.terrain[i])) return false;
    }
  }
  return true;
}

export function addBuilding(cfg: EconomyConfig, city: City, id: BuildingId, x: number, y: number, level: number): Placed {
  const def = cfg.buildings[id];
  const p: Placed = { uid: city.nextUid++, def: id, x, y, level };
  city.buildings.set(p.uid, p);
  for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) city.occ[(y + dy) * city.gridMax + x + dx] = p.uid;
  return p;
}

export function removeBuilding(cfg: EconomyConfig, city: City, uid: number): void {
  const p = city.buildings.get(uid);
  if (!p) return;
  const def = cfg.buildings[p.def];
  for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) city.occ[(p.y + dy) * city.gridMax + p.x + dx] = 0;
  city.buildings.delete(uid);
}

export interface Metrics {
  population: number;
  capacity: number;
  jobs: number;
  workforce: number;
  happiness: number;
  /** Effective (after connectivity, staffing, power and happiness) values. */
  productivity: number;
  prosperity: number;
  powerProduced: number;
  powerUsed: number;
  powerSatisfactionPct: number;
  coveragePct: { park: number; library: number; community: number };
  connectedPct: number;
  employmentPct: number;
  staffingPct: number;
  buildingCount: number;
  roadCount: number;
  upgradedCount: number;
}

function levelScale(def: BuildingDef, level: number): number {
  return 1 + Math.max(0, level - 1) * def.upgradeEffectMultiplier;
}

function effects(def: BuildingDef, level: number) {
  const s = levelScale(def, level);
  return {
    population: Math.round(def.population * s),
    happiness: Math.round(def.happiness * s),
    productivity: Math.round(def.productivity * s),
    prosperity: Math.round(def.prosperity * s),
    jobs: Math.round(def.jobs * s),
    // Consumption grows slower than output (production rule).
    powerDelta: def.powerDelta > 0 ? Math.round(def.powerDelta * s) : Math.round(def.powerDelta * (1 + Math.max(0, level - 1) * 0.25)),
  };
}

export function connectedRoadSet(cfg: EconomyConfig, city: City): Set<number> {
  const g = city.gridMax;
  const th = [...city.buildings.values()].find((b) => b.def === 'town_hall');
  const roads = new Set<number>();
  for (const b of city.buildings.values()) if (cfg.buildings[b.def].isPath) roads.add(b.y * g + b.x);
  const out = new Set<number>();
  if (!th) return out;
  const thDef = cfg.buildings.town_hall;
  const queue: number[] = [];
  const touch = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= g || y >= g) return;
    const i = y * g + x;
    if (roads.has(i) && !out.has(i)) {
      out.add(i);
      queue.push(i);
    }
  };
  for (let dx = 0; dx < thDef.w; dx++) {
    touch(th.x + dx, th.y - 1);
    touch(th.x + dx, th.y + thDef.h);
  }
  for (let dy = 0; dy < thDef.h; dy++) {
    touch(th.x - 1, th.y + dy);
    touch(th.x + thDef.w, th.y + dy);
  }
  while (queue.length) {
    const i = queue.pop() as number;
    const x = i % g;
    const y = (i - x) / g;
    touch(x + 1, y);
    touch(x - 1, y);
    touch(x, y + 1);
    touch(x, y - 1);
  }
  return out;
}

function footprintAdjacent(city: City, def: BuildingDef, b: Placed, pred: (i: number) => boolean): boolean {
  const g = city.gridMax;
  const test = (x: number, y: number) => x >= 0 && y >= 0 && x < g && y < g && pred(y * g + x);
  for (let dx = 0; dx < def.w; dx++) if (test(b.x + dx, b.y - 1) || test(b.x + dx, b.y + def.h)) return true;
  for (let dy = 0; dy < def.h; dy++) if (test(b.x - 1, b.y + dy) || test(b.x + def.w, b.y + dy)) return true;
  return false;
}

export function computeMetrics(cfg: EconomyConfig, city: City): Metrics {
  const sim = cfg.sim;
  const roadsConn = connectedRoadSet(cfg, city);
  const thUid = [...city.buildings.values()].find((b) => b.def === 'town_hall')?.uid ?? -1;

  let buildingCount = 0;
  let roadCount = 0;
  let upgradedCount = 0;
  let connectedBuildings = 0;
  const list: Array<{ b: Placed; def: BuildingDef; connected: boolean; fx: ReturnType<typeof effects> }> = [];
  for (const b of city.buildings.values()) {
    const def = cfg.buildings[b.def];
    if (def.isPath) roadCount++;
    else buildingCount++;
    if (b.level > 1) upgradedCount++;
    const connected =
      def.isPath ||
      b.uid === thUid ||
      footprintAdjacent(city, def, b, (i) => roadsConn.has(i) || city.occ[i] === thUid);
    if (connected && !def.isPath) connectedBuildings++;
    list.push({ b, def, connected, fx: effects(def, b.level) });
  }

  let powerProduced = 0;
  let powerUsed = 0;
  for (const e of list) {
    if (e.fx.powerDelta >= 0) powerProduced += e.fx.powerDelta;
    else powerUsed += -e.fx.powerDelta;
  }
  const balance = powerProduced - powerUsed;

  if (sim.metricsModel === 'production_sum') {
    let population = 0;
    let happiness = 42;
    let productivity = 0;
    let prosperity = 0;
    for (const e of list) {
      population += e.fx.population;
      happiness += e.fx.happiness;
      productivity += e.fx.productivity;
      prosperity += e.fx.prosperity;
    }
    if (balance < 0) {
      happiness += Math.max(-20, balance * 2);
      productivity = Math.round(productivity * 0.85);
    }
    if (roadCount >= 8) happiness += 4;
    return {
      population,
      capacity: population,
      jobs: 0,
      workforce: 0,
      happiness: Math.max(0, Math.min(100, happiness)),
      productivity,
      prosperity,
      powerProduced,
      powerUsed,
      powerSatisfactionPct: powerUsed === 0 ? 100 : Math.min(100, Math.floor((powerProduced * 100) / powerUsed)),
      coveragePct: { park: 0, library: 0, community: 0 },
      connectedPct: 100,
      employmentPct: 100,
      staffingPct: 100,
      buildingCount,
      roadCount,
      upgradedCount,
    };
  }

  const discPct = sim.disconnectedEffectPct;
  const factor = (connected: boolean) => (connected ? 1 : discPct / 100);
  const powerSat = powerUsed === 0 ? 1 : Math.min(1, powerProduced / powerUsed);

  // Services: doubled-coordinate Manhattan distance between footprint centres.
  const services: Array<{ kind: 'park' | 'library' | 'community'; cx2: number; cy2: number; r2: number }> = [];
  for (const e of list) {
    if (!e.connected) continue;
    const kind = e.b.def === 'park' ? 'park' : e.b.def === 'library' ? 'library' : e.b.def === 'community_center' || e.b.def === 'town_hall' ? 'community' : null;
    if (!kind) continue;
    services.push({ kind, cx2: 2 * e.b.x + e.def.w - 1, cy2: 2 * e.b.y + e.def.h - 1, r2: 2 * (sim.radius[kind] + e.b.level - 1) });
  }

  let capacity = 0;
  let jobs = 0;
  const cov = { park: 0, library: 0, community: 0 };
  for (const e of list) {
    const cap = e.fx.population * factor(e.connected);
    capacity += cap;
    jobs += e.fx.jobs * factor(e.connected);
    if (cap > 0 && e.connected) {
      const cx2 = 2 * e.b.x + e.def.w - 1;
      const cy2 = 2 * e.b.y + e.def.h - 1;
      for (const kind of ['park', 'library', 'community'] as const) {
        if (services.some((s) => s.kind === kind && Math.abs(s.cx2 - cx2) + Math.abs(s.cy2 - cy2) <= s.r2)) cov[kind] += cap;
      }
    }
  }
  capacity = Math.floor(capacity);
  jobs = Math.floor(jobs);
  const covPct = {
    park: capacity > 0 ? cov.park / capacity : 0,
    library: capacity > 0 ? cov.library / capacity : 0,
    community: capacity > 0 ? cov.community / capacity : 0,
  };
  const connectedShare = buildingCount > 0 ? connectedBuildings / buildingCount : 1;
  const workersAtFullOccupancy = (capacity * sim.workforcePct) / 100;
  const unemploymentShare = workersAtFullOccupancy > 0 ? Math.max(0, 1 - jobs / workersAtFullOccupancy) : 0;

  const h = sim.happiness;
  const happinessRaw =
    h.base + h.park * covPct.park + h.library * covPct.library + h.community * covPct.community + h.power * powerSat + h.roads * connectedShare - h.unemploymentMax * unemploymentShare;
  const happiness = Math.max(0, Math.min(100, Math.floor(happinessRaw)));

  const occupancy = (sim.occupancyMinPct + ((100 - sim.occupancyMinPct) * happiness) / 100) / 100;
  const population = Math.floor(capacity * occupancy);
  const workforce = Math.floor((population * sim.workforcePct) / 100);
  const staffing = jobs > 0 ? Math.min(1, workforce / jobs) : 1;
  const employment = workforce > 0 ? Math.min(1, jobs / workforce) : 0;
  const hm = sim.happinessMultiplierPct;
  const happinessMult = (hm.min + ((hm.max - hm.min) * happiness) / 100) / 100;
  const powerFactor = (sim.powerFloorPct + ((100 - sim.powerFloorPct) * powerSat * 100) / 100) / 100;

  let rawProd = 0;
  let rawPros = 0;
  for (const e of list) {
    rawProd += e.fx.productivity * factor(e.connected);
    rawPros += e.fx.prosperity * factor(e.connected);
  }
  const productivity = Math.floor(rawProd * staffing * powerFactor * happinessMult);
  const prosperity = Math.floor(rawPros * (0.5 + 0.5 * employment) * happinessMult);

  return {
    population,
    capacity,
    jobs,
    workforce,
    happiness,
    productivity,
    prosperity,
    powerProduced,
    powerUsed,
    powerSatisfactionPct: Math.floor(powerSat * 100),
    coveragePct: { park: Math.floor(covPct.park * 100), library: Math.floor(covPct.library * 100), community: Math.floor(covPct.community * 100) },
    connectedPct: Math.floor(connectedShare * 100),
    employmentPct: Math.floor(employment * 100),
    staffingPct: Math.floor(staffing * 100),
    buildingCount,
    roadCount,
    upgradedCount,
  };
}

/** One day of passive city yield, capped by city level. Zero when the config has no dividends. */
export function dailyDividend(div: DividendConfig | null, m: Metrics, cityLevel: number): Bundle {
  if (!div) return emptyBundle();
  const cap = div.capsByLevel[Math.min(cityLevel, div.capsByLevel.length) - 1];
  return {
    coins: Math.min(cap.coins, Math.floor((m.prosperity * div.coinsPerProsperityPct) / 100)),
    materials: Math.min(cap.materials, Math.floor((m.productivity * div.materialsPerProductivityPct) / 100)),
    research: Math.min(cap.research, Math.floor((m.productivity * div.researchPerProductivityPct) / 100)),
    xp: 0,
  };
}

export { footprintAdjacent };
