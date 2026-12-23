import { useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { DevTownScene } from '../game/DevTownScene';
import { useGameStore } from '../store/useGameStore';

/**
 * Isolated Phaser canvas host. Mounts the engine once and syncs discrete store
 * snapshots into the scene without tearing down WebGL/Canvas state on HUD updates.
 */
export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<DevTownScene | null>(null);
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

    const scene = new DevTownScene();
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
        data-testid="devtown-canvas-host"
        className="h-full w-full overflow-hidden pixel-crisp"
        aria-label="Interactive isometric DevTown map"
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
