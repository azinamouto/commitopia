import { AlertTriangle, Download } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';

function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function DialogShell({
  title,
  children,
  labelledBy,
}: {
  title: string;
  labelledBy: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(12, 16, 22, 0.8)' }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div className="hud-panel w-full max-w-md p-5 text-[#f6efe2]">
        <h2
          id={labelledBy}
          className="flex items-center gap-2 text-lg font-bold leading-tight"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          <AlertTriangle className="h-5 w-5 text-[#f0be5b]" aria-hidden="true" />
          {title}
        </h2>
        <div className="mt-3 flex flex-col gap-3 text-xs text-[#e7dbc6]">{children}</div>
      </div>
    </div>
  );
}

/** Blocks play until the player decides what to do with an unreadable save. */
function RecoveryDialog() {
  const recovery = useGameStore((s) => s.recovery);
  const exportCorruptSave = useGameStore((s) => s.exportCorruptSave);
  const recoverStartNew = useGameStore((s) => s.recoverStartNew);
  const requestImport = useGameStore((s) => s.requestImport);
  const pushToast = useGameStore((s) => s.pushToast);

  if (!recovery) return null;

  const handleDownload = () => {
    const raw = exportCorruptSave();
    if (raw !== null) downloadText('commitopia-damaged-save.json', raw);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') requestImport(reader.result);
    };
    reader.onerror = () => pushToast('error', 'Could not read the selected file.');
    reader.readAsText(file);
  };

  return (
    <DialogShell title="Saved town could not be loaded" labelledBy="save-recovery-title">
      <p>{recovery.reason}</p>
      <p>
        {recovery.backup === 'saved'
          ? 'A copy of the damaged data was kept in browser storage. Nothing has been deleted or overwritten, and autosave is paused.'
          : 'No backup copy could be stored. Download the damaged data before starting a new town. Autosave is paused.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleDownload}
          className="hud-button flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Download damaged data</span>
        </button>
        <label className="hud-button flex cursor-pointer items-center gap-1.5 px-3.5 py-2 text-xs font-semibold">
          <span>Import JSON save</span>
          <input type="file" accept="application/json" onChange={handleFile} className="sr-only" />
        </label>
        <button
          type="button"
          onClick={recoverStartNew}
          className="hud-button-danger cursor-pointer px-3.5 py-2 text-xs font-bold"
        >
          Start a new town
        </button>
      </div>
    </DialogShell>
  );
}

function ImportConfirmDialog() {
  const pendingImport = useGameStore((s) => s.pendingImport);
  const city = useGameStore((s) => s.city);
  const confirmImport = useGameStore((s) => s.confirmImport);
  const cancelImport = useGameStore((s) => s.cancelImport);

  if (!pendingImport) return null;

  return (
    <DialogShell title="Replace your town?" labelledBy="import-confirm-title">
      <p>
        Importing "{pendingImport.name}" (level {pendingImport.level}) replaces your current town "
        {city.name}" (level {city.level}). Your current progress will be lost unless you exported it.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={confirmImport}
          className="hud-button-danger cursor-pointer px-3.5 py-2 text-xs font-bold"
        >
          Replace my town
        </button>
        <button
          type="button"
          onClick={cancelImport}
          autoFocus
          className="hud-button cursor-pointer px-3.5 py-2 text-xs font-semibold"
        >
          Cancel
        </button>
      </div>
    </DialogShell>
  );
}

/** Stays visible until a save succeeds, unlike toasts which expire. */
function StorageBanner() {
  const storageIssue = useGameStore((s) => s.storageIssue);
  const recovery = useGameStore((s) => s.recovery);
  const retrySave = useGameStore((s) => s.retrySave);

  if (!storageIssue || recovery) return null;

  return (
    <div
      className="hud-panel fixed bottom-3 left-1/2 z-30 flex max-w-lg -translate-x-1/2 items-center gap-3 border-[#b84840] px-3 py-2 text-xs text-[#f6efe2]"
      role="alert"
    >
      <span>{storageIssue}</span>
      <button
        type="button"
        onClick={retrySave}
        className="hud-button cursor-pointer px-2.5 py-1 text-xs font-semibold"
      >
        Retry save
      </button>
    </div>
  );
}

export function SaveDialogs() {
  return (
    <>
      <StorageBanner />
      <ImportConfirmDialog />
      <RecoveryDialog />
    </>
  );
}
