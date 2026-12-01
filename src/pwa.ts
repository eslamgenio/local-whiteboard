// Installable app support: offline service worker + opening files from Windows Explorer.

import { openDroppedFile } from './actions';
import { rememberFileHandle } from './persistence';
import type { Store } from './store';

/**
 * Register the service worker (production build only). It caches the app so the
 * installed version opens even when no local server is running.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Offline support is a bonus; the app works without it.
  });
}

interface LaunchFileHandle {
  name: string;
  getFile(): Promise<File>;
}
interface LaunchQueue {
  setConsumer(consumer: (params: { files: LaunchFileHandle[] }) => void): void;
}

let attached = false;

/**
 * When the installed app is opened from a file (double-click / "Open with"),
 * the browser hands us the file through `window.launchQueue`.
 */
export function attachFileLaunch(store: Store): void {
  const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
  if (!queue || attached) return;
  attached = true;
  queue.setConsumer((params) => {
    const handle = params.files[0];
    if (!handle) return;
    void (async () => {
      await openDroppedFile(store, await handle.getFile());
      // Our own boards can be saved straight back with Ctrl+S.
      if (handle.name.endsWith('.json')) rememberFileHandle(handle);
    })();
  });
}
