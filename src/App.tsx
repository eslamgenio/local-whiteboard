import { useEffect, useState } from 'react';
import { notify } from './actions';
import { attachAutosave, store, useAppState } from './appStore';
import { attachFileLaunch, registerServiceWorker } from './pwa';
import { BoardCanvas, TextEditor } from './components/Board';
import { EmptyHint, HelpPanel, MenuBar, Toast, ZoomControls } from './components/Controls';
import { Sidebar } from './components/Sidebar';
import { StylePanel } from './components/StylePanel';
import { attachLibrary, initLibrary } from './library';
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
    const detach = attachLibrary(store);
    void initLibrary(store); // reconnect the boards folder chosen before, if any
    return detach;
  }, []);

  useEffect(() => {
    const detachShortcuts = attachShortcuts(store);
    const detachAutosave = attachAutosave(store, 300, () =>
      notify(
        store,
        'This board is too big for the browser’s autosave (pictures take a lot of space). ' +
          'Open a boards folder (Boards panel) or save it to a file so changes are not lost.',
        12000,
      ),
    );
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
      <Sidebar />
      <ZoomControls />
      <HelpPanel open={helpOpen} onToggle={() => setHelpOpen((open) => !open)} />
      <Toast />
    </main>
  );
}
