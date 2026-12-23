import { X } from 'lucide-react';
import { useGameStore } from '../store/useGameStore';

export function ToastStack() {
  const toasts = useGameStore((s) => s.toasts);
  const dismissToast = useGameStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed left-3 top-20 z-30 flex flex-col gap-1.5 max-w-xs"
      role="status"
      aria-live="polite"
    >
      {toasts.map((t) => {
        const border =
          t.tone === 'success'
            ? 'border-[#5c9e52]'
            : t.tone === 'error'
            ? 'border-[#b84840]'
            : t.tone === 'warning'
            ? 'border-[#c88622]'
            : 'border-[#558ca3]';
        return (
          <div
            key={t.id}
            className={`hud-panel pointer-events-auto flex items-center justify-between gap-2 px-3 py-2 text-xs text-[#f6efe2] ${border}`}
          >
            <span>{t.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="cursor-pointer text-[#bfa988] hover:text-[#f6efe2]"
              aria-label="Dismiss message"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
