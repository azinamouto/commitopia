import { ArrowUpCircle, Move, RotateCw, Trash2, X } from 'lucide-react';
import {
  BUILDING_DEFINITIONS,
  getEffectiveBuildingEffects,
  getUpgradeCost,
  hasEnoughResources,
} from '../game-rules';
import { getBuildingThumbnail } from '../game/pixelArt';
import { useGameStore } from '../store/useGameStore';

export function BuildingInspector() {
  const screen = useGameStore((s) => s.screen);
  const city = useGameStore((s) => s.city);
  const neighbors = useGameStore((s) => s.neighbors);
  const visitingSlug = useGameStore((s) => s.visitingSlug);
  const selectedBuildingId = useGameStore((s) => s.selectedBuildingId);
  const selectBuilding = useGameStore((s) => s.selectBuilding);
  const performUpgrade = useGameStore((s) => s.performUpgrade);
  const performRotate = useGameStore((s) => s.performRotate);
  const performDemolish = useGameStore((s) => s.performDemolish);
  const beginRelocate = useGameStore((s) => s.beginRelocate);

  if (screen !== 'playing' || !selectedBuildingId) return null;

  const activeCity = visitingSlug
    ? neighbors.find((n) => n.slug === visitingSlug)?.state ?? city
    : city;

  const building = activeCity.buildings.find((b) => b.id === selectedBuildingId);
  if (!building) return null;

  const def = BUILDING_DEFINITIONS[building.definitionId];
  const effects = getEffectiveBuildingEffects(def, building.level);
  const canUpgrade = building.level < def.maxLevel;
  const upgradeCost = canUpgrade ? getUpgradeCost(def, building.level) : null;
  const canAffordUpgrade = upgradeCost
    ? hasEnoughResources(activeCity.resources, upgradeCost)
    : false;
  const thumb = getBuildingThumbnail(def.id, building.level);

  const isConstructing = building.status === 'constructing';
  const remainingSec = isConstructing
    ? Math.max(0, (building.buildEndsAt - Date.now()) / 1000).toFixed(1)
    : '0.0';

  return (
    <aside
      className="hud-panel pointer-events-auto fixed right-3 top-20 z-20 w-64 p-3 text-[#f6efe2]"
      aria-label={`${def.name} inspector`}
    >
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#45392c]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center bg-[#1b1713] border border-[#4c3f32]">
            <img
              src={thumb}
              alt={def.name}
              className="h-11 w-11 object-contain pixel-crisp"
            />
          </div>
          <div className="min-w-0">
            <h2
              className="truncate text-sm font-bold leading-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {def.name}
            </h2>
            <p className="text-[11px] text-[#bfa988] tabular-nums">
              Lv {building.level}/{def.maxLevel} · ({building.x}, {building.y})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => selectBuilding(null)}
          className="cursor-pointer p-1 text-[#bfa988] hover:text-[#f6efe2]"
          aria-label="Close inspector"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {isConstructing && (
        <div className="mt-2 hud-inset px-2.5 py-1.5 text-xs text-[#6bd99b] tabular-nums">
          Constructing · {remainingSec}s left
        </div>
      )}

      {/* Active Effects */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-xs">
        {effects.population > 0 && (
          <div className="hud-inset px-2 py-1 flex justify-between">
            <span className="text-[#bfa988]">Pop</span>
            <span className="font-mono tabular-nums font-semibold">+{effects.population}</span>
          </div>
        )}
        {effects.happiness > 0 && (
          <div className="hud-inset px-2 py-1 flex justify-between">
            <span className="text-[#bfa988]">Joy</span>
            <span className="font-mono tabular-nums font-semibold text-[#6bd99b]">+{effects.happiness}</span>
          </div>
        )}
        {effects.productivity > 0 && (
          <div className="hud-inset px-2 py-1 flex justify-between">
            <span className="text-[#bfa988]">Prod</span>
            <span className="font-mono tabular-nums font-semibold text-[#f0be5b]">+{effects.productivity}</span>
          </div>
        )}
        {effects.prosperity > 0 && (
          <div className="hud-inset px-2 py-1 flex justify-between">
            <span className="text-[#bfa988]">Prosp</span>
            <span className="font-mono tabular-nums font-semibold">{effects.prosperity}</span>
          </div>
        )}
        {effects.powerDelta !== 0 && (
          <div className="hud-inset px-2 py-1 flex justify-between col-span-2">
            <span className="text-[#bfa988]">Power</span>
            <span
              className={`font-mono tabular-nums font-semibold ${
                effects.powerDelta > 0 ? 'text-[#5ec7de]' : 'text-[#e87066]'
              }`}
            >
              {effects.powerDelta > 0 ? `+${effects.powerDelta}` : effects.powerDelta}
            </span>
          </div>
        )}
      </div>

      {/* Actions */}
      {!visitingSlug && (
        <div className="mt-3 flex flex-col gap-1.5">
          {canUpgrade && upgradeCost && (
            <button
              type="button"
              disabled={!canAffordUpgrade || isConstructing}
              onClick={() => performUpgrade(building.id)}
              className="hud-button-primary flex w-full cursor-pointer items-center justify-between px-3 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <span className="flex items-center gap-1.5">
                <ArrowUpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                Upgrade Lv {building.level + 1}
              </span>
              <span className="font-mono tabular-nums text-[10px]">
                {upgradeCost.materials ? `${upgradeCost.materials}M ` : ''}
                {upgradeCost.coins ? `${upgradeCost.coins}C ` : ''}
                {upgradeCost.research ? `${upgradeCost.research}R` : ''}
              </span>
            </button>
          )}

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => beginRelocate(building.id)}
              className="hud-button flex cursor-pointer items-center justify-center gap-1 py-1.5 text-[11px] font-semibold"
              aria-label={`Relocate ${def.name}`}
            >
              <Move className="h-3 w-3" aria-hidden="true" />
              <span>Move</span>
            </button>
            <button
              type="button"
              disabled={!def.rotatable}
              onClick={() => performRotate(building.id)}
              className="hud-button flex cursor-pointer items-center justify-center gap-1 py-1.5 text-[11px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label={`Rotate ${def.name}`}
            >
              <RotateCw className="h-3 w-3" aria-hidden="true" />
              <span>Turn</span>
            </button>
            <button
              type="button"
              disabled={!def.demolishable}
              onClick={() => performDemolish(building.id)}
              className="hud-button-danger flex cursor-pointer items-center justify-center gap-1 py-1.5 text-[11px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
              aria-label={`Demolish ${def.name}`}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
