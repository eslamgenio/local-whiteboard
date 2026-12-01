// The one app-wide store, restored from autosave, plus autosave and preference wiring.

import { useSyncExternalStore } from 'react';
import { loadFromStorage, saveToStorage } from './persistence';
import { Store, type AppState, type Preferences } from './store';

const PREFS_KEY = 'local-whiteboard:prefs';

function loadPreferences(): Partial<Preferences> {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Preferences> | null;
    if (raw && typeof raw === 'object') {
      return {
        gridOn: raw.gridOn === true,
        theme: raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : undefined,
      };
    }
  } catch {
    // ignore unreadable preferences
  }
  // First run: follow the Windows light/dark setting.
  const dark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  return { theme: dark ? 'dark' : 'light' };
}

const saved = loadFromStorage();
export const store = new Store({
  elements: saved?.elements,
  files: saved?.files,
  viewport: saved?.viewport,
  preferences: loadPreferences(),
});

/**
 * Debounced autosave of committed elements + viewport (+ their images), and immediate saving of
 * preferences. `onTooBig` is called once if the board no longer fits in browser storage.
 */
export function attachAutosave(s: Store, delayMs = 300, onTooBig?: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastElements = s.getCommitted();
  let lastViewport = s.getState().viewport;
  let lastPrefs = `${s.getState().gridOn}|${s.getState().theme}`;
  let warned = false;
  const flush = () => {
    const ok = saveToStorage(s.getCommitted(), s.getState().viewport, s.getState().files);
    if (!ok && !warned) {
      warned = true;
      onTooBig?.();
    }
  };

  const unsubscribe = s.subscribe(() => {
    const { gridOn, theme, viewport } = s.getState();
    const prefs = `${gridOn}|${theme}`;
    if (prefs !== lastPrefs) {
      lastPrefs = prefs;
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify({ gridOn, theme }));
      } catch {
        // storage blocked: preferences just won't persist
      }
    }
    const elements = s.getCommitted();
    if (elements === lastElements && viewport === lastViewport) return;
    lastElements = elements;
    lastViewport = viewport;
    clearTimeout(timer);
    timer = setTimeout(flush, delayMs);
  });
  // Save immediately if the tab is closed before the timer fires.
  window.addEventListener('beforeunload', flush);
  return () => {
    unsubscribe();
    clearTimeout(timer);
    window.removeEventListener('beforeunload', flush);
  };
}

export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.getState);
}
