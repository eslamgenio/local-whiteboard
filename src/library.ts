// Boards library: a folder on disk (picked once, remembered across launches) holding one
// file per board. The open board is saved into its own file shortly after every change,
// in addition to the browser autosave. Uses the File System Access API (Edge/Chrome);
// without it the app keeps its single-board behavior and the Boards panel is hidden.

import { libraryHooks, notify, zoomToFit } from './actions';
import { parseScene, serializeScene, storageSavedAt, type LoadedScene } from './persistence';
import type { Store } from './store';

// ---------- File System Access API (the parts we use) ----------

type PermissionMode = { mode: 'readwrite' };
interface Writable {
  write(data: string): Promise<void>;
  close(): Promise<void>;
}
export interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<Writable>;
  move?: (name: string) => Promise<void>;
}
export interface DirectoryHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<FileHandle | DirectoryHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string): Promise<void>;
  queryPermission?: (opts: PermissionMode) => Promise<PermissionState>;
  requestPermission?: (opts: PermissionMode) => Promise<PermissionState>;
}
interface DirectoryPickerWindow {
  showDirectoryPicker?: (opts?: unknown) => Promise<DirectoryHandle>;
}

export function foldersSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
  );
}

// ---------- Remembering the folder (IndexedDB can store directory handles) ----------

const DB_NAME = 'local-whiteboard';
const DB_STORE = 'handles';
const FOLDER_KEY = 'boardsFolder';
const CURRENT_KEY = 'local-whiteboard:currentBoard';
const COLLAPSED_KEY = 'local-whiteboard:sidebarCollapsed';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(db.transaction(DB_STORE, mode).objectStore(DB_STORE));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function loadFolderHandle(): Promise<DirectoryHandle | null> {
  try {
    return (await idb<DirectoryHandle | undefined>('readonly', (s) => s.get(FOLDER_KEY))) ?? null;
  } catch {
    return null;
  }
}

async function storeFolderHandle(handle: DirectoryHandle): Promise<void> {
  try {
    await idb('readwrite', (s) => s.put(handle, FOLDER_KEY));
  } catch {
    // Not remembered across launches; works for this session.
  }
}

function rememberCurrent(folder: string, file: string | null): void {
  try {
    if (file) localStorage.setItem(CURRENT_KEY, JSON.stringify({ folder, file }));
    else localStorage.removeItem(CURRENT_KEY);
  } catch {
    // storage blocked
  }
}

function rememberedCurrent(folder: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CURRENT_KEY) ?? 'null') as {
      folder?: string;
      file?: string;
    } | null;
    return raw && raw.folder === folder && typeof raw.file === 'string' ? raw.file : null;
  } catch {
    return null;
  }
}

// ---------- State ----------

export interface BoardEntry {
  /** File name in the folder, e.g. "Roadmap.json". */
  name: string;
  /** Name shown to the user (without extension). */
  title: string;
  /** Our own board, or an Excalidraw file (converted to a board when opened). */
  kind: 'board' | 'excalidraw';
  lastModified: number;
}

export interface ImportReportItem {
  file: string;
  /** Board file written (unset when the file could not be imported). */
  savedAs?: string;
  elements?: number;
  warnings: string[];
  error?: string;
}

export type SaveStatus = 'saved' | 'unsaved' | 'saving' | 'error';

export interface LibraryState {
  supported: boolean;
  /** none = no folder chosen; needs-permission = remembered, but the browser asks again. */
  status: 'none' | 'needs-permission' | 'ready';
  folderName: string | null;
  boards: BoardEntry[];
  /** File name of the board being edited, or null when the canvas isn't one of the folder's boards. */
  current: string | null;
  save: SaveStatus;
  saveError: string | null;
  importReport: ImportReportItem[] | null;
  collapsed: boolean;
}

export const BOARD_EXT = '.json';
export const EXCALIDRAW_EXT = '.excalidraw';
/** How long after a change the open board is written to its file. */
export const FILE_SAVE_DELAY = 1000;

function initialCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

let state: LibraryState = {
  supported: foldersSupported(),
  status: 'none',
  folderName: null,
  boards: [],
  current: null,
  save: 'saved',
  saveError: null,
  importReport: null,
  collapsed: initialCollapsed(),
};
const listeners = new Set<() => void>();
let folder: DirectoryHandle | null = null;

function setState(patch: Partial<LibraryState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const library = {
  getState: (): LibraryState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function setSidebarCollapsed(collapsed: boolean): void {
  setState({ collapsed });
  try {
    localStorage.setItem(COLLAPSED_KEY, String(collapsed));
  } catch {
    // not remembered
  }
}

// ---------- Names ----------

/** "Roadmap.json" -> "Roadmap"; "Old.excalidraw" -> "Old". */
export function titleOf(fileName: string): string {
  return fileName.replace(/\.(json|excalidraw)$/i, '');
}

/** Characters Windows does not allow in file names are replaced; empty names become "Untitled". */
export function cleanTitle(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/[. ]+$/, '')
    .trim();
  return cleaned || 'Untitled';
}

/**
 * A file name based on `title` that is not in `taken` (compared case-insensitively, like
 * Windows): "Plan.json", then "Plan (2).json", "Plan (3).json"…
 */
export function uniqueName(title: string, taken: Iterable<string>, ext = BOARD_EXT): string {
  const lower = new Set([...taken].map((n) => n.toLowerCase()));
  const base = cleanTitle(title);
  let name = `${base}${ext}`;
  for (let i = 2; lower.has(name.toLowerCase()); i++) name = `${base} (${i})${ext}`;
  return name;
}

export function sortBoards(boards: BoardEntry[]): BoardEntry[] {
  return [...boards].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
  );
}

// ---------- Folder access ----------

async function hasPermission(handle: DirectoryHandle, ask: boolean): Promise<boolean> {
  const opts: PermissionMode = { mode: 'readwrite' };
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission(opts)) === 'granted') return true;
  return ask && handle.requestPermission ? (await handle.requestPermission(opts)) === 'granted' : false;
}

async function listFolder(dir: DirectoryHandle): Promise<BoardEntry[]> {
  const out: BoardEntry[] = [];
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file') continue;
    const lower = entry.name.toLowerCase();
    const kind = lower.endsWith(BOARD_EXT) ? 'board' : lower.endsWith(EXCALIDRAW_EXT) ? 'excalidraw' : null;
    if (!kind) continue;
    let lastModified = 0;
    try {
      lastModified = (await entry.getFile()).lastModified;
    } catch {
      // unreadable right now: still listed
    }
    out.push({ name: entry.name, title: titleOf(entry.name), kind, lastModified });
  }
  return sortBoards(out);
}

async function fileExists(dir: DirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getFileHandle(name);
    return true;
  } catch {
    return false;
  }
}

async function writeFile(dir: DirectoryHandle, name: string, text: string): Promise<void> {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

/** Write `text` as a new file named after `title`, never overwriting an existing file. */
async function writeNewFile(
  dir: DirectoryHandle,
  title: string,
  text: string,
  taken: Set<string>,
): Promise<string> {
  let name = uniqueName(title, taken);
  // The listing may be stale (files added outside the app): check the disk too.
  while (await fileExists(dir, name)) {
    taken.add(name);
    name = uniqueName(title, taken);
  }
  taken.add(name);
  await writeFile(dir, name, text);
  return name;
}

export async function refreshBoards(): Promise<void> {
  if (!folder) return;
  try {
    setState({ boards: await listFolder(folder) });
  } catch (e) {
    setState({ saveError: `Could not read the folder: ${(e as Error).message}` });
  }
}

// ---------- Saving the open board into its file ----------

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let writing: Promise<void> = Promise.resolve();
let appStore: Store | null = null;

/** Write the open board to its file now (waits for earlier writes first). */
export function flushSave(): Promise<void> {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  const s = appStore;
  const dir = folder;
  const name = state.current;
  if (!s || !dir || !name || state.save === 'saved') return writing;
  const text = serializeScene(s.getCommitted(), s.getState().viewport, s.getState().files);
  setState({ save: 'saving' });
  writing = writing
    .then(() => writeFile(dir, name, text))
    .then(() => {
      // Only mark saved if nothing changed while writing.
      if (state.current === name && state.save === 'saving') setState({ save: 'saved', saveError: null });
      const now = Date.now();
      setState({ boards: state.boards.map((b) => (b.name === name ? { ...b, lastModified: now } : b)) });
    })
    .catch((e: unknown) => {
      setState({ save: 'error', saveError: `Could not save ${name}: ${(e as Error).message}` });
    });
  return writing;
}

function scheduleSave(): void {
  setState({ save: 'unsaved' });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void flushSave(), FILE_SAVE_DELAY);
}

/** Watch the board and save the open one to its file after each change. */
function attachFileAutosave(s: Store): () => void {
  let lastElements = s.getCommitted();
  let lastViewport = s.getState().viewport;
  const unsubscribe = s.subscribe(() => {
    const elements = s.getCommitted();
    const viewport = s.getState().viewport;
    if (elements === lastElements && viewport === lastViewport) return;
    lastElements = elements;
    lastViewport = viewport;
    if (state.current && state.status === 'ready') scheduleSave();
  });
  // Try to get the last change out when the window closes (best effort: writes are async).
  const onHide = () => {
    if (document.visibilityState === 'hidden' && state.save === 'unsaved') void flushSave();
  };
  document.addEventListener('visibilitychange', onHide);
  return () => {
    unsubscribe();
    document.removeEventListener('visibilitychange', onHide);
  };
}

// ---------- Opening boards ----------

/**
 * Save the open board before another one replaces it. If that fails, stay on it
 * (its latest changes would otherwise only be in the browser autosave, which the next board replaces).
 */
async function saveBeforeLeaving(s: Store): Promise<boolean> {
  await flushSave();
  if (state.current && state.save === 'error') {
    notify(
      s,
      `${state.saveError ?? 'Could not save the open board'}. Staying on it so nothing is lost.`,
      8000,
    );
    return false;
  }
  return true;
}

function setCurrent(name: string | null): void {
  setState({ current: name, save: 'saved', saveError: null });
  if (state.folderName) rememberCurrent(state.folderName, name);
}

/** Put a board on the canvas. Call setCurrent afterwards to link it to its file. */
function showScene(s: Store, scene: LoadedScene): void {
  // Unlink first, so loading this board is never saved into the previously open file.
  clearTimeout(saveTimer);
  setState({ current: null });
  s.addFiles(scene.files);
  s.setTool('select');
  s.load(scene.elements, scene.viewport);
  if (!scene.viewport) zoomToFit(s);
}

async function readScene(dir: DirectoryHandle, name: string): Promise<LoadedScene> {
  const file = await (await dir.getFileHandle(name)).getFile();
  return parseScene(await file.text());
}

/** Open a board of the folder. Excalidraw files are first converted into a new board file. */
export async function openBoardFile(s: Store, name: string): Promise<void> {
  const dir = folder;
  if (!dir) return;
  if (!(await saveBeforeLeaving(s))) return;
  try {
    const scene = await readScene(dir, name);
    let target = name;
    if (name.toLowerCase().endsWith(EXCALIDRAW_EXT)) {
      const taken = new Set(state.boards.map((b) => b.name));
      target = await writeNewFile(
        dir,
        titleOf(name),
        serializeScene(scene.elements, undefined, scene.files),
        taken,
      );
      await refreshBoards();
      notify(s, [`Converted ${name} to ${target}`, ...scene.warnings].join('. '), 6000);
    } else if (scene.warnings.length > 0) {
      notify(s, scene.warnings.join('. '), 6000);
    }
    showScene(s, scene);
    setCurrent(target);
  } catch (e) {
    notify(s, `Could not open ${name}: ${(e as Error).message}`);
  }
}

/** Create an empty board file and open it. */
export async function newBoard(s: Store): Promise<void> {
  const dir = folder;
  if (!dir) return;
  if (!(await saveBeforeLeaving(s))) return;
  try {
    const taken = new Set(state.boards.map((b) => b.name));
    const name = await writeNewFile(dir, 'Untitled', serializeScene([]), taken);
    await refreshBoards();
    showScene(s, { elements: [], files: {}, viewport: { offsetX: 0, offsetY: 0, zoom: 1 }, warnings: [] });
    setCurrent(name);
  } catch (e) {
    notify(s, `Could not create a board: ${(e as Error).message}`);
  }
}

/** Save what is on the canvas as a new board in the folder (e.g. a board from before the folder existed). */
export async function saveCanvasToFolder(s: Store): Promise<void> {
  const dir = folder;
  if (!dir) return;
  try {
    const taken = new Set(state.boards.map((b) => b.name));
    const text = serializeScene(s.getCommitted(), s.getState().viewport, s.getState().files);
    const name = await writeNewFile(dir, 'Board', text, taken);
    await refreshBoards();
    setCurrent(name);
    notify(s, `Saved as ${name}`);
  } catch (e) {
    notify(s, `Could not save: ${(e as Error).message}`);
  }
}

/** Rename a board file. Never replaces another file. */
export async function renameBoard(s: Store, name: string, newTitle: string): Promise<boolean> {
  const dir = folder;
  if (!dir) return false;
  const ext = name.toLowerCase().endsWith(EXCALIDRAW_EXT) ? EXCALIDRAW_EXT : BOARD_EXT;
  const newName = `${cleanTitle(newTitle)}${ext}`;
  if (newName === name) return true;
  const caseOnly = newName.toLowerCase() === name.toLowerCase();
  if (
    !caseOnly &&
    (state.boards.some((b) => b.name.toLowerCase() === newName.toLowerCase()) ||
      (await fileExists(dir, newName)))
  ) {
    notify(s, `There is already a board called ${titleOf(newName)}`);
    return false;
  }
  if (state.current === name) await flushSave();
  try {
    const handle = await dir.getFileHandle(name);
    let moved = false;
    if (typeof handle.move === 'function' && !caseOnly) {
      try {
        await handle.move(newName);
        moved = true;
      } catch {
        moved = false; // not supported for this folder: copy instead
      }
    }
    if (!moved) {
      // Copy to the new name first, and only then remove the old file.
      const text = await (await handle.getFile()).text();
      if (caseOnly) {
        await dir.removeEntry(name);
        await writeFile(dir, newName, text);
      } else {
        await writeFile(dir, newName, text);
        await dir.removeEntry(name);
      }
    }
    if (state.current === name) setCurrent(newName);
    await refreshBoards();
    return true;
  } catch (e) {
    notify(s, `Could not rename: ${(e as Error).message}`);
    await refreshBoards();
    return false;
  }
}

// ---------- Importing files into the folder ----------

/**
 * Convert each file (Excalidraw or our own format) into a board file in the folder, never
 * overwriting anything ("Plan (2).json"…). Opens the board when there is exactly one.
 */
export async function importBoardFiles(s: Store, files: readonly File[]): Promise<ImportReportItem[]> {
  const dir = folder;
  if (!dir) return [];
  await flushSave();
  const taken = new Set(state.boards.map((b) => b.name));
  const report: ImportReportItem[] = [];
  for (const file of files) {
    try {
      const scene = parseScene(await file.text());
      const savedAs = await writeNewFile(
        dir,
        titleOf(file.name),
        serializeScene(scene.elements, scene.viewport, scene.files),
        taken,
      );
      report.push({ file: file.name, savedAs, elements: scene.elements.length, warnings: scene.warnings });
    } catch (e) {
      report.push({ file: file.name, warnings: [], error: (e as Error).message });
    }
  }
  await refreshBoards();
  const ok = report.filter((r) => r.savedAs);
  if (files.length === 1 && ok.length === 1) {
    await openBoardFile(s, ok[0].savedAs!);
    if (ok[0].warnings.length === 0) notify(s, `Imported ${ok[0].file} as ${ok[0].savedAs}`);
  } else {
    setState({ importReport: report });
    const failed = report.length - ok.length;
    notify(s, `Imported ${ok.length} of ${report.length} file(s)${failed ? ` (${failed} failed)` : ''}`);
  }
  return report;
}

export function dismissImportReport(): void {
  setState({ importReport: null });
}

/** Ask for files to import (several at once). */
export function pickFilesToImport(s: Store): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.excalidraw,.json,application/json';
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0) void importBoardFiles(s, files);
  });
  input.click();
}

// ---------- Connecting the folder ----------

async function connect(s: Store, dir: DirectoryHandle, startup: boolean): Promise<void> {
  folder = dir;
  setState({ status: 'ready', folderName: dir.name, current: null, save: 'saved', saveError: null });
  await refreshBoards();
  const remembered = rememberedCurrent(dir.name);
  const entry = remembered ? state.boards.find((b) => b.name === remembered) : undefined;
  if (!entry || entry.kind !== 'board') return;
  if (startup && storageSavedAt() > entry.lastModified) {
    // The browser autosave is newer than the file (e.g. the window closed before the file
    // was written): keep what is on screen and write it to the file.
    setCurrent(entry.name);
    scheduleSave();
  } else {
    await openBoardFile(s, entry.name);
  }
}

/** Connect the library to the app: file autosave and the hooks used by file commands. */
export function attachLibrary(s: Store): () => void {
  appStore = s;
  if (!state.supported) return () => {};
  const detach = attachFileAutosave(s);
  libraryHooks.saveNow = async () => {
    if (!state.current) return false;
    if (state.save !== 'saved') await flushSave();
    return state.save === 'saved';
  };
  libraryHooks.beforeExternalLoad = () => {
    // Opening a file from elsewhere replaces the canvas: stop writing it into the open board.
    clearTimeout(saveTimer);
    if (state.current) setCurrent(null);
  };
  libraryHooks.importFiles = (files) =>
    state.status === 'ready' ? importBoardFiles(s, files).then(() => true) : null;
  return () => {
    detach();
    delete libraryHooks.saveNow;
    delete libraryHooks.beforeExternalLoad;
    delete libraryHooks.importFiles;
  };
}

let started: Promise<void> | null = null;

/** Start up (once): reconnect the remembered folder, if the browser still allows it. */
export function initLibrary(s: Store): Promise<void> {
  if (!state.supported) return Promise.resolve();
  started ??= reconnectRemembered(s);
  return started;
}

async function reconnectRemembered(s: Store): Promise<void> {
  const handle = await loadFolderHandle();
  if (handle) {
    setState({ folderName: handle.name });
    folder = handle;
    try {
      if (await hasPermission(handle, false)) await connect(s, handle, true);
      else setState({ status: 'needs-permission' });
    } catch {
      setState({ status: 'needs-permission' });
    }
  }
}

/** Ask the browser again for access to the remembered folder (needs a click). */
export async function reconnectFolder(s: Store): Promise<void> {
  if (!folder) return;
  try {
    if (await hasPermission(folder, true)) await connect(s, folder, true);
    else notify(s, 'The browser did not allow access to the folder');
  } catch (e) {
    notify(s, `Could not open the folder: ${(e as Error).message}`);
  }
}

/** Let the user pick the boards folder. */
export async function chooseFolder(s: Store): Promise<void> {
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) return;
  let dir: DirectoryHandle;
  try {
    dir = await picker({ mode: 'readwrite', id: 'local-whiteboard-boards' });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return;
    notify(s, `Could not open the folder: ${(e as Error).message}`);
    return;
  }
  await flushSave();
  if (!(await hasPermission(dir, true))) {
    notify(s, 'The browser did not allow saving into that folder');
    return;
  }
  await storeFolderHandle(dir);
  await connect(s, dir, false);
  notify(s, `Boards folder: ${dir.name}`);
}
