import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  GitBranch,
  MapPin,
  RefreshCw,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ACHIEVEMENTS,
  CONTRIBUTION_REWARD_RULES,
  EXPANSION_TIERS,
  computeCityMetrics,
  getLevelProgress,
  hasEnoughResources,
} from '../game-rules';
import { demoContributionProvider } from '../services/demoContributionProvider';
import { useGameStore } from '../store/useGameStore';

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(12, 16, 22, 0.65)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="hud-panel flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden text-[#f6efe2]">
        <div className="flex items-start justify-between gap-4 border-b border-[#45392c] px-5 py-3.5">
          <div>
            <h2
              className="text-lg font-bold leading-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[#bfa988]">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="hud-button cursor-pointer p-1.5 text-[#e7dbc6]"
            aria-label={`Close ${title}`}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="overflow-y-auto p-5 hud-scroll">{children}</div>
      </div>
    </div>
  );
}

export function HudModals() {
  const activeModal = useGameStore((s) => s.activeModal);
  const setModal = useGameStore((s) => s.setModal);

  if (activeModal === 'none') return null;
  if (activeModal === 'sync') return <SyncModal onClose={() => setModal('none')} />;
  if (activeModal === 'stats') return <StatsModal onClose={() => setModal('none')} />;
  if (activeModal === 'neighbors') return <NeighborsModal onClose={() => setModal('none')} />;
  return <SettingsModal onClose={() => setModal('none')} />;
}

function SyncModal({ onClose }: { onClose: () => void }) {
  const city = useGameStore((s) => s.city);
  const syncing = useGameStore((s) => s.syncing);
  const lastSyncSummary = useGameStore((s) => s.lastSyncSummary);
  const syncDemoBatch = useGameStore((s) => s.syncDemoBatch);
  const totalBatches = demoContributionProvider.getAvailableBatchCount();

  return (
    <ModalFrame
      title="Contribution Sync (Demo Mode)"
      subtitle="Simulated developer activity exercising real reward caps and deduplication."
      onClose={onClose}
    >
      <div className="hud-inset p-3 text-xs text-[#e7dbc6]">
        <strong className="text-[#f0be5b]">Not connected to live GitHub:</strong>{' '}
        This browser preview uses <span className="font-mono">DemoContributionProvider</span>.
        Production GitHub OAuth, GraphQL calendar sync, and encrypted token storage run in the NestJS API (see <span className="font-mono">docs/GITHUB_INTEGRATION.md</span>).
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-[#d4c2a5]">
          <div>
            Processed unique events:{' '}
            <span className="font-mono tabular-nums font-bold text-[#f6efe2]">
              {city.processedEventKeys.length}
            </span>
          </div>
          <div className="mt-0.5 text-[#bfa988]">
            Demo batches synced:{' '}
            <span className="font-mono tabular-nums">{city.demoBatchIndex}</span>/{totalBatches}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncing || city.demoBatchIndex >= totalBatches}
            onClick={() => void syncDemoBatch(false)}
            className="hud-button-primary flex cursor-pointer items-center gap-1.5 px-4 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {syncing
                ? 'Syncing…'
                : city.demoBatchIndex >= totalBatches
                ? 'All Demo Batches Synced'
                : 'Sync Next Demo Batch'}
            </span>
          </button>
          <button
            type="button"
            disabled={syncing || city.demoBatchIndex === 0}
            onClick={() => void syncDemoBatch(true)}
            className="hud-button flex cursor-pointer items-center gap-1.5 px-3 py-2 text-xs font-semibold disabled:opacity-40"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Re-sync Same Batch</span>
          </button>
        </div>
      </div>

      {lastSyncSummary && (
        <div className="mt-4 border-t border-[#45392c] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-[#f6efe2]">{lastSyncSummary.batchLabel}</span>
            <span className="font-mono tabular-nums text-[#d4c2a5]">
              {lastSyncSummary.ingested} rewarded · {lastSyncSummary.deduplicated} duplicate · {lastSyncSummary.capped} capped
            </span>
          </div>
          <div className="mt-2 flex flex-col gap-1 max-h-48 overflow-y-auto hud-scroll pr-1">
            {lastSyncSummary.details.map((ev) => (
              <div
                key={ev.externalKey}
                className="hud-inset flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
              >
                <div className="min-w-0 truncate">
                  <span className="font-mono text-[10px] text-[#bfa988]">
                    {ev.type}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-[#594a39]">·</span>
                  <span className="text-[#f6efe2]">{ev.summary}</span>
                </div>
                <span
                  className={`shrink-0 font-mono text-[10px] tabular-nums ${
                    ev.status === 'rewarded'
                      ? 'text-[#6bd99b]'
                      : ev.status === 'duplicate'
                      ? 'text-[#bfa988]'
                      : 'text-[#e6a837]'
                  }`}
                >
                  {ev.status === 'rewarded'
                    ? [
                        ev.reward.materials ? `+${ev.reward.materials}M` : '',
                        ev.reward.coins ? `+${ev.reward.coins}C` : '',
                        ev.reward.research ? `+${ev.reward.research}R` : '',
                        ev.reward.xp ? `+${ev.reward.xp}XP` : '',
                      ]
                        .filter(Boolean)
                        .join(' ')
                    : ev.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 border-t border-[#45392c] pt-4">
        <h3 className="text-xs font-bold text-[#f6efe2] mb-2">Reward Rules & Daily Caps</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
          {Object.values(CONTRIBUTION_REWARD_RULES).map((r) => (
            <div key={r.type} className="hud-inset flex items-center justify-between gap-2 px-2.5 py-1.5">
              <span className="text-[#e7dbc6] truncate">{r.label}</span>
              <span className="font-mono tabular-nums text-[#bfa988] shrink-0">
                max {r.hardCapPerDay}/d
              </span>
            </div>
          ))}
        </div>
      </div>
    </ModalFrame>
  );
}

function StatsModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'overview' | 'ledger'>('overview');
  const city = useGameStore((s) => s.city);
  const performExpandTerritory = useGameStore((s) => s.performExpandTerritory);

  const metrics = computeCityMetrics(city);
  const levelInfo = getLevelProgress(city.resources.xp);
  const nextExpansion = EXPANSION_TIERS.find((t) => t.size > city.unlockedGridSize);
  const canExpand =
    nextExpansion &&
    city.level >= nextExpansion.requiredLevel &&
    hasEnoughResources(city.resources, nextExpansion.cost);

  return (
    <ModalFrame
      title={`${city.name} Overview`}
      subtitle={`Level ${levelInfo.level} · ${levelInfo.title} · Rules v${city.rulesVersion}`}
      onClose={onClose}
    >
      <div className="flex gap-1 border-b border-[#45392c] mb-4">
        <button
          type="button"
          onClick={() => setTab('overview')}
          className={`cursor-pointer px-3 py-1.5 text-xs font-semibold border-b-2 ${
            tab === 'overview'
              ? 'border-[#e6a837] text-[#f6efe2]'
              : 'border-transparent text-[#bfa988]'
          }`}
        >
          Stats & Expansion
        </button>
        <button
          type="button"
          onClick={() => setTab('ledger')}
          className={`cursor-pointer px-3 py-1.5 text-xs font-semibold border-b-2 ${
            tab === 'ledger'
              ? 'border-[#e6a837] text-[#f6efe2]'
              : 'border-transparent text-[#bfa988]'
          }`}
        >
          Ledger ({city.ledger.length})
        </button>
      </div>

      {tab === 'overview' ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            <StatTile label="Population" value={String(metrics.population)} />
            <StatTile label="Happiness" value={`${metrics.happiness}%`} accent={metrics.happiness >= 65 ? 'green' : 'gold'} />
            <StatTile label="Productivity" value={String(metrics.productivity)} />
            <StatTile label="Prosperity" value={String(metrics.prosperity)} />
            <StatTile
              label="Power Balance"
              value={`${metrics.powerBalance >= 0 ? '+' : ''}${metrics.powerBalance}`}
              accent={metrics.powerBalance >= 0 ? 'cyan' : 'red'}
            />
            <StatTile label="Territory" value={`${city.unlockedGridSize}×${city.unlockedGridSize}`} />
          </div>

          {/* Territory Expansion */}
          <div className="mt-4 hud-inset p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-bold text-[#f6efe2]">
                {nextExpansion ? nextExpansion.label : 'Full Island Unlocked (16×16)'}
              </div>
              {nextExpansion && (
                <div className="mt-0.5 text-[#bfa988] tabular-nums">
                  Requires Lv {nextExpansion.requiredLevel} ·{' '}
                  {[
                    nextExpansion.cost.materials ? `${nextExpansion.cost.materials}M` : '',
                    nextExpansion.cost.coins ? `${nextExpansion.cost.coins}C` : '',
                    nextExpansion.cost.research ? `${nextExpansion.cost.research}R` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
            {nextExpansion && (
              <button
                type="button"
                disabled={!canExpand}
                onClick={performExpandTerritory}
                className="hud-button-primary cursor-pointer px-4 py-1.5 text-xs font-bold disabled:opacity-45 disabled:cursor-not-allowed"
              >
                Expand Land
              </button>
            )}
          </div>

          {/* Achievements */}
          <div className="mt-4">
            <h3 className="text-xs font-bold text-[#f6efe2] mb-2">
              Achievements ({city.unlockedAchievements.length}/{ACHIEVEMENTS.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {ACHIEVEMENTS.map((a) => {
                const done = city.unlockedAchievements.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className={`hud-inset flex items-start gap-2 p-2 text-xs ${
                      done ? 'border-[#5c8f43]' : 'opacity-70'
                    }`}
                  >
                    <CheckCircle2
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        done ? 'text-[#6bd99b]' : 'text-[#594a39]'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-[#f6efe2]">{a.title}</div>
                      <div className="text-[11px] text-[#bfa988]">{a.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-1 max-h-80 overflow-y-auto hud-scroll pr-1">
          {city.ledger.map((tx) => (
            <div
              key={tx.id}
              className="hud-inset flex items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <div className="truncate font-medium text-[#f6efe2]">{tx.reason}</div>
                <div className="text-[10px] font-mono text-[#bfa988]">
                  {tx.source} · {tx.timestamp.slice(0, 19).replace('T', ' ')}
                </div>
              </div>
              <div className="shrink-0 font-mono text-[11px] tabular-nums text-[#e7dbc6]">
                {formatDelta(tx.delta)}
              </div>
            </div>
          ))}
        </div>
      )}
    </ModalFrame>
  );
}

function NeighborsModal({ onClose }: { onClose: () => void }) {
  const neighbors = useGameStore((s) => s.neighbors);
  const visitingSlug = useGameStore((s) => s.visitingSlug);
  const visitNeighbor = useGameStore((s) => s.visitNeighbor);

  return (
    <ModalFrame
      title="Visit Neighbor Towns"
      subtitle="Seeded read-only showcase towns illustrating growth milestones."
      onClose={onClose}
    >
      <div className="flex flex-col gap-2.5">
        <div className="hud-inset flex items-center justify-between gap-3 p-3">
          <div>
            <div className="text-sm font-bold text-[#f6efe2]">Your Town</div>
            <div className="text-xs text-[#bfa988]">Editable local save</div>
          </div>
          <button
            type="button"
            onClick={() => visitNeighbor(null)}
            className={`${visitingSlug ? 'hud-button-primary' : 'hud-button'} cursor-pointer px-3.5 py-1.5 text-xs font-bold`}
          >
            {visitingSlug ? 'Return Home' : 'Currently Here'}
          </button>
        </div>

        {neighbors.map((n) => {
          const m = computeCityMetrics(n.state);
          const isCurrent = visitingSlug === n.slug;
          return (
            <div
              key={n.slug}
              className="hud-inset flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-[#f0be5b]" aria-hidden="true" />
                  <span className="text-sm font-bold text-[#f6efe2]">{n.name}</span>
                  <span className="font-mono text-xs text-[#d4c2a5]">Lv {n.level}</span>
                </div>
                <div className="mt-0.5 text-xs text-[#bfa988]">{n.tagline}</div>
                <div className="mt-1 font-mono text-[11px] tabular-nums text-[#e7dbc6]">
                  {m.population} pop · {m.happiness}% joy · {m.productivity} prod · {n.state.unlockedGridSize}×{n.state.unlockedGridSize}
                </div>
              </div>
              <button
                type="button"
                onClick={() => visitNeighbor(n.slug)}
                className={`${isCurrent ? 'hud-button' : 'hud-button-primary'} cursor-pointer px-4 py-1.5 text-xs font-bold`}
              >
                {isCurrent ? 'Visiting' : 'Visit Town'}
              </button>
            </div>
          );
        })}
      </div>
    </ModalFrame>
  );
}

function SettingsModal({ onClose }: { onClose: () => void }) {
  const city = useGameStore((s) => s.city);
  const soundEnabled = useGameStore((s) => s.soundEnabled);
  const toggleSound = useGameStore((s) => s.toggleSound);
  const renameCity = useGameStore((s) => s.renameCity);
  const resetCity = useGameStore((s) => s.resetCity);
  const exportCityJson = useGameStore((s) => s.exportCityJson);
  const requestImport = useGameStore((s) => s.requestImport);
  const pushToast = useGameStore((s) => s.pushToast);

  const [nameInput, setNameInput] = useState(city.name);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleDownload = () => {
    const json = exportCityJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${city.slug || 'commitopia'}-save.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Clear the input so choosing the same file again after a cancel still fires onChange.
    e.target.value = '';
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (requestImport(reader.result)) onClose();
      } else {
        pushToast('error', 'Could not read the selected file. Your current town is unchanged.');
      }
    };
    reader.onerror = () => {
      pushToast('error', 'Could not read the selected file. Your current town is unchanged.');
    };
    reader.readAsText(file);
  };

  return (
    <ModalFrame
      title="Settings & Save Data"
      subtitle="Town state is persisted automatically to browser localStorage."
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            renameCity(nameInput);
          }}
          className="flex items-end gap-2"
        >
          <div className="flex-1">
            <label htmlFor="town-name-input" className="block text-xs font-semibold text-[#e7dbc6] mb-1">
              Town Name
            </label>
            <input
              id="town-name-input"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={28}
              className="w-full bg-[#1a1510] border border-[#594a39] px-3 py-2 text-xs text-[#f6efe2]"
            />
          </div>
          <button
            type="submit"
            className="hud-button-primary cursor-pointer px-4 py-2 text-xs font-bold"
          >
            Save
          </button>
        </form>

        <div className="hud-inset flex items-center justify-between px-3 py-2.5">
          <div>
            <div className="text-xs font-bold text-[#f6efe2]">Sound Effects</div>
            <div className="text-[11px] text-[#bfa988]">Synthesized build and sync chimes</div>
          </div>
          <button
            type="button"
            onClick={toggleSound}
            className="hud-button flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#6bd99b]" aria-hidden="true" />
                <span>On</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#bfa988]" aria-hidden="true" />
                <span>Off</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#45392c] pt-4">
          <button
            type="button"
            onClick={handleDownload}
            className="hud-button flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export JSON Save</span>
          </button>
          <label className="hud-button flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold">
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Import JSON Save</span>
            <input
              type="file"
              accept="application/json"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>
        </div>

        <div className="border-t border-[#45392c] pt-4 flex items-center justify-between gap-2">
          <div className="text-xs text-[#bfa988]">
            Reset clears local progress and restores the starter plot.
          </div>
          {confirmReset ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  resetCity();
                  setConfirmReset(false);
                  onClose();
                }}
                className="hud-button-danger cursor-pointer px-3 py-1.5 text-xs font-bold"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="hud-button cursor-pointer px-2.5 py-1.5 text-xs"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="hud-button-danger flex cursor-pointer items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Town</span>
            </button>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}

function StatTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: 'green' | 'gold' | 'cyan' | 'red';
}) {
  const color =
    accent === 'green'
      ? 'text-[#6bd99b]'
      : accent === 'gold'
      ? 'text-[#f0be5b]'
      : accent === 'cyan'
      ? 'text-[#5ec7de]'
      : accent === 'red'
      ? 'text-[#e87066]'
      : 'text-[#f6efe2]';
  return (
    <div className="hud-inset p-2.5">
      <div className="text-[11px] text-[#bfa988]">{label}</div>
      <div className={`mt-0.5 font-mono text-base font-bold tabular-nums ${color}`}>
        {value}
      </div>
    </div>
  );
}

function formatDelta(delta: {
  materials?: number;
  coins?: number;
  research?: number;
  xp?: number;
}): string {
  const parts: string[] = [];
  if (delta.materials) parts.push(`${delta.materials > 0 ? '+' : ''}${delta.materials}M`);
  if (delta.coins) parts.push(`${delta.coins > 0 ? '+' : ''}${delta.coins}C`);
  if (delta.research) parts.push(`${delta.research > 0 ? '+' : ''}${delta.research}R`);
  if (delta.xp) parts.push(`${delta.xp > 0 ? '+' : ''}${delta.xp}XP`);
  return parts.join(' ');
}
