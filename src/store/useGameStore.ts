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
} from '../game-rules';
import { localCityRepository } from '../services/cityRepository';
import { demoContributionProvider } from '../services/demoContributionProvider';
import { soundFx } from '../game/sound';

const INITIAL_AUTOSTART =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('autostart') === '1';

function loadInitialCity(): CityState {
  if (typeof window !== 'undefined') {
    const saved = localCityRepository.load();
    if (saved) return saved;
  }
  return createStarterCityState();
}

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
  importCityJson: (jsonText: string) => boolean;
  exportCityJson: () => string;
}

export const useGameStore = create<GameStore>((set, get) => ({
  screen: INITIAL_AUTOSTART ? 'playing' : 'title',
  activeModal: 'none',
  activeCategory: 'residential',
  activeTool: { kind: 'select' },
  selectedBuildingId: null,
  city: loadInitialCity(),
  neighbors: createNeighborTowns(),
  visitingSlug: null,
  lighting: 'day',
  soundEnabled: true,
  syncing: false,
  lastSyncSummary: null,
  toasts: [],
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
      localCityRepository.save(res.state);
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
    localCityRepository.save(res.state);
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
    localCityRepository.save(res.state);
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
    localCityRepository.save(res.state);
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
    localCityRepository.save(res.state);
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
    localCityRepository.save(res.state);
    soundFx.playComplete();
    set({ city: res.state });
    get().pushToast('success', res.message);
  },

  tickConstructions: () => {
    const { city } = get();
    const { state, completedIds } = completeFinishedConstructions(city, Date.now());
    if (completedIds.length > 0) {
      localCityRepository.save(state);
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
      localCityRepository.save(finalState);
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
    localCityRepository.save(next);
    set({ city: next });
    get().pushToast('success', `Town renamed to ${trimmed}.`);
  },

  resetCity: () => {
    localCityRepository.clear();
    const fresh = createStarterCityState();
    localCityRepository.save(fresh);
    set({
      city: fresh,
      selectedBuildingId: null,
      activeTool: { kind: 'select' },
      lastSyncSummary: null,
      visitingSlug: null,
    });
    get().pushToast('warning', 'Town reset to starter plot.');
  },

  importCityJson: (jsonText) => {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      const valid = validateCityState(parsed);
      if (!valid) {
        get().pushToast('error', 'Invalid DevTown save file.');
        return false;
      }
      localCityRepository.save(valid);
      set({
        city: valid,
        selectedBuildingId: null,
        activeTool: { kind: 'select' },
        visitingSlug: null,
      });
      get().pushToast('success', `Loaded town "${valid.name}".`);
      return true;
    } catch {
      get().pushToast('error', 'Could not parse JSON backup.');
      return false;
    }
  },

  exportCityJson: () => JSON.stringify(get().city, null, 2),
}));
