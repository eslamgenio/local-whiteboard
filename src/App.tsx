import { useEffect, useState } from 'react';
import { attachAutosave, store, useAppState } from './appStore';
import { attachFileLaunch, registerServiceWorker } from './pwa';
import { BoardCanvas, TextEditor } from './components/Board';
import { EmptyHint, HelpPanel, MenuBar, Toast, ZoomControls } from './components/Controls';
import { StylePanel } from './components/StylePanel';
import { Toolbar } from './components/Toolbar';
import { attachShortcuts } from './shortcuts';

export default function App() {
  const [helpOpen, setHelpOpen] = useState(false);
  const { theme } = useAppState();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    registerServiceWorker();
    attachFileLaunch(store);
  }, []);

  useEffect(() => {
    const detachShortcuts = attachShortcuts(store);
    const detachAutosave = attachAutosave(store);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      if (e.key === '?') setHelpOpen((open) => !open);
      if (e.key === 'Escape') setHelpOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      detachShortcuts();
      detachAutosave();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <main className="app">
      <BoardCanvas />
      <TextEditor />
      <EmptyHint />
      <div className="top-left">
        <MenuBar />
        <StylePanel />
      </div>
      <Toolbar />
      <ZoomControls />
      <HelpPanel open={helpOpen} onToggle={() => setHelpOpen((open) => !open)} />
      <Toast />
    </main>
  );
}
