// Autosave (browser localStorage) and .json file save/open.

import { downloadBlob } from './exporters';
import type { Point, Viewport, WhiteboardElement } from './types';

export const FILE_TYPE = 'local-whiteboard';
export const FILE_VERSION = 1;
export const STORAGE_KEY = 'local-whiteboard:scene';

export interface LoadedScene {
  elements: WhiteboardElement[];
  viewport?: Viewport;
}

export function serializeScene(elements: readonly WhiteboardElement[], viewport?: Viewport): string {
  return JSON.stringify({ type: FILE_TYPE, version: FILE_VERSION, elements, viewport }, null, 2);
}

// ---------- Validation (files can come from anywhere, so trust nothing) ----------

type Raw = Record<string, unknown>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);

function sanitizeElement(raw: unknown): WhiteboardElement | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Raw;
  if (!isStr(r.id) || !isNum(r.x) || !isNum(r.y)) return null;
  const base = {
    id: r.id,
    x: r.x,
    y: r.y,
    strokeColor: isStr(r.strokeColor) ? r.strokeColor : '#1e1e1e',
    fillColor: isStr(r.fillColor) ? r.fillColor : 'transparent',
    strokeWidth: isNum(r.strokeWidth) && r.strokeWidth > 0 ? r.strokeWidth : 2,
    sketchy: r.sketchy !== false,
    seed: isNum(r.seed) && r.seed > 0 ? Math.floor(r.seed) : 1,
  };
  switch (r.type) {
    case 'rectangle':
    case 'ellipse':
      if (!isNum(r.width) || !isNum(r.height)) return null;
      return { ...base, type: r.type, width: Math.abs(r.width), height: Math.abs(r.height) };
    case 'line':
    case 'arrow':
    case 'freedraw':
      if (!Array.isArray(r.points) || r.points.length === 0 || !r.points.every(isPoint)) return null;
      return { ...base, type: r.type, points: r.points.map((p: Point): Point => [p[0], p[1]]) };
    case 'text':
      if (!isStr(r.text) || !isNum(r.fontSize) || !isNum(r.width) || !isNum(r.height)) return null;
      return { ...base, type: 'text', text: r.text, fontSize: r.fontSize, width: r.width, height: r.height };
    default:
      return null;
  }
}

function sanitizeViewport(raw: unknown): Viewport | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Raw;
  if (!isNum(r.offsetX) || !isNum(r.offsetY) || !isNum(r.zoom) || r.zoom <= 0) return undefined;
  return { offsetX: r.offsetX, offsetY: r.offsetY, zoom: r.zoom };
}

/** Parse file/storage text. Throws a readable Error if it isn't a board. */
export function parseScene(text: string): LoadedScene {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (typeof data !== 'object' || data === null || (data as Raw).type !== FILE_TYPE) {
    throw new Error('This is not a Local Whiteboard file.');
  }
  const d = data as Raw;
  if (!Array.isArray(d.elements)) throw new Error('The file has no elements list.');
  const elements = d.elements.map(sanitizeElement).filter((e): e is WhiteboardElement => e !== null);
  return { elements, viewport: sanitizeViewport(d.viewport) };
}

// ---------- Autosave ----------

export function loadFromStorage(): LoadedScene | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text ? parseScene(text) : null;
  } catch {
    return null; // storage unavailable or corrupted: start with an empty board
  }
}

export function saveToStorage(elements: readonly WhiteboardElement[], viewport: Viewport): void {
  try {
    localStorage.setItem(STORAGE_KEY, serializeScene(elements, viewport));
  } catch {
    // Storage full or blocked. Nothing else we can do here; files still work.
  }
}

// ---------- Files ----------
// Uses the File System Access API (Chrome/Edge) so Ctrl+S can overwrite the
// same file. Falls back to a normal download / file input elsewhere.

interface WritableFile {
  write(data: string | Blob): Promise<void>;
  close(): Promise<void>;
}
interface PickedFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<WritableFile>;
}
interface FilePickerWindow {
  showSaveFilePicker?: (opts: unknown) => Promise<PickedFileHandle>;
  showOpenFilePicker?: (opts: unknown) => Promise<PickedFileHandle[]>;
}

const PICKER_TYPES = [{ description: 'Local Whiteboard board', accept: { 'application/json': ['.json'] } }];

let currentHandle: PickedFileHandle | null = null;

function pickerWindow(): FilePickerWindow {
  return window as unknown as FilePickerWindow;
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

export type SaveResult = 'saved' | 'downloaded' | 'cancelled';

export async function saveToFile(
  elements: readonly WhiteboardElement[],
  viewport: Viewport,
  saveAs: boolean,
): Promise<SaveResult> {
  const text = serializeScene(elements, viewport);
  const w = pickerWindow();
  if (typeof w.showSaveFilePicker === 'function') {
    try {
      if (!currentHandle || saveAs) {
        currentHandle = await w.showSaveFilePicker({
          suggestedName: 'board.whiteboard.json',
          types: PICKER_TYPES,
        });
      }
      const writable = await currentHandle.createWritable();
      await writable.write(text);
      await writable.close();
      return 'saved';
    } catch (e) {
      if (isAbort(e)) return 'cancelled';
      throw e;
    }
  }
  downloadBlob(new Blob([text], { type: 'application/json' }), 'board.whiteboard.json');
  return 'downloaded';
}

/** Ask the user for a board file. Resolves null if they cancel. */
export async function openFromFile(): Promise<LoadedScene | null> {
  const w = pickerWindow();
  if (typeof w.showOpenFilePicker === 'function') {
    try {
      const [handle] = await w.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
      const scene = parseScene(await (await handle.getFile()).text());
      currentHandle = handle;
      return scene;
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const file = await pickFileWithInput();
  if (!file) return null;
  currentHandle = null;
  return parseScene(await file.text());
}

function pickFileWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Forget the current file so the next save asks for a location (used by "Clear"). */
export function forgetCurrentFile(): void {
  currentHandle = null;
}
