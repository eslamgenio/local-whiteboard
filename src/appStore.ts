// The one app-wide store, restored from autosave, plus the autosave wiring.

import { useSyncExternalStore } from 'react';
import { loadFromStorage, saveToStorage } from './persistence';
import { Store, type AppState } from './store';

export const store = new Store(loadFromStorage() ?? undefined);

/** Debounced autosave of committed elements + viewport to localStorage. */
export function attachAutosave(s: Store, delayMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastElements = s.getCommitted();
  let lastViewport = s.getState().viewport;
  const flush = () => saveToStorage(s.getCommitted(), s.getState().viewport);

  const unsubscribe = s.subscribe(() => {
    const elements = s.getCommitted();
    const viewport = s.getState().viewport;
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
