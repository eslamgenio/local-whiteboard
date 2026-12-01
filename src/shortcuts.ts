// Global keyboard shortcuts, clipboard events and file drag-and-drop.

import {
  alignSelected,
  changeLayer,
  clearBoard,
  deleteSelected,
  duplicateSelected,
  editShapeLabel,
  exportPng,
  groupSelected,
  insertImageFiles,
  isSceneText,
  libraryHooks,
  nudgeSelected,
  openBoard,
  openDroppedFile,
  pasteText,
  pickImages,
  redo,
  resetZoom,
  saveBoard,
  selectAll,
  selectionAsClipboardText,
  toggleGrid,
  toggleTheme,
  toggleToolLock,
  undo,
  ungroupSelected,
  zoomBy,
  zoomToFit,
} from './actions';
import { isShape, screenToWorld } from './geometry';
import { isImageFile } from './images';
import type { Store } from './store';
import type { Tool } from './types';

/** Tool shortcuts (same keys as Excalidraw). */
export const TOOL_KEYS: Record<Tool, { letter: string; number?: string }> = {
  select: { letter: 'v', number: '1' },
  hand: { letter: 'h' },
  rectangle: { letter: 'r', number: '2' },
  diamond: { letter: 'd', number: '3' },
  ellipse: { letter: 'o', number: '4' },
  arrow: { letter: 'a', number: '5' },
  line: { letter: 'l', number: '6' },
  freedraw: { letter: 'p', number: '7' },
  text: { letter: 't', number: '8' },
  eraser: { letter: 'e', number: '0' },
};

export const SHORTCUT_HELP: [string, string][] = [
  ['V / 1', 'Select'],
  ['H  or hold Space', 'Pan (hand)'],
  ['R / 2', 'Rectangle'],
  ['D / 3', 'Diamond'],
  ['O / 4', 'Ellipse'],
  ['A / 5', 'Arrow'],
  ['L / 6', 'Line'],
  ['P / 7', 'Pen (freehand)'],
  ['T / 8  or double-click', 'Text'],
  ['E / 0', 'Eraser'],
  ['9', 'Insert image (or paste / drop one)'],
  ['Q', 'Lock tool (keep drawing)'],
  ['Double-click shape / Enter', 'Type text inside a shape'],
  ['Shift while drawing', 'Square / circle / 45° lines'],
  ['Shift + click', 'Add to / remove from selection'],
  ['Ctrl + C / X / V', 'Copy / cut / paste (also from Excalidraw)'],
  ['Ctrl + A', 'Select all'],
  ['Ctrl + D', 'Duplicate'],
  ['Delete / Backspace', 'Delete selection'],
  ['Arrow keys (+ Shift)', 'Nudge 1px (10px)'],
  ['Ctrl + ] / [', 'Bring forward / send backward'],
  ['Ctrl + Shift + ] / [', 'Bring to front / send to back'],
  ['Ctrl + G / Ctrl + Shift + G', 'Group / ungroup'],
  ['Ctrl + Shift + arrow keys', 'Align left / right / top / bottom'],
  ["Ctrl + '", 'Show grid and snap to it'],
  ['Alt + Shift + D', 'Dark / light mode'],
  ['Ctrl + Z', 'Undo'],
  ['Ctrl + Y / Ctrl + Shift + Z', 'Redo'],
  ['Ctrl + wheel, Ctrl + = / -', 'Zoom'],
  ['Ctrl + 0', 'Reset zoom to 100%'],
  ['Shift + 1', 'Zoom to fit'],
  ['Ctrl + S / Ctrl + Shift + S', 'Save / Save as'],
  ['Ctrl + O  or drop a file', 'Open (.json or .excalidraw)'],
  ['Drop several files', 'Import them into the boards folder'],
  ['Ctrl + Shift + E', 'Export PNG'],
  ['Ctrl + Delete', 'Clear board'],
  ['Escape', 'Deselect / cancel'],
];

function isTyping(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  return (
    !!t &&
    (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
  );
}

/** A slider or dropdown of the style panel has focus: it keeps plain keys, but Ctrl shortcuts still work. */
function isPanelControl(target: EventTarget | null): boolean {
  const t = target as HTMLElement | null;
  return (
    !!t && (t.tagName === 'SELECT' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range'))
  );
}

export function attachShortcuts(store: Store): () => void {
  function onKeyDown(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey || e.metaKey;
    if (store.getState().editingText) return;
    if (isTyping(e.target) && !(ctrl && isPanelControl(e.target))) return;
    const key = e.key.toLowerCase();

    const run = (fn: () => void) => {
      e.preventDefault();
      fn();
    };

    if (ctrl) {
      if (key === 'z' && !e.shiftKey) return run(() => undo(store));
      if (key === 'y' || (key === 'z' && e.shiftKey)) return run(() => redo(store));
      if (key === 'a') return run(() => selectAll(store));
      if (key === 'd') return run(() => duplicateSelected(store));
      if (key === 's') return run(() => void saveBoard(store, e.shiftKey));
      if (key === 'o') return run(() => void openBoard(store));
      if (key === 'e' && e.shiftKey) return run(() => void exportPng(store));
      if (key === '0') return run(() => resetZoom(store));
      if (key === '=' || key === '+') return run(() => zoomBy(store, 1.2));
      if (key === '-') return run(() => zoomBy(store, 1 / 1.2));
      if (key === 'delete') return run(() => clearBoard(store));
      if (key === 'g') return run(() => (e.shiftKey ? ungroupSelected(store) : groupSelected(store)));
      if (e.code === 'Quote') return run(() => toggleGrid(store));
      if (e.shiftKey && key === 'arrowleft') return run(() => alignSelected(store, 'left'));
      if (e.shiftKey && key === 'arrowright') return run(() => alignSelected(store, 'right'));
      if (e.shiftKey && key === 'arrowup') return run(() => alignSelected(store, 'top'));
      if (e.shiftKey && key === 'arrowdown') return run(() => alignSelected(store, 'bottom'));
      // e.code is layout-independent; with Shift, "]" may arrive as "}".
      if (e.code === 'BracketRight') return run(() => changeLayer(store, e.shiftKey ? 'front' : 'forward'));
      if (e.code === 'BracketLeft') return run(() => changeLayer(store, e.shiftKey ? 'back' : 'backward'));
      return; // let Ctrl+C / X / V reach the clipboard events below
    }
    if (e.altKey && e.shiftKey && e.code === 'KeyD') return run(() => toggleTheme(store));
    if (e.altKey) return;

    if (e.shiftKey && e.code === 'Digit1') return run(() => zoomToFit(store));

    if (key === 'delete' || key === 'backspace') return run(() => deleteSelected(store));
    if (key === 'escape') {
      store.setSelection([]);
      store.setTool('select');
      return;
    }
    if (key === 'enter') {
      const { elements, selectedIds } = store.getState();
      const only = selectedIds.length === 1 ? elements.find((el) => el.id === selectedIds[0]) : undefined;
      if (only && isShape(only)) return run(() => editShapeLabel(store, only));
      return;
    }

    const step = e.shiftKey ? 10 : 1;
    if (key === 'arrowleft') return run(() => nudgeSelected(store, -step, 0));
    if (key === 'arrowright') return run(() => nudgeSelected(store, step, 0));
    if (key === 'arrowup') return run(() => nudgeSelected(store, 0, -step));
    if (key === 'arrowdown') return run(() => nudgeSelected(store, 0, step));

    if (e.shiftKey) return;
    if (key === 'q') return run(() => toggleToolLock(store));
    if (key === '9') return run(() => pickImages(store));
    for (const [tool, keys] of Object.entries(TOOL_KEYS) as [Tool, { letter: string; number?: string }][]) {
      if (key === keys.letter || key === keys.number) return run(() => store.setTool(tool));
    }
  }

  // Clipboard: the copy/cut/paste events give direct clipboard access without permission prompts.
  function onCopy(e: ClipboardEvent): void {
    if (isTyping(e.target) || store.getState().editingText) return;
    const text = selectionAsClipboardText(store);
    if (!text || !e.clipboardData) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', text);
  }

  function onCut(e: ClipboardEvent): void {
    onCopy(e);
    if (e.defaultPrevented) deleteSelected(store);
  }

  function onPaste(e: ClipboardEvent): void {
    if (isTyping(e.target) || store.getState().editingText || !e.clipboardData) return;
    const text = e.clipboardData.getData('text/plain');
    // A copied picture (e.g. a screenshot) arrives as a file; board elements arrive as text.
    const images = [...e.clipboardData.files].filter(isImageFile);
    if (images.length > 0 && !isSceneText(text)) {
      e.preventDefault();
      void insertImageFiles(store, images);
      return;
    }
    if (text) {
      e.preventDefault();
      pasteText(store, text);
    }
  }

  // Drop pictures to add them where they are dropped; drop a .json / .excalidraw file to open it.
  function onDragOver(e: DragEvent): void {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  }

  function onDrop(e: DragEvent): void {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    e.preventDefault();
    const images = files.filter(isImageFile);
    if (images.length > 0) {
      const at = screenToWorld([e.clientX, e.clientY], store.getState().viewport);
      void insertImageFiles(store, images, at);
      return;
    }
    // With a boards folder, dropped boards are imported into it (never overwriting a file).
    if (libraryHooks.importFiles?.(files)) return;
    void openDroppedFile(store, files[0]);
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('copy', onCopy);
  window.addEventListener('cut', onCut);
  window.addEventListener('paste', onPaste);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('drop', onDrop);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('copy', onCopy);
    window.removeEventListener('cut', onCut);
    window.removeEventListener('paste', onPaste);
    window.removeEventListener('dragover', onDragOver);
    window.removeEventListener('drop', onDrop);
  };
}
