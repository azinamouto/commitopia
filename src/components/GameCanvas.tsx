import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import type { CityState } from '../contracts';
import { CommitopiaScene, type RenderStats } from '../game/CommitopiaScene';
import { useGameStore } from '../store/useGameStore';

declare global {
  interface Window {
    __COMMITOPIA_E2E__?: {
      tileToClient: (gx: number, gy: number) => { x: number; y: number };
      camera: () => { scrollX: number; scrollY: number; zoom: number };
      city: () => CityState;
      store: () => ReturnType<typeof useGameStore.getState>;
      renderStats: () => RenderStats;
    };
  }
}

/**
 * Isolated Phaser canvas host. Mounts the engine once and syncs discrete store
 * snapshots into the scene without tearing down WebGL/Canvas state on HUD updates.
 */
export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<CommitopiaScene | null>(null);
  const gameRef = useRef<Phaser.Game | null>(null);

  const screen = useGameStore((s) => s.screen);
  const city = useGameStore((s) => s.city);
  const neighbors = useGameStore((s) => s.neighbors);
  const visitingSlug = useGameStore((s) => s.visitingSlug);
  const activeTool = useGameStore((s) => s.activeTool);
  const selectedBuildingId = useGameStore((s) => s.selectedBuildingId);
  const lighting = useGameStore((s) => s.lighting);
  const cameraCommand = useGameStore((s) => s.cameraCommand);

  const displayedCity = visitingSlug
    ? neighbors.find((n) => n.slug === visitingSlug)?.state ?? city
    : city;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || gameRef.current) return;

    const scene = new CommitopiaScene();
    scene.initSceneCallbacks((gx, gy, bId) => {
      useGameStore.getState().handleTileClick(gx, gy, bId);
    });
    sceneRef.current = scene;

    const game = new Phaser.Game({
      type: Phaser.CANVAS,
      parent: el,
      width: el.clientWidth || window.innerWidth,
      height: el.clientHeight || window.innerHeight,
      backgroundColor: '#2b5570',
      pixelArt: true,
      antialias: false,
      roundPixels: true,
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      scene: [scene],
    });
    gameRef.current = game;

    // Read-only test bridge, compiled in only when the dev server runs with VITE_E2E=true.
    // It exposes tile geometry so E2E tests can click real canvas pixels; it never mutates state.
    if (import.meta.env.VITE_E2E === 'true') {
      window.__COMMITOPIA_E2E__ = {
        tileToClient: (gx, gy) => scene.getTileScreenPoint(gx, gy),
        camera: () => scene.getCameraState(),
        city: () => useGameStore.getState().city,
        store: () => useGameStore.getState(),
        renderStats: () => scene.getRenderStats(),
      };
    }

    const handleContext = (e: MouseEvent) => e.preventDefault();
    el.addEventListener('contextmenu', handleContext);

    const timer = window.setInterval(() => {
      useGameStore.getState().tickConstructions();
    }, 300);

    return () => {
      window.clearInterval(timer);
      el.removeEventListener('contextmenu', handleContext);
      game.destroy(true);
      gameRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.applySnapshot({
      screen,
      city: displayedCity,
      activeTool,
      selectedBuildingId,
      lighting,
      readOnly: Boolean(visitingSlug),
    });
  }, [screen, displayedCity, activeTool, selectedBuildingId, lighting, visitingSlug]);

  useEffect(() => {
    if (!cameraCommand) return;
    sceneRef.current?.executeCameraCommand(cameraCommand.type);
  }, [cameraCommand]);

  return (
    <div className="fixed inset-0 h-full w-full overflow-hidden">
      <div
        ref={containerRef}
        data-testid="commitopia-canvas-host"
        className="h-full w-full overflow-hidden pixel-crisp"
        aria-label="Interactive isometric Commitopia map"
      />
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
        style={{
          backgroundColor: 'rgba(18, 28, 52, 0.32)',
          opacity: lighting === 'dusk' ? 1 : 0,
        }}
        aria-hidden="true"
      />
    </div>
  );
}
