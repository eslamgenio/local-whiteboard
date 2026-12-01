// User-level commands used by the toolbar, panels and keyboard shortcuts.

import { applyStyle, createTextElement, duplicateElements } from './elements';
import { downloadBlob, exportToPngBlob, exportToSvg } from './exporters';
import { clampZoom, getCommonBounds, translateElement, zoomAt } from './geometry';
import { forgetCurrentFile, openFromFile, saveToFile } from './persistence';
import { measureText } from './text';
import { DEFAULT_VIEWPORT, Store } from './store';
import type { Point, Style, TextEditing, WhiteboardElement } from './types';

let messageTimer: ReturnType<typeof setTimeout> | undefined;

export function notify(store: Store, message: string): void {
  store.setMessage(message);
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => store.setMessage(null), 2500);
}

function selectedElements(store: Store): WhiteboardElement[] {
  const { elements, selectedIds } = store.getState();
  return elements.filter((el) => selectedIds.includes(el.id));
}

export function deleteSelected(store: Store): void {
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  store.commit(elements.filter((el) => !selectedIds.includes(el.id)));
  store.setSelection([]);
}

export function duplicateSelected(store: Store): void {
  const copies = duplicateElements(selectedElements(store), 10);
  if (copies.length === 0) return;
  store.commit([...store.getState().elements, ...copies]);
  store.setSelection(copies.map((c) => c.id));
}

export function selectAll(store: Store): void {
  store.setTool('select');
  store.setSelection(store.getState().elements.map((el) => el.id));
}

export function nudgeSelected(store: Store, dx: number, dy: number): void {
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  store.commit(elements.map((el) => (selectedIds.includes(el.id) ? translateElement(el, dx, dy) : el)));
}

/** Change the default style and restyle the current selection. */
export function changeStyle(store: Store, patch: Partial<Style>): void {
  store.setStyle(patch);
  const { elements, selectedIds } = store.getState();
  if (selectedIds.length === 0) return;
  store.commit(elements.map((el) => (selectedIds.includes(el.id) ? applyStyle(el, patch) : el)));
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

/** Finish the text editor: create, update or delete the text element. */
export function commitTextEditing(store: Store, text: string): void {
  const { editingText: ed, elements } = store.getState();
  if (!ed) return;
  store.setEditingText(null);
  const trimmed = text.replace(/\s+$/, '');
  const exists = elements.some((el) => el.id === ed.id);

  if (trimmed === '') {
    if (exists) store.commit(elements.filter((el) => el.id !== ed.id));
  } else if (exists) {
    store.commit(
      elements.map((el) =>
        el.id === ed.id && el.type === 'text'
          ? { ...el, text: trimmed, ...measureText(trimmed, el.fontSize, el.sketchy) }
          : el,
      ),
    );
  } else {
    store.commit([
      ...elements,
      createTextElement(ed.id, trimmed, [ed.x, ed.y], ed.fontSize, ed.color, ed.sketchy),
    ]);
  }
  store.setTool('select');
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

// ---------- Files & export ----------

export async function saveBoard(store: Store, saveAs = false): Promise<void> {
  try {
    const result = await saveToFile(store.getCommitted(), store.getState().viewport, saveAs);
    if (result === 'saved') notify(store, 'Saved');
    if (result === 'downloaded') notify(store, 'Downloaded board.whiteboard.json');
  } catch (e) {
    notify(store, `Could not save: ${(e as Error).message}`);
  }
}

export async function openBoard(store: Store): Promise<void> {
  try {
    const scene = await openFromFile();
    if (!scene) return;
    store.commit(scene.elements);
    store.setSelection([]);
    if (scene.viewport) store.setViewport(scene.viewport);
    else zoomToFit(store);
    notify(store, `Opened board (${scene.elements.length} elements)`);
  } catch (e) {
    notify(store, `Could not open: ${(e as Error).message}`);
  }
}

/** Export the selection if there is one, otherwise the whole board. */
function elementsToExport(store: Store): readonly WhiteboardElement[] {
  const selected = selectedElements(store);
  return selected.length > 0 ? selected : store.getState().elements;
}

export async function exportPng(store: Store): Promise<void> {
  const els = elementsToExport(store);
  if (els.length === 0) return notify(store, 'Nothing to export');
  try {
    downloadBlob(await exportToPngBlob(els), 'board.png');
  } catch (e) {
    notify(store, `Could not export: ${(e as Error).message}`);
  }
}

export function exportSvg(store: Store): void {
  const els = elementsToExport(store);
  if (els.length === 0) return notify(store, 'Nothing to export');
  downloadBlob(new Blob([exportToSvg(els)], { type: 'image/svg+xml' }), 'board.svg');
}

/** Clear the board (undoable with Ctrl+Z). */
export function clearBoard(store: Store): void {
  if (store.getState().elements.length === 0) return;
  store.commit([]);
  store.setSelection([]);
  forgetCurrentFile();
  notify(store, 'Board cleared (Ctrl+Z to undo)');
}
