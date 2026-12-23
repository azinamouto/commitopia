import { create } from 'zustand';
import type {
  ActiveModal,
  ActiveTool,
  AppScreen,
  BuildingCategory,
  BuildingId,
  CityState,
  LightingMode,
  NeighborTownPreview,
  SaveRecovery,
  SyncSummary,
  ToastNotice,
} from '../contracts';
import {
  completeFinishedConstructions,
  createNeighborTowns,
  createStarterCityState,
  demolishBuilding,
  expandTerritory,
  ingestContributions,
  placeBuilding,
  relocateBuilding,
  rotateBuilding,
  upgradeBuilding,
  validateCityState,
  assertCatalogValid,
} from '../game-rules';
import { localCityRepository } from '../services/cityRepository';
import { demoContributionProvider } from '../services/demoContributionProvider';
import { soundFx } from '../game/sound';

assertCatalogValid();

const INITIAL_AUTOSTART =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('autostart') === '1';

interface InitialLoad {
  city: CityState;
  recovery: SaveRecovery | null;
  storageIssue: string | null;
}

function loadInitialCity(): InitialLoad {
  const fresh = (): InitialLoad => ({ city: createStarterCityState(), recovery: null, storageIssue: null });
  if (typeof window === 'undefined') return fresh();
  const loaded = localCityRepository.load();
  switch (loaded.kind) {
    case 'ok':
      return { city: loaded.state, recovery: null, storageIssue: null };
    case 'empty':
      return fresh();
    case 'storage_unavailable':
      return { ...fresh(), storageIssue: loaded.message };
    case 'corrupt': {
      // Back up before anything can overwrite the primary key; autosave stays suspended while recovery is set.
      const backup = localCityRepository.backupCorrupt(loaded.raw);
      return {
        city: createStarterCityState(),
        recovery: {
          reason: loaded.reason,
          raw: loaded.raw,
          backup: backup.ok ? 'saved' : 'failed',
          exported: false,
        },
        storageIssue: backup.ok ? null : backup.message,
      };
    }
  }
}

const INITIAL_LOAD = loadInitialCity();

function makeToast(tone: ToastNotice['tone'], text: string): ToastNotice {
  return { id: `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, tone, text };
}

interface GameStore {
  screen: AppScreen;
  activeModal: ActiveModal;
  activeCategory: BuildingCategory | 'tools';
  activeTool: ActiveTool;
  selectedBuildingId: string | null;
  city: CityState;
  neighbors: NeighborTownPreview[];
  visitingSlug: string | null;
  lighting: LightingMode;
  soundEnabled: boolean;
  syncing: boolean;
  lastSyncSummary: SyncSummary | null;
  toasts: ToastNotice[];
  recovery: SaveRecovery | null;
  pendingImport: CityState | null;
  storageIssue: string | null;
  cameraCommand: { type: 'zoom_in' | 'zoom_out' | 'recenter'; nonce: number } | null;

  startGame: () => void;
  setModal: (modal: ActiveModal) => void;
  setActiveCategory: (category: BuildingCategory | 'tools') => void;
  setTool: (tool: ActiveTool) => void;
  selectBuilding: (id: string | null) => void;
  toggleLighting: () => void;
  toggleSound: () => void;
  triggerCamera: (type: 'zoom_in' | 'zoom_out' | 'recenter') => void;
  pushToast: (tone: ToastNotice['tone'], text: string) => void;
  dismissToast: (id: string) => void;
  persistCity: (city: CityState) => boolean;
  retrySave: () => void;
  exportCorruptSave: () => string | null;
  recoverStartNew: () => void;
  confirmImport: () => void;
  cancelImport: () => void;

  handleTileClick: (gx: number, gy: number, buildingIdAtTile: string | null) => void;
  performBuild: (definitionId: BuildingId, x: number, y: number) => void;
  performUpgrade: (buildingId: string) => void;
  performRotate: (buildingId: string) => void;
  performDemolish: (buildingId: string) => void;
  beginRelocate: (buildingId: string) => void;
  performExpandTerritory: () => void;
  tickConstructions: () => void;

  syncDemoBatch: (repeatLast?: boolean) => Promise<void>;
  visitNeighbor: (slug: string | null) => void;
  renameCity: (name: string) => void;
  resetCity: () => void;
  requestImport: (jsonText: string) => boolean;
  exportCityJson: () => string;
}

export const useGameStore = create<GameStore>((set, get) => ({
  screen: INITIAL_AUTOSTART ? 'playing' : 'title',
  activeModal: 'none',
  activeCategory: 'residential',
  activeTool: { kind: 'select' },
  selectedBuildingId: null,
  city: INITIAL_LOAD.city,
  neighbors: createNeighborTowns(),
  visitingSlug: null,
  lighting: 'day',
  soundEnabled: true,
  syncing: false,
  lastSyncSummary: null,
  toasts: [],
  recovery: INITIAL_LOAD.recovery,
  pendingImport: null,
  storageIssue: INITIAL_LOAD.storageIssue,
  cameraCommand: null,

  startGame: () => {
    if (typeof document !== 'undefined') {
      document.body.dataset.state = 'playing';
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    }
    set({ screen: 'playing' });
    soundFx.playSelect();
  },

  setModal: (modal) => {
    if (typeof document !== 'undefined') {
      document.body.dataset.state =
        get().screen === 'title'
          ? 'title'
          : modal === 'settings'
          ? 'paused'
          : 'playing';
    }
    set({ activeModal: modal });
  },

  setActiveCategory: (category) => set({ activeCategory: category }),

  setTool: (tool) => {
    if (tool.kind !== 'select' && get().visitingSlug) {
      get().pushToast('info', 'Return to your town to build.');
      return;
    }
    set({
      activeTool: tool,
      selectedBuildingId: tool.kind === 'relocate' ? tool.buildingId : null,
    });
  },

  selectBuilding: (id) => {
    if (id) soundFx.playSelect();
    set({ selectedBuildingId: id });
  },

  toggleLighting: () =>
    set((s) => ({ lighting: s.lighting === 'day' ? 'dusk' : 'day' })),

  toggleSound: () =>
    set((s) => {
      const next = !s.soundEnabled;
      soundFx.setEnabled(next);
      return { soundEnabled: next };
    }),

  triggerCamera: (type) =>
    set({ cameraCommand: { type, nonce: Date.now() + Math.random() } }),

  pushToast: (tone, text) => {
    const notice = makeToast(tone, text);
    set((s) => ({ toasts: [...s.toasts.slice(-3), notice] }));
    setTimeout(() => {
      get().dismissToast(notice.id);
    }, 3400);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  persistCity: (city) => {
    // Overwriting the primary key now would destroy the corrupt payload before the player decided what to do with it.
    if (get().recovery) return false;
    const res = localCityRepository.save(city);
    if (res.ok) {
      if (get().storageIssue) set({ storageIssue: null });
      return true;
    }
    if (get().storageIssue !== res.message) {
      get().pushToast('error', res.message);
    }
    set({ storageIssue: res.message });
    return false;
  },

  retrySave: () => {
    if (get().persistCity(get().city)) {
      get().pushToast('success', 'Progress saved to browser storage.');
    }
  },

  exportCorruptSave: () => {
    const { recovery } = get();
    if (!recovery) return null;
    set({ recovery: { ...recovery, exported: true } });
    return recovery.raw;
  },

  recoverStartNew: () => {
    const { recovery } = get();
    if (!recovery) return;
    if (recovery.backup === 'failed' && !recovery.exported) {
      get().pushToast('error', 'Download the damaged save first. No backup copy could be stored.');
      return;
    }
    const cleared = localCityRepository.clear();
    const fresh = createStarterCityState();
    set({ recovery: null, city: fresh, selectedBuildingId: null, activeTool: { kind: 'select' } });
    if (!cleared.ok) {
      set({ storageIssue: cleared.message });
      get().pushToast('error', cleared.message);
      return;
    }
    get().persistCity(fresh);
    get().pushToast(
      'warning',
      recovery.backup === 'saved'
        ? 'Started a new town. The damaged save is kept as a backup in browser storage.'
        : 'Started a new town.',
    );
  },

  confirmImport: () => {
    const { pendingImport } = get();
    if (!pendingImport) return;
    set({
      pendingImport: null,
      recovery: null,
      city: pendingImport,
      selectedBuildingId: null,
      activeTool: { kind: 'select' },
      visitingSlug: null,
    });
    get().persistCity(pendingImport);
    get().pushToast('success', `Loaded town "${pendingImport.name}".`);
  },

  cancelImport: () => {
    if (!get().pendingImport) return;
    set({ pendingImport: null });
    get().pushToast('info', 'Import cancelled. Your current town is unchanged.');
  },

  handleTileClick: (gx, gy, buildingIdAtTile) => {
    const { activeTool, visitingSlug, city } = get();
    if (visitingSlug) {
      if (buildingIdAtTile) {
        set({ selectedBuildingId: buildingIdAtTile });
      } else {
        set({ selectedBuildingId: null });
      }
      return;
    }

    if (activeTool.kind === 'build') {
      get().performBuild(activeTool.definitionId, gx, gy);
      return;
    }

    if (activeTool.kind === 'relocate') {
      const res = relocateBuilding(city, activeTool.buildingId, gx, gy, Date.now());
      if (!res.ok) {
        soundFx.playError();
        get().pushToast('error', res.message);
        return;
      }
      get().persistCity(res.state);
      soundFx.playPlace();
      set({
        city: res.state,
        activeTool: { kind: 'select' },
        selectedBuildingId: activeTool.buildingId,
      });
      get().pushToast('success', res.message);
      return;
    }

    if (activeTool.kind === 'demolish') {
      if (!buildingIdAtTile) return;
      get().performDemolish(buildingIdAtTile);
      return;
    }

    // Select mode
    if (buildingIdAtTile) {
      soundFx.playSelect();
      set({ selectedBuildingId: buildingIdAtTile });
    } else {
      set({ selectedBuildingId: null });
    }
  },

  performBuild: (definitionId, x, y) => {
    const { city } = get();
    const prevLevel = city.level;
    const res = placeBuilding(city, definitionId, x, y, Date.now());
    if (!res.ok) {
      soundFx.playError();
      get().pushToast('error', res.message);
      return;
    }
    get().persistCity(res.state);
    soundFx.playPlace();
    set({ city: res.state });
    get().pushToast('success', res.message);
    if (res.state.level > prevLevel) {
      soundFx.playComplete();
      get().pushToast('info', `City reached Level ${res.state.level}. New unlocks available.`);
    }
  },

  performUpgrade: (buildingId) => {
    const { city } = get();
    const prevLevel = city.level;
    const res = upgradeBuilding(city, buildingId, Date.now());
    if (!res.ok) {
      soundFx.playError();
      get().pushToast('error', res.message);
      return;
    }
    get().persistCity(res.state);
    soundFx.playUpgrade();
    set({ city: res.state });
    get().pushToast('success', res.message);
    if (res.state.level > prevLevel) {
      soundFx.playComplete();
      get().pushToast('info', `City reached Level ${res.state.level}.`);
    }
  },

  performRotate: (buildingId) => {
    const res = rotateBuilding(get().city, buildingId, Date.now());
    if (!res.ok) {
      soundFx.playError();
      get().pushToast('error', res.message);
      return;
    }
    get().persistCity(res.state);
    soundFx.playSelect();
    set({ city: res.state });
  },

  performDemolish: (buildingId) => {
    const res = demolishBuilding(get().city, buildingId, Date.now());
    if (!res.ok) {
      soundFx.playError();
      get().pushToast('error', res.message);
      return;
    }
    get().persistCity(res.state);
    soundFx.playDemolish();
    set({
      city: res.state,
      selectedBuildingId:
        get().selectedBuildingId === buildingId ? null : get().selectedBuildingId,
    });
    get().pushToast('warning', res.message);
  },

  beginRelocate: (buildingId) => {
    set({ activeTool: { kind: 'relocate', buildingId }, selectedBuildingId: buildingId });
    get().pushToast('info', 'Click an open tile to move this building.');
  },

  performExpandTerritory: () => {
    const res = expandTerritory(get().city, Date.now());
    if (!res.ok) {
      soundFx.playError();
      get().pushToast('error', res.message);
      return;
    }
    get().persistCity(res.state);
    soundFx.playComplete();
    set({ city: res.state });
    get().pushToast('success', res.message);
  },

  tickConstructions: () => {
    const { city } = get();
    const { state, completedIds } = completeFinishedConstructions(city, Date.now());
    if (completedIds.length > 0) {
      get().persistCity(state);
      soundFx.playComplete();
      set({ city: state });
      get().pushToast(
        'success',
        completedIds.length === 1
          ? 'Construction completed.'
          : `${completedIds.length} buildings completed.`,
      );
    }
  },

  syncDemoBatch: async (repeatLast = false) => {
    if (get().syncing) return;
    set({ syncing: true });
    try {
      const { city } = get();
      const total = demoContributionProvider.getAvailableBatchCount();
      const targetIndex = repeatLast
        ? Math.max(0, city.demoBatchIndex - 1)
        : city.demoBatchIndex % total;

      const batch = await demoContributionProvider.fetchBatch(targetIndex);
      const prevLevel = city.level;
      const { state: nextState, summary } = ingestContributions(
        city,
        batch.events,
        batch.batchLabel,
        Date.now(),
      );
      const finalState: CityState = {
        ...nextState,
        demoBatchIndex: repeatLast ? city.demoBatchIndex : Math.min(total, city.demoBatchIndex + 1),
      };
      get().persistCity(finalState);
      set({ city: finalState, lastSyncSummary: summary, syncing: false });

      if (summary.ingested > 0) {
        soundFx.playSync();
        get().pushToast(
          'success',
          `Synced ${summary.ingested} demo events (+${summary.rewarded.materials} Mat, +${summary.rewarded.coins} Coins, +${summary.rewarded.research} Res).`,
        );
      } else {
        get().pushToast(
          'info',
          `No new rewards: ${summary.deduplicated} duplicate, ${summary.capped} capped.`,
        );
      }

      if (finalState.level > prevLevel) {
        soundFx.playComplete();
        get().pushToast('info', `City reached Level ${finalState.level}.`);
      }
    } catch (err) {
      set({ syncing: false });
      get().pushToast(
        'error',
        err instanceof Error ? err.message : 'Demo sync failed.',
      );
    }
  },

  visitNeighbor: (slug) => {
    set({
      visitingSlug: slug,
      activeTool: { kind: 'select' },
      selectedBuildingId: null,
      activeModal: 'none',
    });
    if (slug) {
      const target = get().neighbors.find((n) => n.slug === slug);
      get().pushToast('info', `Visiting ${target?.name ?? 'Neighbor Town'} (read-only).`);
    } else {
      get().pushToast('info', 'Returned to your town.');
    }
  },

  renameCity: (name) => {
    const trimmed = name.trim().slice(0, 28);
    if (!trimmed) return;
    const next = { ...get().city, name: trimmed, updatedAt: new Date().toISOString() };
    get().persistCity(next);
    set({ city: next });
    get().pushToast('success', `Town renamed to ${trimmed}.`);
  },

  resetCity: () => {
    const cleared = localCityRepository.clear();
    if (!cleared.ok) get().pushToast('error', cleared.message);
    const fresh = createStarterCityState();
    get().persistCity(fresh);
    set({
      city: fresh,
      selectedBuildingId: null,
      activeTool: { kind: 'select' },
      lastSyncSummary: null,
      visitingSlug: null,
    });
    get().pushToast('warning', 'Town reset to starter plot.');
  },

  requestImport: (jsonText) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      get().pushToast('error', 'Could not parse JSON backup. Your current town is unchanged.');
      return false;
    }
    const valid = validateCityState(parsed, Date.now());
    if (!valid) {
      get().pushToast('error', 'Invalid Commitopia save file. Your current town is unchanged.');
      return false;
    }
    set({ pendingImport: valid });
    // Nothing playable exists while recovering, so there is no progress to overwrite.
    if (get().recovery) get().confirmImport();
    return true;
  },
  exportCityJson: () => JSON.stringify(get().city, null, 2),
}));
