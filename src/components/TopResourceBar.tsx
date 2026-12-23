import {
  BarChart3,
  Coins,
  FlaskConical,
  GitBranch,
  Hammer,
  Moon,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { computeCityMetrics, getLevelProgress } from '../game-rules';
import { useGameStore } from '../store/useGameStore';

export function TopResourceBar() {
  const screen = useGameStore((s) => s.screen);
  const city = useGameStore((s) => s.city);
  const visitingSlug = useGameStore((s) => s.visitingSlug);
  const neighbors = useGameStore((s) => s.neighbors);
  const lighting = useGameStore((s) => s.lighting);
  const setModal = useGameStore((s) => s.setModal);
  const toggleLighting = useGameStore((s) => s.toggleLighting);
  const visitNeighbor = useGameStore((s) => s.visitNeighbor);

  if (screen !== 'playing') return null;

  const activeCity = visitingSlug
    ? neighbors.find((n) => n.slug === visitingSlug)?.state ?? city
    : city;
  const metrics = computeCityMetrics(activeCity);
  const levelInfo = getLevelProgress(activeCity.resources.xp);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-3">
      {/* Left: Town name + Level + Resources */}
      <div className="hud-panel pointer-events-auto flex flex-wrap items-center gap-3 px-3 py-1.5 sm:gap-4 sm:px-4">
        <div className="flex flex-col leading-tight pr-2 border-r border-[#4c3f32]">
          <span
            className="text-base font-bold tracking-wide text-[#f6efe2] whitespace-nowrap"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {activeCity.name}
          </span>
          <div className="flex items-center gap-2 text-[11px] text-[#d4c2a5] whitespace-nowrap">
            <span className="tabular-nums font-semibold text-[#f0be5b]">
              Lv {levelInfo.level}
            </span>
            <div
              className="h-1.5 w-14 overflow-hidden bg-[#1a1510] border border-[#4c3f32]"
              aria-label={`XP progress ${Math.round(levelInfo.ratio * 100)}%`}
            >
              <div
                className="h-full bg-[#e6a837]"
                style={{ width: `${Math.round(levelInfo.ratio * 100)}%` }}
              />
            </div>
            <span className="tabular-nums font-mono text-[10px] text-[#bfa988]">
              {levelInfo.currentXp}
              {levelInfo.nextThreshold ? `/${levelInfo.nextThreshold}` : ''} XP
            </span>
          </div>
        </div>

        {/* Core resource counters */}
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-1.5" title="Materials">
            <Hammer className="h-4 w-4 text-[#d4965b] shrink-0" aria-hidden="true" />
            <span className="tabular-nums font-mono text-sm font-bold text-[#f6efe2]">
              {activeCity.resources.materials}
            </span>
            <span className="hidden lg:inline text-[11px] text-[#bfa988]">Mat</span>
          </div>
          <div className="flex items-center gap-1.5" title="Coins">
            <Coins className="h-4 w-4 text-[#f0be5b] shrink-0" aria-hidden="true" />
            <span className="tabular-nums font-mono text-sm font-bold text-[#f6efe2]">
              {activeCity.resources.coins}
            </span>
            <span className="hidden lg:inline text-[11px] text-[#bfa988]">Coins</span>
          </div>
          <div className="flex items-center gap-1.5" title="Research">
            <FlaskConical className="h-4 w-4 text-[#5ec7de] shrink-0" aria-hidden="true" />
            <span className="tabular-nums font-mono text-sm font-bold text-[#f6efe2]">
              {activeCity.resources.research}
            </span>
            <span className="hidden lg:inline text-[11px] text-[#bfa988]">Res</span>
          </div>
          <div
            className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#4c3f32] text-xs text-[#d4c2a5]"
            title="Population and Happiness"
          >
            <span className="tabular-nums font-mono font-semibold text-[#f6efe2]">
              {metrics.population}
            </span>
            <span className="text-[#bfa988]">pop</span>
            <span aria-hidden="true" className="text-[#594a39]">·</span>
            <span
              className={`tabular-nums font-mono font-semibold ${
                metrics.happiness >= 65
                  ? 'text-[#6bd99b]'
                  : metrics.happiness >= 40
                  ? 'text-[#f0be5b]'
                  : 'text-[#e87066]'
              }`}
            >
              {metrics.happiness}%
            </span>
            <span className="text-[#bfa988]">joy</span>
          </div>
        </div>
      </div>

      {/* Right: Functional actions */}
      <nav
        className="hud-panel pointer-events-auto flex items-center gap-1.5 px-2 py-1.5"
        aria-label="Town actions"
      >
        {visitingSlug ? (
          <button
            type="button"
            onClick={() => visitNeighbor(null)}
            className="hud-button-primary cursor-pointer px-3 py-1.5 text-xs font-bold whitespace-nowrap"
          >
            Return Home
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setModal('sync')}
            className="hud-button-primary flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-bold whitespace-nowrap"
            aria-label="Open Demo GitHub Sync"
          >
            <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Sync</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setModal('stats')}
          className="hud-button flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#f6efe2] whitespace-nowrap"
          aria-label="City stats and ledger"
        >
          <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Stats</span>
        </button>

        <button
          type="button"
          onClick={() => setModal('neighbors')}
          className="hud-button flex cursor-pointer items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#f6efe2] whitespace-nowrap"
          aria-label="Visit neighbor towns"
        >
          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Towns</span>
        </button>

        <button
          type="button"
          onClick={toggleLighting}
          className="hud-button flex cursor-pointer items-center justify-center p-1.5 text-[#f6efe2]"
          aria-label={lighting === 'day' ? 'Switch to dusk lighting' : 'Switch to day lighting'}
          title={lighting === 'day' ? 'Dusk lighting' : 'Day lighting'}
        >
          {lighting === 'day' ? (
            <Moon className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Sun className="h-4 w-4 text-[#f0be5b]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setModal('settings')}
          className="hud-button flex cursor-pointer items-center justify-center p-1.5 text-[#f6efe2]"
          aria-label="Open settings"
          title="Settings"
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
        </button>
      </nav>
    </header>
  );
}
