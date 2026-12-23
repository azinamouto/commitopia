import { useEffect } from 'react';
import { GameCanvas } from './components/GameCanvas';
import { TitleOverlay } from './components/TitleOverlay';
import { TopResourceBar } from './components/TopResourceBar';
import { BuildToolbar } from './components/BuildToolbar';
import { BuildingInspector } from './components/BuildingInspector';
import { HudModals } from './components/HudModals';
import { ToastStack } from './components/ToastStack';
import { SaveDialogs } from './components/SaveDialogs';
import { useGameStore } from './store/useGameStore';

export default function App() {
  const screen = useGameStore((s) => s.screen);

  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#2b5570]">
      <GameCanvas />
      <TitleOverlay />
      <TopResourceBar />
      <BuildingInspector />
      <BuildToolbar />
      <ToastStack />
      <HudModals />
      <SaveDialogs />
    </main>
  );
}
