import { useMemo } from 'react';
import {
  Crosshair,
  Hammer,
  Lock,
  Minus,
  MousePointer2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { BuildingCategory } from '../contracts';
import { BUILDING_DEFINITIONS, BUILD_ORDER, DEMOLISH_REFUND_PCT, hasEnoughResources } from '../game-rules';
import { getBuildingThumbnail } from '../game/pixelArt';
import { useGameStore } from '../store/useGameStore';

const CATEGORIES: Array<{ id: BuildingCategory | 'tools'; label: string }> = [
  { id: 'residential', label: 'Housing' },
  { id: 'technology', label: 'Tech' },
  { id: 'infrastructure', label: 'Infra' },
  { id: 'community', label: 'Civic' },
  { id: 'tools', label: 'Tools' },
];

export function BuildToolbar() {
  const screen = useGameStore((s) => s.screen);
  const city = useGameStore((s) => s.city);
  const visitingSlug = useGameStore((s) => s.visitingSlug);
  const activeCategory = useGameStore((s) => s.activeCategory);
  const activeTool = useGameStore((s) => s.activeTool);
  const setActiveCategory = useGameStore((s) => s.setActiveCategory);
  const setTool = useGameStore((s) => s.setTool);
  const triggerCamera = useGameStore((s) => s.triggerCamera);

  const items = useMemo(() => {
    if (activeCategory === 'tools') return [];
    return BUILD_ORDER.map((id) => BUILDING_DEFINITIONS[id]).filter(
      (def) => def.category === activeCategory,
    );
  }, [activeCategory]);

  if (screen !== 'playing') return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center justify-end gap-2 p-3">
      {/* Camera controls + mode hint row */}
      <div className="flex w-full max-w-5xl items-end justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1">
          {activeTool.kind !== 'select' && (
            <button
              type="button"
              onClick={() => setTool({ kind: 'select' })}
              className="hud-button-primary flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-bold whitespace-nowrap"
            >
              <MousePointer2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {activeTool.kind === 'build'
                  ? `Cancel ${BUILDING_DEFINITIONS[activeTool.definitionId].name}`
                  : activeTool.kind === 'relocate'
                  ? 'Cancel Move'
                  : 'Exit Demolish'}
              </span>
            </button>
          )}
        </div>

        <div className="hud-panel pointer-events-auto flex items-center gap-1 p-1">
          <button
            type="button"
            onClick={() => triggerCamera('zoom_in')}
            className="hud-button cursor-pointer p-1.5 text-[#f6efe2]"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerCamera('zoom_out')}
            className="hud-button cursor-pointer p-1.5 text-[#f6efe2]"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => triggerCamera('recenter')}
            className="hud-button cursor-pointer p-1.5 text-[#f6efe2]"
            aria-label="Recenter camera"
            title="Recenter camera"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main bottom construction dock */}
      {!visitingSlug && (
        <div className="hud-panel pointer-events-auto w-full max-w-4xl overflow-hidden">
          <div
            className="flex items-center gap-1 border-b border-[#45392c] px-2 pt-1.5 overflow-x-auto hud-scroll"
            role="tablist"
            aria-label="Building categories"
          >
            {CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`cursor-pointer px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'border-[#e6a837] bg-[#352c23] text-[#f6efe2]'
                      : 'border-transparent text-[#bfa988] hover:text-[#f6efe2]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-stretch gap-2 overflow-x-auto p-2 hud-scroll">
            {activeCategory === 'tools' ? (
              <>
                <button
                  type="button"
                  onClick={() => setTool({ kind: 'select' })}
                  className={`hud-button flex cursor-pointer items-center gap-2.5 px-4 py-2 text-left whitespace-nowrap shrink-0 ${
                    activeTool.kind === 'select' ? 'border-[#e6a837] bg-[#463a2e]' : ''
                  }`}
                >
                  <MousePointer2 className="h-5 w-5 text-[#f0be5b]" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-bold text-[#f6efe2]">Select / Inspect</div>
                    <div className="text-[11px] text-[#bfa988]">Click buildings to upgrade</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setTool({ kind: 'demolish' })}
                  className={`hud-button flex cursor-pointer items-center gap-2.5 px-4 py-2 text-left whitespace-nowrap shrink-0 ${
                    activeTool.kind === 'demolish' ? 'border-[#d9564e] bg-[#52231e]' : ''
                  }`}
                >
                  <Trash2 className="h-5 w-5 text-[#e87066]" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-bold text-[#f6efe2]">Demolish</div>
                    <div className="text-[11px] text-[#bfa988]">{DEMOLISH_REFUND_PCT.materials}% materials refund</div>
                  </div>
                </button>
                <div className="flex items-center px-3 text-[11px] text-[#bfa988]">
                  Tip: Click any placed building to relocate or rotate it.
                </div>
              </>
            ) : (
              items.map((def) => {
                const locked = city.level < def.unlockLevel;
                const affordable = hasEnoughResources(city.resources, def.cost);
                const selected =
                  activeTool.kind === 'build' && activeTool.definitionId === def.id;
                const thumb = getBuildingThumbnail(def.id, 1);

                return (
                  <button
                    key={def.id}
                    type="button"
                    disabled={locked}
                    onClick={() =>
                      setTool(
                        selected
                          ? { kind: 'select' }
                          : { kind: 'build', definitionId: def.id },
                      )
                    }
                    className={`hud-button relative flex min-w-[144px] cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-left shrink-0 ${
                      selected
                        ? 'border-[#e6a837] bg-[#4a3c2b]'
                        : locked
                        ? 'opacity-55 cursor-not-allowed'
                        : !affordable
                        ? 'opacity-75'
                        : ''
                    }`}
                    aria-label={`Build ${def.name}${locked ? ` (unlocks at level ${def.unlockLevel})` : ''}`}
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center bg-[#1e1a15] border border-[#45392c]">
                      <img
                        src={thumb}
                        alt={def.name}
                        className="h-10 w-10 object-contain pixel-crisp"
                      />
                    </div>
                    <div className="flex flex-col leading-tight min-w-0">
                      <span className="truncate text-xs font-bold text-[#f6efe2]">
                        {def.name}
                      </span>
                      <span className="truncate text-[10px] text-[#bfa988]">
                        {def.shortRole}
                      </span>
                      {locked ? (
                        <span className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-[#e6a837]">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          Lv {def.unlockLevel}
                        </span>
                      ) : (
                        <span className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[#e7dbc6]">
                          {def.cost.materials ? (
                            <span className={city.resources.materials < def.cost.materials ? 'text-[#e87066]' : ''}>
                              {def.cost.materials}M
                            </span>
                          ) : null}
                          {def.cost.coins ? (
                            <span className={city.resources.coins < def.cost.coins ? 'text-[#e87066]' : 'text-[#f0be5b]'}>
                              {def.cost.coins}C
                            </span>
                          ) : null}
                          {def.cost.research ? (
                            <span className={city.resources.research < def.cost.research ? 'text-[#e87066]' : 'text-[#5ec7de]'}>
                              {def.cost.research}R
                            </span>
                          ) : null}
                        </span>
                      )}
                    </div>
                    {selected && (
                      <Hammer
                        className="absolute right-1.5 top-1.5 h-3 w-3 text-[#f0be5b]"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
