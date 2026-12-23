import { canAfford, negate, pctOf } from './bundle.ts';
import { addBuilding, canPlace, computeMetrics, dailyDividend, removeBuilding } from './city.ts';
import type { City, Metrics } from './city.ts';
import { ingest, newContribState } from './contributions.ts';
import type { ContribState, ContributionEvent, IngestResult } from './contributions.ts';
import { Ledger } from './ledger.ts';
import { newCity } from './city.ts';
import type { BuildingId, EconomyConfig, PartialBundle } from './types.ts';

export type ActionResult = { ok: true; uid?: number } | { ok: false; code: string };

export function levelForXp(cfg: EconomyConfig, xp: number, scalePct = 100): number {
  let lvl = 1;
  for (const l of cfg.levels) if (xp >= pctOf(l.xpRequired, scalePct)) lvl = l.level;
  return lvl;
}

export function upgradeCost(cfg: EconomyConfig, id: BuildingId, currentLevel: number): PartialBundle {
  const def = cfg.buildings[id];
  const base = def.upgradeBaseCost ?? def.cost;
  const factor = Math.pow(def.upgradeCostMultiplier, Math.max(0, currentLevel));
  const scale = cfg.upgrades.costScalePct / 100;
  const out: PartialBundle = {};
  if (base.materials) out.materials = Math.round(base.materials * factor * scale);
  if (base.coins) out.coins = Math.round(base.coins * factor * scale);
  if (base.research) out.research = Math.round(base.research * factor * scale);
  const from = cfg.upgrades.researchPctOfCoinsFromLevel;
  if (from !== null && currentLevel + 1 >= from && out.coins) {
    out.research = (out.research ?? 0) + pctOf(out.coins, cfg.upgrades.researchPctOfCoins);
  }
  return out;
}

/**
 * One city plus its ledger. Every balance change goes through the ledger, so a rejected action
 * leaves the balance untouched and a replayed key is a no-op.
 */
export class Player {
  readonly cfg: EconomyConfig;
  readonly city: City;
  readonly ledger: Ledger;
  readonly contrib: ContribState = newContribState();
  level = 1;
  day = 0;
  private readonly levelScalePct: number;
  private readonly buildXpCounts = new Map<string, number>();
  private readonly upgradeXpCounts = new Map<string, number>();
  private readonly rewardedLevels = new Set<number>([1]);
  private lastDividendDay = -1;
  lastIngest: IngestResult | null = null;

  constructor(cfg: EconomyConfig, levelScalePct = 100, opening = cfg.initialResources) {
    this.cfg = cfg;
    this.city = newCity(cfg);
    this.ledger = new Ledger(opening);
    this.levelScalePct = levelScalePct;
  }

  get balance() {
    return this.ledger.balance;
  }

  metrics(): Metrics {
    return computeMetrics(this.cfg, this.city);
  }

  /** Grants a bundle and then re-checks the city level (level-up rewards are themselves ledger grants). */
  grant(key: string, category: string, delta: PartialBundle): boolean {
    const r = this.ledger.apply(key, category, delta);
    if (!r.ok) return false;
    this.levelCheck();
    return true;
  }

  private levelCheck(): void {
    const target = levelForXp(this.cfg, this.balance.xp, this.levelScalePct);
    for (let l = this.level + 1; l <= target; l++) {
      if (this.rewardedLevels.has(l)) continue;
      this.rewardedLevels.add(l);
      const def = this.cfg.levels.find((x) => x.level === l);
      if (def) this.ledger.apply(`level:${l}`, 'level_reward', def.reward);
    }
    this.level = Math.max(this.level, target);
  }

  sync(events: readonly ContributionEvent[], day: number): IngestResult {
    const res = ingest(this.cfg, this.contrib, events, day);
    for (const g of res.grants) this.grant(g.key, g.category, g.reward);
    this.lastIngest = res;
    return res;
  }

  /** Settles passive yield for every unsettled day up to `day`, newest-first limited by maxCatchUpDays. */
  settleDividends(day: number): void {
    const div = this.cfg.dividends;
    if (!div) return;
    const from = Math.max(this.lastDividendDay + 1, day - div.maxCatchUpDays + 1);
    for (let d = from; d <= day; d++) {
      const gain = dailyDividend(div, this.metrics(), this.level);
      this.grant(`dividend:${d}`, 'dividend', gain);
    }
    this.lastDividendDay = day;
  }

  /** XP the next build/upgrade would earn under the current policy, without recording it. */
  previewXp(kind: 'build' | 'upgrade', id: BuildingId, level: number): number {
    return this.xpFor(kind, id, level, false);
  }

  private xpFor(kind: 'build' | 'upgrade', id: BuildingId, level: number, commit = true): number {
    const def = this.cfg.buildings[id];
    if (kind === 'build') {
      const base = def.xpOnBuild;
      if (this.cfg.buildXp.mode === 'every_build') return base;
      const n = this.buildXpCounts.get(id) ?? 0;
      if (commit) this.buildXpCounts.set(id, n + 1);
      return n < this.cfg.buildXp.firstN ? base : 0;
    }
    const base = def.xpOnUpgrade;
    if (this.cfg.upgradeXp.mode === 'every') return base;
    const k = `${id}:${level}`;
    const n = this.upgradeXpCounts.get(k) ?? 0;
    if (commit) this.upgradeXpCounts.set(k, n + 1);
    return n < this.cfg.upgradeXp.firstN ? base : 0;
  }

  build(id: BuildingId, x: number, y: number, tag: string): ActionResult {
    const def = this.cfg.buildings[id];
    if (this.level < def.unlockLevel) return { ok: false, code: 'LOCKED_BUILDING' };
    if (!canPlace(this.city, def, x, y)) return { ok: false, code: 'INVALID_TILE' };
    if (!canAfford(this.balance, def.cost)) return { ok: false, code: 'INSUFFICIENT_RESOURCES' };
    const key = `build:${tag}`;
    if (this.ledger.has(key)) return { ok: false, code: 'DUPLICATE_KEY' };
    const xp = this.xpFor('build', id, 1);
    const r = this.ledger.apply(key, 'build', { ...negate(def.cost), xp });
    if (!r.ok) return { ok: false, code: r.code };
    const p = addBuilding(this.cfg, this.city, id, x, y, 1);
    this.levelCheck();
    return { ok: true, uid: p.uid };
  }

  canUpgrade(uid: number): ActionResult {
    const b = this.city.buildings.get(uid);
    if (!b) return { ok: false, code: 'BUILDING_NOT_FOUND' };
    const def = this.cfg.buildings[b.def];
    if (b.level >= def.maxLevel) return { ok: false, code: 'MAX_LEVEL' };
    const need = this.cfg.upgrades.requiredCityLevel[b.level + 1] ?? 1;
    const thNeed = b.def === 'town_hall' ? (this.cfg.upgrades.townHallRequiredCityLevel[b.level + 1] ?? 1) : 1;
    if (this.level < Math.max(need, thNeed)) return { ok: false, code: 'LEVEL_REQUIRED' };
    if (!canAfford(this.balance, upgradeCost(this.cfg, b.def, b.level))) return { ok: false, code: 'INSUFFICIENT_RESOURCES' };
    return { ok: true, uid };
  }

  upgrade(uid: number): ActionResult {
    const check = this.canUpgrade(uid);
    if (!check.ok) return check;
    const b = this.city.buildings.get(uid);
    if (!b) return { ok: false, code: 'BUILDING_NOT_FOUND' };
    const cost = upgradeCost(this.cfg, b.def, b.level);
    const xp = this.xpFor('upgrade', b.def, b.level + 1);
    const r = this.ledger.apply(`upgrade:${uid}:${b.level + 1}`, 'upgrade', { ...negate(cost), xp });
    if (!r.ok) return { ok: false, code: r.code };
    b.level += 1;
    this.levelCheck();
    return { ok: true, uid };
  }

  demolish(uid: number): ActionResult {
    const b = this.city.buildings.get(uid);
    if (!b) return { ok: false, code: 'BUILDING_NOT_FOUND' };
    const def = this.cfg.buildings[b.def];
    if (!def.demolishable) return { ok: false, code: 'NOT_DEMOLISHABLE' };
    const rf = this.cfg.refunds;
    const refund: PartialBundle = {
      materials: pctFloor(def.cost.materials ?? 0, rf.materialsPct),
      coins: pctFloor(def.cost.coins ?? 0, rf.coinsPct),
      research: pctFloor(def.cost.research ?? 0, rf.researchPct),
    };
    const r = this.ledger.apply(`demolish:${uid}`, 'refund', refund);
    if (!r.ok) return { ok: false, code: r.code };
    removeBuilding(this.cfg, this.city, uid);
    return { ok: true };
  }

  civicBuilt = 0;

  nextCivicCost(): PartialBundle | null {
    const c = this.cfg.civicProjects;
    if (!c || this.civicBuilt >= c.count || this.level < c.requiredCityLevel) return null;
    const f = Math.pow(c.growthPct / 100, this.civicBuilt);
    const out: PartialBundle = {};
    for (const k of ['materials', 'coins', 'research'] as const) if (c.baseCost[k]) out[k] = Math.round((c.baseCost[k] as number) * f);
    return out;
  }

  buyCivic(): ActionResult {
    const cost = this.nextCivicCost();
    if (!cost) return { ok: false, code: 'NO_CIVIC_PROJECT' };
    const r = this.ledger.apply(`civic:${this.civicBuilt}`, 'civic', negate(cost));
    if (!r.ok) return { ok: false, code: r.code };
    this.civicBuilt += 1;
    return { ok: true };
  }

  nextExpansion() {
    return this.cfg.expansion.find((t) => t.size > this.city.unlocked) ?? null;
  }

  expand(): ActionResult {
    const tier = this.nextExpansion();
    if (!tier) return { ok: false, code: 'MAX_EXPANSION' };
    if (this.level < tier.requiredLevel) return { ok: false, code: 'LEVEL_REQUIRED' };
    if (!canAfford(this.balance, tier.cost)) return { ok: false, code: 'INSUFFICIENT_RESOURCES' };
    const r = this.ledger.apply(`expand:${tier.size}`, 'expand', negate(tier.cost));
    if (!r.ok) return { ok: false, code: r.code };
    this.city.unlocked = tier.size;
    return { ok: true };
  }
}

function pctFloor(v: number, pct: number): number {
  return Math.floor((v * pct) / 100);
}


