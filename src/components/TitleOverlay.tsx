import { useEffect } from 'react';
import { useGameStore } from '../store/useGameStore';

export function TitleOverlay() {
  const screen = useGameStore((s) => s.screen);
  const startGame = useGameStore((s) => s.startGame);

  useEffect(() => {
    if (screen !== 'title') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        startGame();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [screen, startGame]);

  if (screen !== 'title') return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-6 md:p-10"
      role="region"
      aria-label="Commitopia Title Screen"
    >
      {/* Upper-left negative-space lockup over calm ocean beside the live isometric town */}
      <div className="flex flex-col items-start text-left">
        <div
          className="hud-panel pointer-events-auto flex flex-col items-start gap-3 px-6 py-5 sm:px-7 sm:py-6"
          style={{ backgroundColor: 'rgba(27, 23, 19, 0.92)' }}
        >
          {/* Custom inline SVG pixel-crest title lockup */}
          <svg
            viewBox="0 0 360 72"
            className="h-14 w-auto max-w-[300px] sm:h-16 sm:max-w-[360px]"
            aria-label="Commitopia"
            role="img"
          >
            {/* Isometric brick/house crest icon */}
            <g transform="translate(8,10)">
              <polygon points="24,2 46,14 24,26 2,14" fill="#d96b43" stroke="#1b1713" strokeWidth="2" />
              <polygon points="2,14 24,26 24,48 2,36" fill="#eadcc0" stroke="#1b1713" strokeWidth="2" />
              <polygon points="24,26 46,14 46,36 24,48" fill="#c2ad8a" stroke="#1b1713" strokeWidth="2" />
              <rect x="9" y="25" width="7" height="7" fill="#63d2e8" stroke="#1b1713" strokeWidth="1.5" />
              <rect x="31" y="27" width="7" height="12" fill="#593a22" stroke="#1b1713" strokeWidth="1.5" />
              <polygon points="24,0 32,6 24,10 16,6" fill="#f0be5b" stroke="#1b1713" strokeWidth="1.5" />
            </g>
            <text
              x="68"
              y="47"
              fill="#f6efe2"
              stroke="#1b1713"
              strokeWidth="4"
              paintOrder="stroke fill"
              fontFamily="Pixelify Sans, sans-serif"
              fontSize="44"
              fontWeight="700"
              letterSpacing="2"
            >
              COMMITOPIA
            </text>
            <rect x="68" y="56" width="276" height="3" fill="#e6a837" />
          </svg>

          <p className="text-sm font-medium tracking-wide text-[#e7dbc6]">
            Every contribution builds something.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={startGame}
              className="hud-button-primary cursor-pointer px-8 py-2.5 text-sm font-bold tracking-wide whitespace-nowrap"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Enter Town
            </button>
          </div>
          <p className="text-[11px] text-[#bfa988]">
            Demo Mode · Local browser persistence · No GitHub account required
          </p>
        </div>
      </div>

      {/* Flat borderless bottom control hint line */}
      <div className="flex justify-center pb-1">
        <p
          className="text-xs font-medium tracking-wide text-[#f6efe2]"
          style={{ textShadow: '0 2px 4px rgba(0,0,0,0.85)' }}
        >
          Drag / WASD Pan · Scroll Zoom · Click Tile to Build · Enter to Start
        </p>
      </div>
    </div>
  );
}
