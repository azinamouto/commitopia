import type {
  CityState,
  CityTile,
  DecorType,
  NeighborTownPreview,
  PlacedBuilding,
  TerrainType,
} from '../contracts';
import {
  GAME_RULES_VERSION,
  INITIAL_RESOURCES,
  INITIAL_UNLOCKED_GRID_SIZE,
  MAX_GRID_SIZE,
} from './definitions';
import { evaluateAchievements, getLevelForXp } from './economy';
import { LEGACY_TERRAIN_VERSION, TERRAIN_VERSION, generateTerrain, normalizeSeed } from './terrain';

function buildRiverMask(): Set<string> {
  // Scenic winding stream along the eastern flank (x = 10..12)
  const river = new Set<string>();
  const curve = [
    [11, 0], [11, 1], [11, 2],
    [10, 3], [11, 3],
    [10, 4], [10, 5],
    [10, 6], [10, 7],
    [10, 8], [11, 8],
    [11, 9], [11, 10],
    [12, 11], [12, 12],
    [12, 13], [12, 14], [12, 15],
  ];
  for (const [x, y] of curve) river.add(`${x},${y}`);
  return river;
}

export function createBaseTiles(gridSize = MAX_GRID_SIZE): CityTile[] {
  const river = buildRiverMask();
  const tiles: CityTile[] = [];

  for (let y = 0; y < gridSize; y++) {
    for (let x = 0; x < gridSize; x++) {
      let terrain: TerrainType = 'grass';
      if (river.has(`${x},${y}`)) {
        terrain = 'water';
      } else {
        const adjRiver =
          river.has(`${x - 1},${y}`) ||
          river.has(`${x + 1},${y}`) ||
          river.has(`${x},${y - 1}`) ||
          river.has(`${x},${y + 1}`);
        if (adjRiver && (x + y) % 3 === 0) {
          terrain = 'sand';
        }
      }

      // Stone plaza beneath starter Town Hall center (6,6..7,7)
      if (x >= 6 && x <= 7 && y >= 6 && y <= 7) {
        terrain = 'stone';
      }

      let decor: DecorType = null;
      if (terrain === 'grass') {
        const isCenterClear = x >= 4 && x <= 9 && y >= 4 && y <= 10;
        const hash = ((x * 37 + y * 17) ^ (x * 13)) & 31;
        if (!isCenterClear) {
          if (hash === 1 || hash === 9 || hash === 19) decor = 'tree_oak';
          else if (hash === 4 || hash === 14) decor = 'tree_pine';
          else if (hash === 7 || hash === 23) decor = 'bush';
          else if (hash === 11) decor = 'flowers';
          else if (hash === 28 && x > 12) decor = 'rock';
        } else if (x === 4 && y === 5) {
          decor = 'flowers';
        } else if (x === 9 && y === 4) {
          decor = 'tree_oak';
        }
      }

      tiles.push({ x, y, terrain, decor });
    }
  }

  return tiles;
}

export interface StarterOptions {
  /** Terrain seed. Defaults to the creation timestamp: every new town differs but is reproducible from its save. */
  seed?: number;
  /** 0 builds the legacy hand-authored map (showcase towns). Defaults to the current terrain version. */
  terrainVersion?: number;
}

export function createStarterCityState(nowMs = Date.now(), options: StarterOptions = {}): CityState {
  const nowIso = new Date(nowMs).toISOString();
  const terrainVersion = options.terrainVersion ?? TERRAIN_VERSION;
  const seed = normalizeSeed(options.seed ?? nowMs);
  const tiles =
    terrainVersion === LEGACY_TERRAIN_VERSION
      ? createBaseTiles(MAX_GRID_SIZE)
      : generateTerrain(seed, MAX_GRID_SIZE, terrainVersion);

  // Clear decor where starter structures sit
  const starterBuildings: PlacedBuilding[] = [
    { id: 'starter_hall', definitionId: 'town_hall', x: 6, y: 6, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_road_1', definitionId: 'road', x: 6, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_road_2', definitionId: 'road', x: 7, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_road_3', definitionId: 'road', x: 5, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_road_4', definitionId: 'road', x: 8, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_road_5', definitionId: 'road', x: 9, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_bridge_1', definitionId: 'bridge', x: 10, y: 8, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_cottage_1', definitionId: 'cottage', x: 5, y: 7, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_workshop_1', definitionId: 'workshop', x: 8, y: 7, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_park_1', definitionId: 'park', x: 6, y: 9, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
    { id: 'starter_solar_1', definitionId: 'power_plant', x: 5, y: 6, level: 1, rotation: 0, status: 'active', buildStartedAt: nowMs, buildEndsAt: nowMs },
  ];

  // Clear decor under starter buildings
  const clearSet = new Set<string>();
  for (const b of starterBuildings) {
    const w = b.definitionId === 'town_hall' ? 2 : 1;
    const h = b.definitionId === 'town_hall' ? 2 : 1;
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < h; dy++) {
        clearSet.add(`${b.x + dx},${b.y + dy}`);
      }
    }
  }
  const cleanTiles = tiles.map((t) =>
    clearSet.has(`${t.x},${t.y}`) ? { ...t, decor: null } : t,
  );

  const state: CityState = {
    id: 'city_local_starter',
    slug: 'my-commitopia',
    name: 'Commitopia',
    ownerName: 'You (Demo)',
    rulesVersion: GAME_RULES_VERSION,
    gridSize: MAX_GRID_SIZE,
    unlockedGridSize: INITIAL_UNLOCKED_GRID_SIZE,
    tiles: cleanTiles,
    ...(terrainVersion === LEGACY_TERRAIN_VERSION ? {} : { terrain: { seed, version: terrainVersion } }),
    buildings: starterBuildings,
    resources: { ...INITIAL_RESOURCES },
    level: 1,
    ledger: [
      {
        id: 'tx_starter_grant',
        idempotencyKey: 'starter_grant_v1',
        timestamp: nowIso,
        source: 'game_action',
        delta: { ...INITIAL_RESOURCES },
        balanceAfter: { ...INITIAL_RESOURCES },
        reason: 'Starter town charter grant',
      },
    ],
    processedEventKeys: [],
    dailyEventCounts: {},
    dailyCappedCounts: {},
    calendarClaimedDays: [],
    unlockedAchievements: [],
    unlockedTechnologies: [],
    demoBatchIndex: 0,
    lastSyncedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  state.unlockedAchievements = evaluateAchievements(state);
  return state;
}

/**
 * Deterministic showcase towns players can visit in read-only mode.
 */
export function createNeighborTowns(): NeighborTownPreview[] {
  const now = Date.now();
  const makeTown = (
    slug: string,
    name: string,
    ownerName: string,
    tagline: string,
    xp: number,
    unlockedGridSize: number,
    buildings: Array<{ id: PlacedBuilding['definitionId']; x: number; y: number; level?: number }>,
  ): NeighborTownPreview => {
    const base = createStarterCityState(now, { terrainVersion: LEGACY_TERRAIN_VERSION });
    const placed: PlacedBuilding[] = buildings.map((b, i) => ({
      id: `${slug}_${i}`,
      definitionId: b.id,
      x: b.x,
      y: b.y,
      level: b.level ?? 1,
      rotation: 0,
      status: 'active',
      buildStartedAt: now,
      buildEndsAt: now,
    }));
    const clearSet = new Set<string>();
    for (const b of placed) {
      const w = ['town_hall', 'apartment', 'studio', 'research_lab', 'tech_hq', 'community_center'].includes(b.definitionId) ? 2 : 1;
      for (let dx = 0; dx < w; dx++) {
        for (let dy = 0; dy < w; dy++) clearSet.add(`${b.x + dx},${b.y + dy}`);
      }
    }
    const level = getLevelForXp(xp);
    const state: CityState = {
      ...base,
      id: `city_${slug}`,
      slug,
      name,
      ownerName,
      unlockedGridSize,
      tiles: base.tiles.map((t) => (clearSet.has(`${t.x},${t.y}`) ? { ...t, decor: null } : t)),
      buildings: placed,
      resources: { materials: 420, coins: 510, research: 180, xp },
      level,
    };
    return { slug, name, ownerName, tagline, level, state };
  };

  return [
    makeTown(
      'merge-harbor',
      'Merge Harbor',
      'ALZA Core Showcase',
      'Bridge-linked release village · Demo showcase',
      640,
      14,
      [
        { id: 'town_hall', x: 6, y: 6, level: 2 },
        { id: 'road', x: 5, y: 8 }, { id: 'road', x: 6, y: 8 }, { id: 'road', x: 7, y: 8 }, { id: 'road', x: 8, y: 8 }, { id: 'road', x: 9, y: 8 },
        { id: 'bridge', x: 10, y: 8 }, { id: 'bridge', x: 11, y: 8 }, { id: 'road', x: 12, y: 8 },
        { id: 'road', x: 7, y: 9 }, { id: 'road', x: 7, y: 10 }, { id: 'road', x: 6, y: 10 }, { id: 'road', x: 8, y: 10 },
        { id: 'house', x: 4, y: 7, level: 2 }, { id: 'cottage', x: 5, y: 7, level: 2 },
        { id: 'studio', x: 8, y: 6, level: 2 },
        { id: 'research_lab', x: 4, y: 9, level: 1 },
        { id: 'library', x: 8, y: 9, level: 2 },
        { id: 'park', x: 6, y: 9, level: 2 },
        { id: 'power_plant', x: 3, y: 6, level: 2 }, { id: 'power_plant', x: 3, y: 7, level: 1 },
        { id: 'cottage', x: 12, y: 7, level: 1 }, { id: 'park', x: 12, y: 9, level: 1 },
      ],
    ),
    makeTown(
      'lint-meadow',
      'Lint Meadow',
      'Open-Source Guild Showcase',
      'Green community district · Demo showcase',
      980,
      16,
      [
        { id: 'town_hall', x: 6, y: 6, level: 3 },
        { id: 'road', x: 5, y: 8 }, { id: 'road', x: 6, y: 8 }, { id: 'road', x: 7, y: 8 }, { id: 'road', x: 8, y: 8 }, { id: 'road', x: 9, y: 8 },
        { id: 'bridge', x: 10, y: 8 }, { id: 'bridge', x: 11, y: 8 },
        { id: 'road', x: 6, y: 5 }, { id: 'road', x: 7, y: 5 }, { id: 'road', x: 8, y: 5 }, { id: 'road', x: 5, y: 5 },
        { id: 'apartment', x: 3, y: 6, level: 2 },
        { id: 'tech_hq', x: 4, y: 9, level: 2 },
        { id: 'community_center', x: 8, y: 9, level: 2 },
        { id: 'studio', x: 4, y: 3, level: 2 },
        { id: 'research_lab', x: 7, y: 3, level: 2 },
        { id: 'house', x: 8, y: 7, level: 2 }, { id: 'house', x: 9, y: 7, level: 2 },
        { id: 'park', x: 6, y: 9, level: 2 }, { id: 'park', x: 7, y: 9, level: 2 },
        { id: 'power_plant', x: 1, y: 6, level: 3 }, { id: 'power_plant', x: 1, y: 7, level: 2 },
        { id: 'library', x: 5, y: 7, level: 2 },
      ],
    ),
  ];
}
