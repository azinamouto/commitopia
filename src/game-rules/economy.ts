import type {
  ActionFailure,
  BuildingId,
  CityMetrics,
  CityState,
  ContributionEventInput,
  ResourceBundle,
  LedgerFailureCode,
  LedgerPosting,
  RuleResult,
  SyncSummary,
} from '../contracts';
import {
  ACHIEVEMENTS,
  BUILDING_DEFINITIONS,
  CONTRIBUTION_REWARD_RULES,
  DEMOLISH_REFUND_PCT,
  INITIAL_UNLOCKED_GRID_SIZE,
  METRIC_RULES,
  EMPTY_RESOURCES,
  EXPANSION_TIERS,
  GAME_RULES_VERSION,
  LEVEL_THRESHOLDS,
  getEffectiveBuildingEffects,
  getUpgradeCost,
} from './definitions';
import { postToLedger } from './ledger';
import { getTileAt, validateFootprintPlacement } from './placement';

export function hasEnoughResources(
  balance: ResourceBundle,
  cost: Partial<ResourceBundle>,
): boolean {
  return (
    balance.materials >= (cost.materials ?? 0) &&
    balance.coins >= (cost.coins ?? 0) &&
    balance.research >= (cost.research ?? 0) &&
    balance.xp >= (cost.xp ?? 0)
  );
}

export function applyResourceDelta(
  balance: ResourceBundle,
  delta: Partial<ResourceBundle>,
): ResourceBundle | null {
  const next: ResourceBundle = {
    materials: balance.materials + (delta.materials ?? 0),
    coins: balance.coins + (delta.coins ?? 0),
    research: balance.research + (delta.research ?? 0),
    xp: balance.xp + (delta.xp ?? 0),
  };
  if (next.materials < 0 || next.coins < 0 || next.research < 0 || next.xp < 0) {
    return null;
  }
  return next;
}

export function negateCost(cost: Partial<ResourceBundle>): Partial<ResourceBundle> {
  const delta: Partial<ResourceBundle> = {};
  if (cost.materials) delta.materials = -cost.materials;
  if (cost.coins) delta.coins = -cost.coins;
  if (cost.research) delta.research = -cost.research;
  if (cost.xp) delta.xp = -cost.xp;
  return delta;
}

export function getLevelForXp(xp: number): number {
  let lvl = 1;
  for (const tier of LEVEL_THRESHOLDS) {
    if (xp >= tier.xpRequired) {
      lvl = tier.level;
    }
  }
  return lvl;
}

export function getLevelProgress(xp: number): {
  level: number;
  title: string;
  currentXp: number;
  currentFloor: number;
  nextThreshold: number | null;
  ratio: number;
} {
  const level = getLevelForXp(xp);
  const current = LEVEL_THRESHOLDS.find((t) => t.level === level) ?? LEVEL_THRESHOLDS[0];
  const next = LEVEL_THRESHOLDS.find((t) => t.level === level + 1) ?? null;
  if (!next) {
    return {
      level,
      title: current.title,
      currentXp: xp,
      currentFloor: current.xpRequired,
      nextThreshold: null,
      ratio: 1,
    };
  }
  const span = Math.max(1, next.xpRequired - current.xpRequired);
  return {
    level,
    title: current.title,
    currentXp: xp,
    currentFloor: current.xpRequired,
    nextThreshold: next.xpRequired,
    ratio: Math.max(0, Math.min(1, (xp - current.xpRequired) / span)),
  };
}

export function computeCityMetrics(state: CityState): CityMetrics {
  let population = 0;
  let happiness: number = METRIC_RULES.baseHappiness;
  let productivity = 0;
  let prosperity = 0;
  let powerProduced = 0;
  let powerUsed = 0;
  let roadsCount = 0;
  let upgradedCount = 0;
  let buildingsCount = 0;

  for (const b of state.buildings) {
    const def = BUILDING_DEFINITIONS[b.definitionId];
    if (def.isPath) {
      roadsCount += 1;
    } else {
      buildingsCount += 1;
    }
    if (b.level > 1) upgradedCount += 1;

    if (b.status !== 'active') continue;
    const eff = getEffectiveBuildingEffects(def, b.level);
    population += eff.population;
    happiness += eff.happiness;
    productivity += eff.productivity;
    prosperity += eff.prosperity;
    if (eff.powerDelta >= 0) {
      powerProduced += eff.powerDelta;
    } else {
      powerUsed += Math.abs(eff.powerDelta);
    }
  }

  const powerBalance = powerProduced - powerUsed;
  if (powerBalance < 0) {
    happiness += Math.max(
      METRIC_RULES.powerShortfallHappinessFloor,
      powerBalance * METRIC_RULES.powerShortfallHappinessPerUnit,
    );
    productivity = Math.round((productivity * METRIC_RULES.powerShortfallProductivityPct) / 100);
  }
  if (roadsCount >= METRIC_RULES.roadsForHappinessBonus) {
    happiness += METRIC_RULES.roadsHappinessBonus;
  }

  return {
    population,
    happiness: Math.max(0, Math.min(100, happiness)),
    productivity,
    prosperity,
    powerProduced,
    powerUsed,
    powerBalance,
    buildingsCount,
    roadsCount,
    upgradedCount,
  };
}

export function evaluateAchievements(state: CityState): string[] {
  const metrics = computeCityMetrics(state);
  const unlocked = new Set(state.unlockedAchievements);

  for (const ach of ACHIEVEMENTS) {
    if (unlocked.has(ach.id)) continue;
    let value = 0;
    switch (ach.metric) {
      case 'buildings_count':
        value = metrics.buildingsCount;
        break;
      case 'city_level':
        value = state.level;
        break;
      case 'population':
        value = metrics.population;
        break;
      case 'roads_count':
        value = metrics.roadsCount;
        break;
      case 'synced_events':
        value = state.processedEventKeys.length;
        break;
      case 'upgraded_buildings':
        value = metrics.upgradedCount;
        break;
      case 'unlocked_grid':
        value = state.unlockedGridSize;
        break;
    }
    if (value >= ach.target) {
      unlocked.add(ach.id);
    }
  }

  return Array.from(unlocked);
}

/** Rewards are grants, so only a duplicate key can be refused (idempotent skip). Anything else is a bug. */
function mustGrant(state: CityState, posting: LedgerPosting): CityState {
  const r = postToLedger(state, posting);
  if (r.ok) return r.state;
  if (r.code === 'DUPLICATE_KEY') return state;
  throw new Error(`Ledger rejected grant ${posting.key}: ${r.code}`);
}

function withLevelCheck(state: CityState, nowIso: string): CityState {
  const newLevel = getLevelForXp(state.resources.xp);
  let working = state;

  if (newLevel > state.level) {
    for (let lvl = state.level + 1; lvl <= newLevel; lvl++) {
      const tier = LEVEL_THRESHOLDS.find((t) => t.level === lvl);
      if (!tier || Object.keys(tier.reward).length === 0) continue;
      working = mustGrant(working, {
        key: `level_up_${state.id}_${lvl}`,
        category: 'level_reward',
        delta: tier.reward,
        reason: `Level ${lvl} bonus (${tier.title})`,
        source: 'game_action',
        nowMs: Date.parse(nowIso),
      });
    }
  }

  const nextState: CityState = {
    ...working,
    level: newLevel,
    updatedAt: nowIso,
  };
  nextState.unlockedAchievements = evaluateAchievements(nextState);
  return nextState;
}

/**
 * A reused idempotency key means the action was already applied. The shared ActionFailure codes are an
 * API contract (ApiErrorCode derives from them), so a duplicate maps onto the existing code that says
 * "that state change is already in place" instead of adding a new one.
 */
function ledgerFailure(
  code: LedgerFailureCode,
  message: string,
  duplicateAs: ActionFailure['code'],
): ActionFailure {
  if (code === 'DUPLICATE_KEY') {
    return { ok: false, code: duplicateAs, message: 'This action was already applied.' };
  }
  return { ok: false, code: 'INSUFFICIENT_RESOURCES', message };
}

export function placeBuilding(
  state: CityState,
  definitionId: BuildingId,
  x: number,
  y: number,
  nowMs: number,
  buildingInstanceId?: string,
): RuleResult {
  const def = BUILDING_DEFINITIONS[definitionId];
  if (state.level < def.unlockLevel) {
    return {
      ok: false,
      code: 'LOCKED_BUILDING',
      message: `${def.name} unlocks at City Level ${def.unlockLevel}.`,
    };
  }

  const placement = validateFootprintPlacement(state, def, x, y);
  if (!placement.valid) {
    return {
      ok: false,
      code: placement.code ?? 'INVALID_TILE',
      message: placement.message ?? 'Cannot place building here.',
    };
  }

  if (!hasEnoughResources(state.resources, def.cost)) {
    return {
      ok: false,
      code: 'INSUFFICIENT_RESOURCES',
      message: `Not enough resources for ${def.name}.`,
    };
  }

  const delta: Partial<ResourceBundle> = {
    ...negateCost(def.cost),
    xp: (def.xpOnBuild ?? 0),
  };
  const nowIso = new Date(nowMs).toISOString();
  const id = buildingInstanceId ?? `bld_${definitionId}_${nowMs}_${x}_${y}`;
  const posted = postToLedger(state, {
    key: `build_${id}`,
    category: 'build',
    delta,
    reason: `Built ${def.name} at (${x}, ${y})`,
    source: 'game_action',
    nowMs,
  });
  if (!posted.ok) return ledgerFailure(posted.code, `Cannot pay for ${def.name}.`, 'OCCUPIED');
  const isInstant = def.buildDurationMs <= 0;

  // Clear natural decorations beneath constructed footprint
  const nextTiles = state.tiles.map((t) => {
    const inside =
      t.x >= x &&
      t.x < x + def.footprint.width &&
      t.y >= y &&
      t.y < y + def.footprint.height;
    return inside && t.decor ? { ...t, decor: null } : t;
  });

  const nextBuilding = {
    id,
    definitionId,
    x,
    y,
    level: 1,
    rotation: 0 as const,
    status: isInstant ? ('active' as const) : ('constructing' as const),
    buildStartedAt: nowMs,
    buildEndsAt: nowMs + def.buildDurationMs,
  };

  const nextState = withLevelCheck(
    {
      ...posted.state,
      tiles: nextTiles,
      buildings: [...state.buildings, nextBuilding],
    },
    nowIso,
  );

  return {
    ok: true,
    state: nextState,
    message: isInstant ? `Placed ${def.name}.` : `Constructing ${def.name}.`,
  };
}

export function completeFinishedConstructions(state: CityState, nowMs: number): {
  state: CityState;
  completedIds: string[];
} {
  const completedIds: string[] = [];
  let changed = false;

  const buildings = state.buildings.map((b) => {
    if (b.status === 'constructing' && nowMs >= b.buildEndsAt) {
      changed = true;
      completedIds.push(b.id);
      return { ...b, status: 'active' as const };
    }
    return b;
  });

  if (!changed) return { state, completedIds };

  const nextState: CityState = {
    ...state,
    buildings,
    updatedAt: new Date(nowMs).toISOString(),
  };
  nextState.unlockedAchievements = evaluateAchievements(nextState);
  return { state: nextState, completedIds };
}

export function relocateBuilding(
  state: CityState,
  buildingId: string,
  targetX: number,
  targetY: number,
  nowMs: number,
): RuleResult {
  const existing = state.buildings.find((b) => b.id === buildingId);
  if (!existing) {
    return { ok: false, code: 'BUILDING_NOT_FOUND', message: 'Building not found.' };
  }
  const def = BUILDING_DEFINITIONS[existing.definitionId];
  const check = validateFootprintPlacement(state, def, targetX, targetY, buildingId);
  if (!check.valid) {
    return {
      ok: false,
      code: check.code ?? 'INVALID_TILE',
      message: check.message ?? 'Cannot move building here.',
    };
  }

  const nextTiles = state.tiles.map((t) => {
    const inside =
      t.x >= targetX &&
      t.x < targetX + def.footprint.width &&
      t.y >= targetY &&
      t.y < targetY + def.footprint.height;
    return inside && t.decor ? { ...t, decor: null } : t;
  });

  const buildings = state.buildings.map((b) =>
    b.id === buildingId ? { ...b, x: targetX, y: targetY } : b,
  );

  return {
    ok: true,
    state: {
      ...state,
      tiles: nextTiles,
      buildings,
      updatedAt: new Date(nowMs).toISOString(),
    },
    message: `Moved ${def.name} to (${targetX}, ${targetY}).`,
  };
}

export function rotateBuilding(
  state: CityState,
  buildingId: string,
  nowMs: number,
): RuleResult {
  const existing = state.buildings.find((b) => b.id === buildingId);
  if (!existing) {
    return { ok: false, code: 'BUILDING_NOT_FOUND', message: 'Building not found.' };
  }
  const def = BUILDING_DEFINITIONS[existing.definitionId];
  if (!def.rotatable) {
    return { ok: false, code: 'NOT_ROTATABLE', message: `${def.name} cannot be rotated.` };
  }
  const nextRot = ((existing.rotation + 1) % 4) as 0 | 1 | 2 | 3;
  return {
    ok: true,
    state: {
      ...state,
      buildings: state.buildings.map((b) =>
        b.id === buildingId ? { ...b, rotation: nextRot } : b,
      ),
      updatedAt: new Date(nowMs).toISOString(),
    },
    message: `Rotated ${def.name}.`,
  };
}

export function upgradeBuilding(
  state: CityState,
  buildingId: string,
  nowMs: number,
): RuleResult {
  const existing = state.buildings.find((b) => b.id === buildingId);
  if (!existing) {
    return { ok: false, code: 'BUILDING_NOT_FOUND', message: 'Building not found.' };
  }
  if (existing.status === 'constructing') {
    return {
      ok: false,
      code: 'STILL_CONSTRUCTING',
      message: 'Finish construction before upgrading.',
    };
  }
  const def = BUILDING_DEFINITIONS[existing.definitionId];
  if (existing.level >= def.maxLevel) {
    return {
      ok: false,
      code: 'MAX_LEVEL',
      message: `${def.name} is already at maximum Level ${def.maxLevel}.`,
    };
  }
  const cost = getUpgradeCost(def, existing.level);
  if (!hasEnoughResources(state.resources, cost)) {
    return {
      ok: false,
      code: 'INSUFFICIENT_RESOURCES',
      message: `Not enough resources to upgrade ${def.name}.`,
    };
  }

  const delta: Partial<ResourceBundle> = {
    ...negateCost(cost),
    xp: def.xpOnUpgrade,
  };
  const nowIso = new Date(nowMs).toISOString();
  const nextLevel = existing.level + 1;
  const posted = postToLedger(state, {
    key: `upgrade_${buildingId}_${nextLevel}`,
    category: 'upgrade',
    delta,
    reason: `Upgraded ${def.name} to Lv ${nextLevel}`,
    source: 'game_action',
    nowMs,
  });
  if (!posted.ok) return ledgerFailure(posted.code, `Cannot pay to upgrade ${def.name}.`, 'MAX_LEVEL');
  const buildings = state.buildings.map((b) =>
    b.id === buildingId ? { ...b, level: nextLevel } : b,
  );

  return {
    ok: true,
    state: withLevelCheck({ ...posted.state, buildings }, nowIso),
    message: `${def.name} upgraded to Level ${nextLevel}.`,
  };
}

export function demolishBuilding(
  state: CityState,
  buildingId: string,
  nowMs: number,
): RuleResult {
  const existing = state.buildings.find((b) => b.id === buildingId);
  if (!existing) {
    return { ok: false, code: 'BUILDING_NOT_FOUND', message: 'Building not found.' };
  }
  const def = BUILDING_DEFINITIONS[existing.definitionId];
  if (!def.demolishable) {
    return {
      ok: false,
      code: 'NOT_DEMOLISHABLE',
      message: `${def.name} cannot be demolished.`,
    };
  }

  const refund: Partial<ResourceBundle> = {};
  if (def.cost.materials) refund.materials = Math.floor((def.cost.materials * DEMOLISH_REFUND_PCT.materials) / 100);
  if (def.cost.coins) refund.coins = Math.floor((def.cost.coins * DEMOLISH_REFUND_PCT.coins) / 100);
  const nowIso = new Date(nowMs).toISOString();

  // Keyed by building id only: a retried demolish is a duplicate, not a second refund.
  const posted = postToLedger(state, {
    key: `demolish_${buildingId}`,
    category: 'refund',
    delta: refund,
    reason: `Demolished ${def.name} (${DEMOLISH_REFUND_PCT.materials}% materials, ${DEMOLISH_REFUND_PCT.coins}% coins refund)`,
    source: 'game_action',
    nowMs,
  });
  if (!posted.ok) return ledgerFailure(posted.code, `Cannot refund ${def.name}.`, 'BUILDING_NOT_FOUND');

  return {
    ok: true,
    state: {
      ...posted.state,
      buildings: state.buildings.filter((b) => b.id !== buildingId),
      updatedAt: nowIso,
    },
    message: `Removed ${def.name}.`,
  };
}

export function expandTerritory(state: CityState, nowMs: number): RuleResult {
  const nextTier = EXPANSION_TIERS.find((t) => t.size > state.unlockedGridSize);
  if (!nextTier) {
    return {
      ok: false,
      code: 'MAX_EXPANSION',
      message: 'Full island territory is already unlocked.',
    };
  }
  if (state.level < nextTier.requiredLevel) {
    return {
      ok: false,
      code: 'LEVEL_REQUIRED',
      message: `City Level ${nextTier.requiredLevel} required for ${nextTier.label}.`,
    };
  }
  if (!hasEnoughResources(state.resources, nextTier.cost)) {
    return {
      ok: false,
      code: 'INSUFFICIENT_RESOURCES',
      message: `Not enough resources to unlock ${nextTier.label}.`,
    };
  }

  const delta = negateCost(nextTier.cost);
  const nowIso = new Date(nowMs).toISOString();
  const posted = postToLedger(state, {
    key: `expand_${state.id}_${nextTier.size}`,
    category: 'expand',
    delta,
    reason: `Expanded territory to ${nextTier.size}×${nextTier.size}`,
    source: 'game_action',
    nowMs,
  });
  if (!posted.ok) return ledgerFailure(posted.code, `Cannot pay for ${nextTier.label}.`, 'MAX_EXPANSION');

  return {
    ok: true,
    state: withLevelCheck({ ...posted.state, unlockedGridSize: nextTier.size }, nowIso),
    message: `Territory expanded to ${nextTier.size}×${nextTier.size}.`,
  };
}

export function toggleDecor(state: CityState, x: number, y: number): CityState {
  const tile = getTileAt(state, x, y);
  if (!tile || tile.terrain !== 'grass') return state;
  return {
    ...state,
    tiles: state.tiles.map((t) =>
      t.x === x && t.y === y ? { ...t, decor: t.decor ? null : 'flowers' } : t,
    ),
  };
}

/**
 * Ingests contribution events idempotently with daily caps, diminishing returns,
 * and calendar-vs-event double-reward prevention.
 */
export function ingestContributions(
  state: CityState,
  events: ContributionEventInput[],
  batchLabel: string,
  nowMs: number,
): { state: CityState; summary: SyncSummary } {
  const processed = new Set(state.processedEventKeys);
  const dailyCounts: Record<string, Record<string, number>> = {};
  for (const [day, map] of Object.entries(state.dailyEventCounts)) {
    dailyCounts[day] = { ...map };
  }
  const cappedCounts: Record<string, Record<string, number>> = {};
  for (const [day, map] of Object.entries(state.dailyCappedCounts)) {
    cappedCounts[day] = { ...map };
  }
  const calendarDays = new Set(state.calendarClaimedDays);

  let working: CityState = state;
  const rewardedTotal: ResourceBundle = { ...EMPTY_RESOURCES };
  const forgoneTotal: ResourceBundle = { ...EMPTY_RESOURCES };
  let ingested = 0;
  let deduplicated = 0;
  let capped = 0;
  const details: SyncSummary['details'] = [];
  const nowIso = new Date(nowMs).toISOString();
  const batchSource = events[0]?.source ?? 'demo';

  for (const ev of events) {
    if (processed.has(ev.externalKey)) {
      deduplicated += 1;
      details.push({
        externalKey: ev.externalKey,
        type: ev.type,
        summary: ev.summary,
        status: 'duplicate',
        reward: {},
      });
      continue;
    }

    // Never double-reward aggregate calendar counts alongside granular events for the same day
    if (ev.source === 'github_calendar' && calendarDays.has(ev.dayKey)) {
      deduplicated += 1;
      details.push({
        externalKey: ev.externalKey,
        type: ev.type,
        summary: ev.summary,
        status: 'calendar_conflict',
        reward: {},
      });
      continue;
    }

    const rule = CONTRIBUTION_REWARD_RULES[ev.type];
    const dayBucket = dailyCounts[ev.dayKey] ?? {};
    const alreadyToday = dayBucket[ev.type] ?? 0;

    const multiplier =
      alreadyToday >= rule.softCapPerDay ? rule.diminishedMultiplier : 1;
    const reward: Partial<ResourceBundle> = {};
    for (const key of ['materials', 'coins', 'research', 'xp'] as const) {
      const base = rule.baseReward[key] ?? 0;
      if (base > 0) {
        const val = Math.round(base * multiplier);
        if (val > 0) reward[key] = val;
      }
    }

    // R11: a capped event is consumed (key persisted) so replaying it on a later day cannot reward.
    // The forgone value is recorded apart from awarded totals.
    if (alreadyToday >= rule.hardCapPerDay) {
      processed.add(ev.externalKey);
      const capBucket = cappedCounts[ev.dayKey] ?? {};
      capBucket[ev.type] = (capBucket[ev.type] ?? 0) + 1;
      cappedCounts[ev.dayKey] = capBucket;
      forgoneTotal.materials += reward.materials ?? 0;
      forgoneTotal.coins += reward.coins ?? 0;
      forgoneTotal.research += reward.research ?? 0;
      forgoneTotal.xp += reward.xp ?? 0;
      capped += 1;
      details.push({
        externalKey: ev.externalKey,
        type: ev.type,
        summary: ev.summary,
        status: 'capped',
        reward: {},
        forgone: reward,
      });
      continue;
    }

    const posted = postToLedger(working, {
      key: `contrib_${ev.externalKey}`,
      category: 'contribution',
      delta: reward,
      reason: `${rule.label}: ${ev.summary}`,
      source: ev.source,
      nowMs,
      eventKey: ev.externalKey,
    });
    if (!posted.ok) {
      // A grant is only refused for a reused key; any other code is a rules bug and must not be hidden.
      if (posted.code !== 'DUPLICATE_KEY') {
        throw new Error(`Ledger rejected contribution ${ev.externalKey}: ${posted.code}`);
      }
      processed.add(ev.externalKey);
      deduplicated += 1;
      details.push({ externalKey: ev.externalKey, type: ev.type, summary: ev.summary, status: 'duplicate', reward: {} });
      continue;
    }
    working = posted.state;
    rewardedTotal.materials += reward.materials ?? 0;
    rewardedTotal.coins += reward.coins ?? 0;
    rewardedTotal.research += reward.research ?? 0;
    rewardedTotal.xp += reward.xp ?? 0;

    dayBucket[ev.type] = alreadyToday + 1;
    dailyCounts[ev.dayKey] = dayBucket;
    processed.add(ev.externalKey);
    if (ev.source === 'github_calendar' || ev.source === 'github_event') {
      calendarDays.add(ev.dayKey);
    }

    ingested += 1;
    details.push({
      externalKey: ev.externalKey,
      type: ev.type,
      summary: ev.summary,
      status: 'rewarded',
      reward,
    });
  }

  const nextState = withLevelCheck(
    {
      ...working,
      processedEventKeys: Array.from(processed),
      dailyEventCounts: dailyCounts,
      dailyCappedCounts: cappedCounts,
      calendarClaimedDays: Array.from(calendarDays),
      lastSyncedAt: nowIso,
    },
    nowIso,
  );

  return {
    state: nextState,
    summary: {
      batchLabel,
      source: batchSource,
      ingested,
      deduplicated,
      capped,
      rewarded: rewardedTotal,
      cappedForgone: forgoneTotal,
      occurredAt: nowIso,
      details,
    },
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const TERRAINS: readonly string[] = ['grass', 'water', 'sand', 'stone'];
const DECORS: readonly string[] = ['tree_oak', 'tree_pine', 'bush', 'flowers', 'rock'];

function isValidTile(t: unknown): boolean {
  return (
    isRecord(t) &&
    Number.isInteger(t.x) &&
    Number.isInteger(t.y) &&
    typeof t.terrain === 'string' &&
    TERRAINS.includes(t.terrain) &&
    (t.decor === null || (typeof t.decor === 'string' && DECORS.includes(t.decor)))
  );
}

function isValidBuildingList(list: unknown[], gridSize: number): boolean {
  const occupied = new Set<number>();
  const ids = new Set<string>();
  for (const b of list) {
    if (!isRecord(b) || typeof b.id !== 'string' || ids.has(b.id)) return false;
    ids.add(b.id);
    // hasOwnProperty: `in` would accept inherited keys such as 'constructor'.
    if (typeof b.definitionId !== 'string' || !Object.prototype.hasOwnProperty.call(BUILDING_DEFINITIONS, b.definitionId)) return false;
    const def = BUILDING_DEFINITIONS[b.definitionId as keyof typeof BUILDING_DEFINITIONS];
    const { x, y, level } = b;
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (typeof level !== 'number' || !Number.isInteger(level) || level < 1) return false;
    if (x < 0 || y < 0 || x + def.footprint.width > gridSize || y + def.footprint.height > gridSize) return false;
    for (let dx = 0; dx < def.footprint.width; dx++) {
      for (let dy = 0; dy < def.footprint.height; dy++) {
        const key = (y + dy) * gridSize + (x + dx);
        if (occupied.has(key)) return false;
        occupied.add(key);
      }
    }
  }
  return true;
}

/** `nowMs` fills missing timestamps; rules never read the clock themselves. */
export function validateCityState(raw: unknown, nowMs: number): CityState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<CityState>;
  if (
    typeof s.id !== 'string' ||
    typeof s.name !== 'string' ||
    typeof s.gridSize !== 'number' ||
    s.gridSize < 8 ||
    s.gridSize > 32 ||
    !Array.isArray(s.tiles) ||
    !Array.isArray(s.buildings) ||
    !s.resources ||
    typeof s.resources.materials !== 'number' ||
    typeof s.resources.coins !== 'number' ||
    typeof s.resources.research !== 'number' ||
    typeof s.resources.xp !== 'number'
  ) {
    return null;
  }

  // Number.isFinite rejects NaN and +/-Infinity (e.g. JSON 1e999), which `< 0` alone lets through.
  for (const v of [s.resources.materials, s.resources.coins, s.resources.research, s.resources.xp]) {
    if (!Number.isFinite(v) || v < 0) return null;
  }
  if (!Number.isInteger(s.gridSize)) return null;

  const expectedTiles = s.gridSize * s.gridSize;
  if (s.tiles.length !== expectedTiles) return null;
  if (!s.tiles.every(isValidTile)) return null;
  if (!isValidBuildingList(s.buildings, s.gridSize)) return null;

  if (
    s.unlockedGridSize !== undefined &&
    (!Number.isInteger(s.unlockedGridSize) || s.unlockedGridSize < 1 || s.unlockedGridSize > s.gridSize)
  ) {
    return null;
  }
  if (s.processedEventKeys !== undefined && !(Array.isArray(s.processedEventKeys) && s.processedEventKeys.every((k) => typeof k === 'string'))) return null;
  if (s.ledger !== undefined && !(Array.isArray(s.ledger) && s.ledger.every((e) => isRecord(e) && typeof e.id === 'string' && typeof e.idempotencyKey === 'string'))) return null;
  // level is derived from xp (withLevelCheck); a mismatch means a tampered or corrupt save.
  if (s.level !== undefined && s.level !== getLevelForXp(s.resources.xp)) return null;

  return {
    ...s,
    rulesVersion: s.rulesVersion ?? GAME_RULES_VERSION,
    unlockedGridSize:
      typeof s.unlockedGridSize === 'number' ? s.unlockedGridSize : INITIAL_UNLOCKED_GRID_SIZE,
    ledger: Array.isArray(s.ledger) ? s.ledger : [],
    processedEventKeys: Array.isArray(s.processedEventKeys) ? s.processedEventKeys : [],
    dailyEventCounts: s.dailyEventCounts && typeof s.dailyEventCounts === 'object' ? s.dailyEventCounts : {},
    dailyCappedCounts: s.dailyCappedCounts && typeof s.dailyCappedCounts === 'object' ? s.dailyCappedCounts : {},
    calendarClaimedDays: Array.isArray(s.calendarClaimedDays) ? s.calendarClaimedDays : [],
    unlockedAchievements: Array.isArray(s.unlockedAchievements) ? s.unlockedAchievements : [],
    unlockedTechnologies: Array.isArray(s.unlockedTechnologies) ? s.unlockedTechnologies : [],
    demoBatchIndex: typeof s.demoBatchIndex === 'number' ? s.demoBatchIndex : 0,
    lastSyncedAt: typeof s.lastSyncedAt === 'string' ? s.lastSyncedAt : null,
    createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date(nowMs).toISOString(),
    updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date(nowMs).toISOString(),
    slug: typeof s.slug === 'string' ? s.slug : 'my-town',
    ownerName: typeof s.ownerName === 'string' ? s.ownerName : 'Developer',
    level: typeof s.level === 'number' ? s.level : getLevelForXp(s.resources.xp),
  } as CityState;
}
