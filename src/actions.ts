// User-level commands used by the toolbar, panels, keyboard shortcuts and clipboard.

import { applyStyle, createImageElement, createTextElement, newId, remeasureText } from './elements';
import { isImageFile, prepareImage, usedFiles } from './images';
import { downloadBlob, exportToPngBlob, exportToSvg } from './exporters';
import { clampZoom, getCommonBounds, isShape, screenToWorld, translateElement, zoomAt } from './geometry';
import {
  forgetCurrentFile,
  openFile,
  openFromFile,
  saveToFile,
  sceneFromData,
  type LoadedScene,
} from './persistence';
import { cloneElements, reorder, withLabels, type LayerMove } from './scene';
import { alignElements, distributeElements, groupElements, ungroupElements } from './arrange';
import { DEFAULT_VIEWPORT, Store } from './store';
import type { AlignMode, Point, ShapeElement, Style, TextEditing, WhiteboardElement } from './types';

let messageTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Set by the boards library (library.ts) when a boards folder is in use, so file commands
 * here can work with it without importing it.
 */
export const libraryHooks: {
  /** Save the open folder board now. Resolves false when no folder board is open. */
  saveNow?: () => Promise<boolean>;
  /** Called before a file from outside the folder replaces the canvas. */
  beforeExternalLoad?: () => void;
  /** Import board files into the folder. Returns null when no folder is connected. */
  importFiles?: (files: File[]) => Promise<boolean> | null;
} = {};

export function notify(store: Store, message: string, durationMs = 3500): void {
  store.setMessage(message);
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => store.setMessage(null), durationMs);
}

/** Selected elements plus the labels inside selected shapes. */
function selectedWithLabels(store: Store): WhiteboardElement[] {
  const { elements, selectedIds } = store.getState();
  const ids = withLabels(elements, selectedIds);
  return elements.filter((el) => ids.has(el.id));
}

/** Ids worth selecting (labels are never selected on their own). */
const selectableIds = (els: readonly WhiteboardElement[]) =>
  els.filter((el) => !(el.type === 'text' && el.containerId)).map((el) => el.id);

export function deleteSelected(store: Store): void {
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  // Labels of deleted shapes are removed automatically (see normalizeScene).
  store.commit(elements.filter((el) => !selectedIds.includes(el.id)));
  store.setSelection([]);
}

export function duplicateSelected(store: Store): void {
  const copies = cloneElements(selectedWithLabels(store), [10, 10]);
  if (copies.length === 0) return;
  store.commit([...store.getState().elements, ...copies]);
  store.setSelection(selectableIds(copies));
}

export function selectAll(store: Store): void {
  store.setTool('select');
  store.setSelection(selectableIds(store.getState().elements));
}

export function nudgeSelected(store: Store, dx: number, dy: number): void {
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  store.commit(elements.map((el) => (selectedIds.includes(el.id) ? translateElement(el, dx, dy) : el)));
}

/** Change the default style and restyle the current selection (including labels). */
export function changeStyle(store: Store, patch: Partial<Style>): void {
  store.setStyle(patch);
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  const ids = withLabels(elements, selectedIds);
  store.commit(elements.map((el) => (ids.has(el.id) ? applyStyle(el, patch) : el)));
}

/** Like changeStyle, but without an undo step (e.g. while dragging the opacity slider). */
export function previewStyle(store: Store, patch: Partial<Style>): void {
  store.setStyle(patch);
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  const ids = withLabels(elements, selectedIds);
  store.setElements(elements.map((el) => (ids.has(el.id) ? applyStyle(el, patch) : el)));
}

export function changeLayer(store: Store, move: LayerMove): void {
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  store.commit(reorder(elements, selectedIds, move));
}

export function toggleToolLock(store: Store): void {
  const locked = !store.getState().toolLocked;
  store.setToolLocked(locked);
  notify(store, locked ? 'Tool lock on: tools stay active after drawing' : 'Tool lock off');
}

/** After drawing something: go back to Select unless the tool is locked. */
export function finishDrawing(store: Store, createdId: string | null): void {
  if (store.getState().toolLocked) return;
  store.setTool('select');
  if (createdId) store.setSelection([createdId]);
}

// ---------- Zoom ----------

function screenCenter(): Point {
  return [window.innerWidth / 2, window.innerHeight / 2];
}

export function zoomBy(store: Store, factor: number): void {
  const v = store.getState().viewport;
  store.setViewport(zoomAt(v, clampZoom(v.zoom * factor), screenCenter()));
}

export function resetZoom(store: Store): void {
  store.setViewport(zoomAt(store.getState().viewport, 1, screenCenter()));
}

/** Zoom and pan so every element is visible. */
export function zoomToFit(store: Store): void {
  const b = getCommonBounds(store.getState().elements);
  if (!b) {
    store.setViewport(DEFAULT_VIEWPORT);
    return;
  }
  const margin = 80;
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const zoom = clampZoom(
    Math.min((window.innerWidth - margin * 2) / w, (window.innerHeight - margin * 2) / h, 1),
  );
  store.setViewport({
    zoom,
    offsetX: window.innerWidth / 2 - ((b.minX + b.maxX) / 2) * zoom,
    offsetY: window.innerHeight / 2 - ((b.minY + b.maxY) / 2) * zoom,
  });
}

// ---------- Text editing ----------

export function startTextEditing(store: Store, editing: TextEditing): void {
  store.setSelection([]);
  store.setEditingText(editing);
}

/** Open the editor for the label inside a shape (creating the label if needed). */
export function editShapeLabel(store: Store, shape: ShapeElement): void {
  const { elements, style } = store.getState();
  const found = shape.boundTextId ? elements.find((el) => el.id === shape.boundTextId) : undefined;
  const label = found?.type === 'text' ? found : undefined;
  startTextEditing(store, {
    id: label?.id ?? newId(),
    isNew: !label,
    x: shape.x,
    y: shape.y,
    text: label ? (label.originalText ?? label.text) : '',
    fontSize: label?.fontSize ?? style.fontSize,
    color: label?.strokeColor ?? shape.strokeColor,
    sketchy: label?.sketchy ?? shape.sketchy,
    containerId: shape.id,
  });
}

/** Finish the text editor: create, update or delete the text element. */
export function commitTextEditing(store: Store, text: string): void {
  const { editingText: ed, elements } = store.getState();
  if (!ed) return;
  store.setEditingText(null);
  const trimmed = text.replace(/\s+$/, '');
  const exists = elements.some((el) => el.id === ed.id);

  if (ed.containerId) {
    const container = elements.find((el) => el.id === ed.containerId);
    if (container && isShape(container)) {
      if (trimmed === '') {
        // Removing the label also clears the shape's link (normalizeScene does that).
        if (exists) store.commit(elements.filter((el) => el.id !== ed.id));
      } else if (exists) {
        store.commit(
          elements.map((el) =>
            el.id === ed.id && el.type === 'text' ? { ...el, originalText: trimmed, text: trimmed } : el,
          ),
        );
      } else {
        const label = createTextElement(
          ed.id,
          trimmed,
          [container.x, container.y],
          ed.fontSize,
          ed.color,
          ed.sketchy,
          container.id,
        );
        store.commit([
          ...elements.map((el) => (el.id === container.id ? { ...el, boundTextId: ed.id } : el)),
          label,
        ]);
      }
      if (!store.getState().toolLocked) store.setTool('select');
      store.setSelection([container.id]);
      return;
    }
  }

  if (trimmed === '') {
    if (exists) store.commit(elements.filter((el) => el.id !== ed.id));
  } else if (exists) {
    // Keep everything else (groups, rotation, opacity…); the alignment decides which edge stays put.
    store.commit(
      elements.map((el) =>
        el.id === ed.id && el.type === 'text' ? remeasureText({ ...el, text: trimmed }) : el,
      ),
    );
  } else {
    const el = createTextElement(ed.id, trimmed, [ed.x, ed.y], ed.fontSize, ed.color, ed.sketchy);
    if (ed.textAlign && ed.textAlign !== 'left') el.textAlign = ed.textAlign;
    const { opacity } = store.getState().style;
    if (opacity < 100) el.opacity = opacity;
    store.commit([...elements, el]);
  }
  finishDrawing(store, null);
}

// ---------- History ----------

export function undo(store: Store): void {
  if (store.getState().editingText) return;
  store.undo();
}

export function redo(store: Store): void {
  if (store.getState().editingText) return;
  store.redo();
}

// ---------- Clipboard ----------

export const CLIPBOARD_TYPE = 'local-whiteboard/clipboard';

/** Text to put on the clipboard for the selection, or null if nothing is selected. */
export function selectionAsClipboardText(store: Store): string | null {
  const els = selectedWithLabels(store);
  if (els.length === 0) return null;
  const files = usedFiles(els, store.getState().files);
  return JSON.stringify({
    type: CLIPBOARD_TYPE,
    elements: els,
    ...(Object.keys(files).length ? { files } : {}),
  });
}

/** Does this clipboard text hold board elements (ours or Excalidraw's)? */
export function isSceneText(text: string): boolean {
  try {
    return sceneFromData(JSON.parse(text)) !== null;
  } catch {
    return false;
  }
}

/** World point where pasted things should go: under the mouse, else the screen center. */
function pasteTarget(store: Store): Point {
  return screenToWorld(store.pointerScreen ?? screenCenter(), store.getState().viewport);
}

/** Paste clipboard text: board elements (ours or Excalidraw's) or plain text. */
export function pasteText(store: Store, text: string): void {
  let scene: LoadedScene | null = null;
  try {
    scene = sceneFromData(JSON.parse(text));
  } catch {
    scene = null; // not JSON: plain text
  }

  if (scene && scene.elements.length > 0) {
    store.addFiles(scene.files);
    const b = getCommonBounds(scene.elements)!;
    const [tx, ty] = pasteTarget(store);
    const offset: Point = [tx - (b.minX + b.maxX) / 2, ty - (b.minY + b.maxY) / 2];
    const copies = cloneElements(scene.elements, offset);
    store.setTool('select');
    store.commit([...store.getState().elements, ...copies]);
    store.setSelection(selectableIds(copies));
    if (scene.warnings.length > 0) notify(store, scene.warnings.join('. '));
    return;
  }

  const plain = text.replace(/\s+$/, '');
  if (plain === '' || scene) return;
  const { style } = store.getState();
  const el = createTextElement(
    newId(),
    plain,
    pasteTarget(store),
    style.fontSize,
    style.strokeColor,
    style.sketchy,
  );
  store.setTool('select');
  store.commit([...store.getState().elements, el]);
  store.setSelection([el.id]);
}

// ---------- Files & export ----------

export async function saveBoard(store: Store, saveAs = false): Promise<void> {
  try {
    // A board from the boards folder is saved into its own file (Shift = save a copy elsewhere).
    if (!saveAs && libraryHooks.saveNow && (await libraryHooks.saveNow())) {
      notify(store, 'Saved');
      return;
    }
    const result = await saveToFile(
      store.getCommitted(),
      store.getState().viewport,
      store.getState().files,
      saveAs,
    );
    if (result === 'saved') notify(store, 'Saved');
    if (result === 'downloaded') notify(store, 'Downloaded board.whiteboard.json');
  } catch (e) {
    notify(store, `Could not save: ${(e as Error).message}`);
  }
}

/** Replace the board with a loaded scene (undoable). */
function loadScene(store: Store, scene: LoadedScene): void {
  libraryHooks.beforeExternalLoad?.();
  store.addFiles(scene.files);
  store.setEditingText(null);
  store.setTool('select');
  store.commit(scene.elements);
  store.setSelection([]);
  if (scene.viewport) store.setViewport(scene.viewport);
  else zoomToFit(store);
  const summary = `Opened board (${scene.elements.length} elements)`;
  notify(store, [summary, ...scene.warnings].join('. '));
}

export async function openBoard(store: Store): Promise<void> {
  try {
    const scene = await openFromFile();
    if (scene) loadScene(store, scene);
  } catch (e) {
    notify(store, `Could not open: ${(e as Error).message}`);
  }
}

export async function openDroppedFile(store: Store, file: File): Promise<void> {
  try {
    loadScene(store, await openFile(file));
  } catch (e) {
    notify(store, `Could not open ${file.name}: ${(e as Error).message}`);
  }
}

// ---------- Images ----------

/**
 * Add pictures to the board: the first centered on `at` (default: under the mouse or the
 * screen center), the others to its right. Big pictures are scaled down before storing.
 */
export async function insertImageFiles(store: Store, files: readonly File[], at?: Point): Promise<void> {
  const images = files.filter(isImageFile);
  if (images.length === 0) return;
  const created: WhiteboardElement[] = [];
  const failed: string[] = [];
  let [x, y] = at ?? pasteTarget(store);
  for (const file of images) {
    try {
      const prepared = await prepareImage(file);
      store.addFiles({ [prepared.fileId]: prepared.file });
      // Show it at its natural size, but no bigger than about 60% of the screen.
      const { zoom } = store.getState().viewport;
      const limit = (Math.min(window.innerWidth, window.innerHeight) * 0.6) / zoom;
      const scale = Math.min(1, limit / Math.max(prepared.width, prepared.height));
      const w = prepared.width * scale;
      const h = prepared.height * scale;
      const el = createImageElement(
        prepared.fileId,
        [x - (created.length === 0 ? w / 2 : 0), y - h / 2],
        w,
        h,
      );
      if (store.getState().style.opacity < 100) el.opacity = store.getState().style.opacity;
      created.push(el);
      x = el.x + w + 20;
    } catch (e) {
      failed.push(`${file.name}: ${(e as Error).message}`);
    }
  }
  if (created.length > 0) {
    store.setTool('select');
    store.commit([...store.getState().elements, ...created]);
    store.setSelection(created.map((el) => el.id));
  }
  if (failed.length > 0) notify(store, `Could not add ${failed.join('; ')}`);
}

/** Ask for picture files and add them to the board. */
export function pickImages(store: Store): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0)
      void insertImageFiles(store, files, screenToWorld(screenCenter(), store.getState().viewport));
  });
  input.click();
}

/** Export the selection if there is one, otherwise the whole board. */
function elementsToExport(store: Store): readonly WhiteboardElement[] {
  const selected = selectedWithLabels(store);
  return selected.length > 0 ? selected : store.getState().elements;
}

export async function exportPng(store: Store): Promise<void> {
  const els = elementsToExport(store);
  if (els.length === 0) return notify(store, 'Nothing to export');
  try {
    downloadBlob(await exportToPngBlob(els, store.getState().files), 'board.png');
  } catch (e) {
    notify(store, `Could not export: ${(e as Error).message}`);
  }
}

export function exportSvg(store: Store): void {
  const els = elementsToExport(store);
  if (els.length === 0) return notify(store, 'Nothing to export');
  downloadBlob(new Blob([exportToSvg(els, store.getState().files)], { type: 'image/svg+xml' }), 'board.svg');
}

/** Clear the board (undoable with Ctrl+Z). */
export function clearBoard(store: Store): void {
  if (store.getState().elements.length === 0) return;
  store.commit([]);
  store.setSelection([]);
  forgetCurrentFile();
  notify(store, 'Board cleared (Ctrl+Z to undo)');
}

// ---------- Groups, align, grid, theme ----------

export function groupSelected(store: Store): void {
  const { elements, selectedIds } = store.getState();
  const grouped = groupElements(elements, selectedIds);
  if (!grouped) return notify(store, 'Select at least two things to group');
  store.commit(grouped);
}

export function ungroupSelected(store: Store): void {
  const { elements, selectedIds } = store.getState();
  const ungrouped = ungroupElements(elements, selectedIds);
  if (ungrouped) store.commit(ungrouped);
}

export function alignSelected(store: Store, mode: AlignMode): void {
  const { elements, selectedIds } = store.getState();
  store.commit(alignElements(elements, selectedIds, mode));
}

export function distributeSelected(store: Store, axis: 'x' | 'y'): void {
  const { elements, selectedIds } = store.getState();
  store.commit(distributeElements(elements, selectedIds, axis));
}

export function toggleGrid(store: Store): void {
  const on = !store.getState().gridOn;
  store.setGridOn(on);
  notify(store, on ? 'Grid on: drawing snaps to the grid' : 'Grid off');
}

export function toggleTheme(store: Store): void {
  store.setTheme(store.getState().theme === 'dark' ? 'light' : 'dark');
}
