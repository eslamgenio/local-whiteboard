// Autosave (browser localStorage) and file save/open (.json boards and .excalidraw imports).

import { FILL_STYLES, STROKE_STYLES, TEXT_ALIGNS, toArrowhead } from './elements';
import { convertExcalidraw, isExcalidrawData } from './excalidraw';
import { downloadBlob } from './exporters';
import { bakeRotation, normalizeAngle } from './geometry';
import type {
  Arrowhead,
  Binding,
  FillStyle,
  LinearElement,
  Point,
  StrokeStyle,
  TextAlign,
  Viewport,
  WhiteboardElement,
} from './types';

export const FILE_TYPE = 'local-whiteboard';
/**
 * Version 3 added optional style fields (stroke/fill style, opacity, rotation, rounded corners,
 * curves, arrowheads, text alignment) and images. Older versions load unchanged.
 */
export const FILE_VERSION = 3;
export const STORAGE_KEY = 'local-whiteboard:scene';

export interface LoadedScene {
  elements: WhiteboardElement[];
  viewport?: Viewport;
  /** Things that could not be imported exactly (e.g. from Excalidraw files). */
  warnings: string[];
}

export function serializeScene(elements: readonly WhiteboardElement[], viewport?: Viewport): string {
  return JSON.stringify({ type: FILE_TYPE, version: FILE_VERSION, elements, viewport }, null, 2);
}

// ---------- Validation (files can come from anywhere, so trust nothing) ----------

type Raw = Record<string, unknown>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]);
const binding = (v: unknown): Binding | undefined =>
  typeof v === 'object' && v !== null && isStr((v as Raw).elementId)
    ? { elementId: (v as Raw).elementId as string }
    : undefined;

/** `{ groupIds }` if the value is a non-empty list of strings, otherwise `{}`. */
export function groupIdsOf(v: unknown): { groupIds?: string[] } {
  return Array.isArray(v) && v.length > 0 && v.every(isStr) ? { groupIds: [...v] } : {};
}

/**
 * The optional style fields every element may have (file version 3), validated.
 * Defaults are left out so files stay small and older boards look the same.
 */
export function optionalStyleFields(r: Raw): {
  strokeStyle?: StrokeStyle;
  fillStyle?: FillStyle;
  opacity?: number;
  angle?: number;
} {
  const out: { strokeStyle?: StrokeStyle; fillStyle?: FillStyle; opacity?: number; angle?: number } = {};
  if (STROKE_STYLES.includes(r.strokeStyle as StrokeStyle) && r.strokeStyle !== 'solid') {
    out.strokeStyle = r.strokeStyle as StrokeStyle;
  }
  if (FILL_STYLES.includes(r.fillStyle as FillStyle) && r.fillStyle !== 'hachure') {
    out.fillStyle = r.fillStyle as FillStyle;
  }
  if (isNum(r.opacity) && r.opacity < 100) out.opacity = Math.max(0, r.opacity);
  if (isNum(r.angle)) {
    const angle = normalizeAngle(r.angle);
    if (angle) out.angle = angle;
  }
  return out;
}

/** Arrowhead field: a known name, explicit null, or undefined (missing or unknown = default). */
function arrowheadField(v: unknown): Arrowhead | null | undefined {
  if (v === null) return null;
  return toArrowhead(v) ?? undefined;
}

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
    ...groupIdsOf(r.groupIds),
    ...optionalStyleFields(r),
  };
  switch (r.type) {
    case 'rectangle':
    case 'ellipse':
    case 'diamond':
      if (!isNum(r.width) || !isNum(r.height)) return null;
      return {
        ...base,
        type: r.type,
        width: Math.abs(r.width),
        height: Math.abs(r.height),
        ...(isStr(r.boundTextId) ? { boundTextId: r.boundTextId } : {}),
        ...(r.rounded === true && r.type !== 'ellipse' ? { rounded: true } : {}),
      };
    case 'line':
    case 'arrow':
    case 'freedraw': {
      if (!Array.isArray(r.points) || r.points.length === 0 || !r.points.every(isPoint)) return null;
      const start = binding(r.startBinding);
      const end = binding(r.endBinding);
      const startArrowhead = arrowheadField(r.startArrowhead);
      const endArrowhead = arrowheadField(r.endArrowhead);
      const { angle, ...rest } = base;
      const el: LinearElement = {
        ...rest,
        type: r.type,
        points: r.points.map((p: Point): Point => [p[0], p[1]]),
        ...(start && r.type !== 'freedraw' ? { startBinding: start } : {}),
        ...(end && r.type !== 'freedraw' ? { endBinding: end } : {}),
      };
      if (r.type !== 'freedraw') {
        if (r.curved === true) el.curved = true;
        if (startArrowhead !== undefined) el.startArrowhead = startArrowhead;
        if (endArrowhead !== undefined) el.endArrowhead = endArrowhead;
      }
      // Lines keep no angle: a rotation (from hand-edited files) is applied to the points.
      return bakeRotation(el, angle ?? 0);
    }
    case 'text':
      if (!isStr(r.text) || !isNum(r.fontSize) || !isNum(r.width) || !isNum(r.height)) return null;
      return {
        ...base,
        type: 'text',
        text: r.text,
        fontSize: r.fontSize,
        width: r.width,
        height: r.height,
        textAlign: TEXT_ALIGNS.includes(r.textAlign as TextAlign) ? (r.textAlign as TextAlign) : 'left',
        ...(isStr(r.containerId) ? { containerId: r.containerId } : {}),
        ...(isStr(r.originalText) ? { originalText: r.originalText } : {}),
      };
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

/** Parse our board format from already-decoded JSON. Returns null if it isn't one. */
export function sceneFromData(data: unknown): LoadedScene | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Raw;
  if (isExcalidrawData(d)) return { ...convertExcalidraw(d), viewport: undefined };
  if (d.type !== FILE_TYPE && d.type !== `${FILE_TYPE}/clipboard`) return null;
  if (!Array.isArray(d.elements)) return null;
  const elements = d.elements.map(sanitizeElement).filter((e): e is WhiteboardElement => e !== null);
  return { elements, viewport: sanitizeViewport(d.viewport), warnings: [] };
}

/** Parse file/storage text. Throws a readable Error if it isn't a board. */
export function parseScene(text: string): LoadedScene {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  const scene = sceneFromData(data);
  if (!scene) throw new Error('This is not a Local Whiteboard or Excalidraw file.');
  return scene;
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

const SAVE_TYPES = [{ description: 'Local Whiteboard board', accept: { 'application/json': ['.json'] } }];
const OPEN_TYPES = [
  {
    description: 'Boards (Local Whiteboard, Excalidraw)',
    accept: { 'application/json': ['.json', '.excalidraw'] },
  },
];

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
          types: SAVE_TYPES,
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
      const [handle] = await w.showOpenFilePicker({ types: OPEN_TYPES, multiple: false });
      const file = await handle.getFile();
      const scene = parseScene(await file.text());
      // Only our own format can be saved back in place; imports get "Save as" on first save.
      currentHandle = file.name.endsWith('.excalidraw') ? null : handle;
      return scene;
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  }
  const file = await pickFileWithInput();
  if (!file) return null;
  return openFile(file);
}

/** Load a dropped or picked File. */
export async function openFile(file: File): Promise<LoadedScene> {
  currentHandle = null;
  return parseScene(await file.text());
}

function pickFileWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.excalidraw,application/json';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Save back into this file on the next Ctrl+S (used when Windows opens a .json with the app). */
export function rememberFileHandle(handle: unknown): void {
  const h = handle as Partial<PickedFileHandle> | null;
  currentHandle = h && typeof h.createWritable === 'function' ? (h as PickedFileHandle) : null;
}

/** Forget the current file so the next save asks for a location (used by "Clear"). */
export function forgetCurrentFile(): void {
  currentHandle = null;
}
