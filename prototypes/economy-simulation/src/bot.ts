import { bundleValue, canAfford } from './bundle.ts';
import { addBuilding, canPlace, computeMetrics, connectedRoadSet, inUnlocked, removeBuilding } from './city.ts';
import type { Metrics } from './city.ts';
import { upgradeCost } from './player.ts';
import type { Player } from './player.ts';
import { RESOURCE_KEYS } from './types.ts';
import type { BuildingId, PartialBundle, ResourceKey } from './types.ts';

/**
 * Deterministic "competent player": each step takes the affordable action with the best
 * utility-per-cost. The utility uses fixed weights (not config values) so the same bot plays
 * every config and results stay comparable.
 */
const COST_WEIGHT = { materials: 1, coins: 1, research: 2, xp: 0 };
const PAYBACK_DAYS = 20;
const XP_VALUE = 0.8;
const MAX_ACTIONS_PER_DAY = 8;
const MIN_SCORE = 0.05;

const SKIP: ReadonlySet<BuildingId> = new Set(['road', 'bridge', 'town_hall']);

function utility(m: Metrics): number {
  return 0.36 * m.prosperity + 0.56 * m.productivity + 0.1 * m.population + 0.2 * Math.min(m.happiness, 85);
}

interface Plan {
  x: number;
  y: number;
  roads: Array<[number, number]>;
}

const ROADABLE = ['grass', 'sand', 'stone'];

/** Roads only go on a fixed lattice so buildings can never wall off the network's growth frontier. */
const isLane = (x: number, y: number) => x % 4 === 1 || y % 4 === 1;
const touchesLane = (x: number, y: number, w: number, h: number) => {
  for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) if (isLane(x + dx, y + dy)) return true;
  return false;
};

export function findPlacement(player: Player, id: BuildingId): Plan | null {
  const { cfg, city } = player;
  const def = cfg.buildings[id];
  const g = city.gridMax;
  const connected = connectedRoadSet(cfg, city);
  const th = [...city.buildings.values()].find((b) => b.def === 'town_hall');
  if (!th) return null;
  const thUid = th.uid;
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < g && y < g && isLane(x, y) && inUnlocked(city, x, y) && city.occ[y * g + x] === 0 && ROADABLE.includes(city.terrain[y * g + x]);
  const isRoot = (x: number, y: number) => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g || ny >= g) continue;
      const i = ny * g + nx;
      if (connected.has(i) || city.occ[i] === thUid) return true;
    }
    return false;
  };
  const dist = new Int32Array(g * g).fill(-1);
  const parent = new Int32Array(g * g).fill(-1);
  const queue: number[] = [];
  for (let y = 0; y < g; y++) {
    for (let x = 0; x < g; x++) {
      if (free(x, y) && isRoot(x, y)) {
        dist[y * g + x] = 1;
        queue.push(y * g + x);
      }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    const x = i % g;
    const y = (i - x) / g;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (free(x + dx, y + dy) && dist[(y + dy) * g + x + dx] === -1) {
        dist[(y + dy) * g + x + dx] = dist[i] + 1;
        parent[(y + dy) * g + x + dx] = i;
        queue.push((y + dy) * g + x + dx);
      }
    }
  }

  const cx = th.x + 1;
  const cy = th.y + 1;
  let best: { score: number; plan: Plan } | null = null;
  for (let y = 0; y < g; y++) {
    for (let x = 0; x < g; x++) {
      if (!canPlace(city, def, x, y)) continue;
      if (touchesLane(x, y, def.w, def.h)) continue;
      const inF = (tx: number, ty: number) => tx >= x && ty >= y && tx < x + def.w && ty < y + def.h;
      let roads: Array<[number, number]> | null = null;
      let touching = false;
      const adj: Array<[number, number]> = [];
      for (let dx = 0; dx < def.w; dx++) adj.push([x + dx, y - 1], [x + dx, y + def.h]);
      for (let dy = 0; dy < def.h; dy++) adj.push([x - 1, y + dy], [x + def.w, y + dy]);
      for (const [ax, ay] of adj) {
        if (ax < 0 || ay < 0 || ax >= g || ay >= g) continue;
        const i = ay * g + ax;
        if (connected.has(i) || city.occ[i] === thUid) touching = true;
      }
      if (touching) roads = [];
      else {
        for (const [ax, ay] of adj) {
          if (ax < 0 || ay < 0 || ax >= g || ay >= g) continue;
          let i = ay * g + ax;
          if (dist[i] < 1) continue;
          const path: Array<[number, number]> = [];
          let ok = true;
          while (i !== -1) {
            const px = i % g;
            const py = (i - px) / g;
            if (inF(px, py)) {
              ok = false;
              break;
            }
            path.push([px, py]);
            i = parent[i];
          }
          if (ok && (roads === null || path.length < roads.length)) roads = path.reverse();
        }
      }
      if (roads === null) continue;
      const score = roads.length * 100 + Math.abs(x + def.w / 2 - cx) + Math.abs(y + def.h / 2 - cy) + (y * g + x) * 1e-4;
      if (best === null || score < best.score) best = { score, plan: { x, y, roads } };
    }
  }
  return best ? best.plan : null;
}

type Candidate =
  | { kind: 'build'; id: BuildingId; plan: Plan; cost: PartialBundle; score: number }
  | { kind: 'upgrade'; uid: number; cost: PartialBundle; score: number };

function costValue(cost: PartialBundle): number {
  return Math.max(1, bundleValue(cost, COST_WEIGHT));
}

export function evaluate(player: Player): Candidate[] {
  const { cfg, city } = player;
  const base = utility(computeMetrics(cfg, city));
  const roadDef = cfg.buildings.road;
  const out: Candidate[] = [];

  for (const id of Object.keys(cfg.buildings) as BuildingId[]) {
    const def = cfg.buildings[id];
    if (SKIP.has(id) || def.unlockLevel > player.level) continue;
    const plan = findPlacement(player, id);
    if (!plan) continue;
    const cost: PartialBundle = { ...def.cost };
    for (const k of RESOURCE_KEYS) cost[k] = (def.cost[k] ?? 0) + (roadDef.cost[k] ?? 0) * plan.roads.length;
    const temp: number[] = [];
    for (const [rx, ry] of plan.roads) temp.push(addBuilding(cfg, city, 'road', rx, ry, 1).uid);
    temp.push(addBuilding(cfg, city, id, plan.x, plan.y, 1).uid);
    const gain = utility(computeMetrics(cfg, city)) - base;
    for (const uid of temp) removeBuilding(cfg, city, uid);
    const xp = player.previewXp('build', id, 1);
    out.push({ kind: 'build', id, plan, cost, score: (PAYBACK_DAYS * gain + XP_VALUE * xp) / costValue(cost) });
  }

  for (const b of city.buildings.values()) {
    const def = cfg.buildings[b.def];
    if (b.level >= def.maxLevel || def.isPath) continue;
    const need = cfg.upgrades.requiredCityLevel[b.level + 1] ?? 1;
    const thNeed = b.def === 'town_hall' ? (cfg.upgrades.townHallRequiredCityLevel[b.level + 1] ?? 1) : 1;
    if (player.level < Math.max(need, thNeed)) continue;
    const cost = upgradeCost(cfg, b.def, b.level);
    b.level += 1;
    const gain = utility(computeMetrics(cfg, city)) - base;
    b.level -= 1;
    const xp = player.previewXp('upgrade', b.def, b.level + 1);
    out.push({ kind: 'upgrade', uid: b.uid, cost, score: (PAYBACK_DAYS * gain + XP_VALUE * xp) / costValue(cost) });
  }
  return out.sort((a, b) => b.score - a.score);
}

export interface BotDay {
  actions: number;
  /** Resources the best-scoring unaffordable action lacked at the end of the day. */
  blockedBy: ResourceKey[];
  /** True when something worth buying existed but nothing could be afforded. */
  stalled: boolean;
  /** No action with positive value remains: the city is complete for this player model. */
  done: boolean;
}

export function playDay(player: Player): BotDay {
  let actions = 0;
  let uidTag = 0;
  for (; actions < MAX_ACTIONS_PER_DAY; ) {
    const cands = evaluate(player);
    const pick = cands.find((c) => c.score > MIN_SCORE && canAfford(player.balance, c.cost));
    if (!pick) {
      // Expansion when land runs out.
      const tier = player.nextExpansion();
      const builds = cands.filter((c) => c.kind === 'build').length;
      const civic = player.nextCivicCost();
      const anythingWorthBuying = cands.some((c) => c.score > MIN_SCORE);
      if (civic && !anythingWorthBuying && canAfford(player.balance, civic) && player.buyCivic().ok) {
        actions++;
        continue;
      }
      if (tier && builds < 6 && player.level >= tier.requiredLevel && canAfford(player.balance, tier.cost) && player.expand().ok) {
        actions++;
        continue;
      }
      break;
    }
    if (pick.kind === 'upgrade') {
      if (!player.upgrade(pick.uid).ok) break;
    } else {
      let ok = true;
      for (const [rx, ry] of pick.plan.roads) {
        if (!player.build('road', rx, ry, `${player.day}:${uidTag++}:r`).ok) {
          ok = false;
          break;
        }
      }
      if (!ok || !player.build(pick.id, pick.plan.x, pick.plan.y, `${player.day}:${uidTag++}:${pick.id}`).ok) break;
    }
    actions++;
  }

  const cands = evaluate(player);
  const top = cands.find((c) => c.score > MIN_SCORE);
  const blockedBy: ResourceKey[] = [];
  let stalled = false;
  if (top && !canAfford(player.balance, top.cost)) {
    stalled = true;
    for (const k of RESOURCE_KEYS) if (k !== 'xp' && player.balance[k] < (top.cost[k] ?? 0)) blockedBy.push(k);
  }
  return { actions, blockedBy, stalled, done: top === undefined && player.nextExpansion() === null && player.level >= player.cfg.levels.length && player.nextCivicCost() === null };
}


