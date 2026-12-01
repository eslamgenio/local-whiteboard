// Global keyboard shortcuts.

import {
  clearBoard,
  deleteSelected,
  duplicateSelected,
  exportPng,
  nudgeSelected,
  openBoard,
  redo,
  resetZoom,
  saveBoard,
  selectAll,
  undo,
  zoomBy,
  zoomToFit,
} from './actions';
import type { Store } from './store';
import type { Tool } from './types';

/** Single-key tool shortcuts (letter and number), shown in the toolbar too. */
export const TOOL_KEYS: Record<Tool, { letter: string; number: string }> = {
  select: { letter: 'v', number: '1' },
  hand: { letter: 'h', number: '2' },
  rectangle: { letter: 'r', number: '3' },
  ellipse: { letter: 'o', number: '4' },
  arrow: { letter: 'a', number: '5' },
  line: { letter: 'l', number: '6' },
  freedraw: { letter: 'p', number: '7' },
  text: { letter: 't', number: '8' },
};

export const SHORTCUT_HELP: [string, string][] = [
  ['V / 1', 'Select'],
  ['H / 2  or hold Space', 'Pan (hand)'],
  ['R / 3', 'Rectangle'],
  ['O / 4', 'Ellipse'],
  ['A / 5', 'Arrow'],
  ['L / 6', 'Line'],
  ['P / 7', 'Pen (freehand)'],
  ['T / 8  or double-click', 'Text'],
  ['Shift while drawing', 'Square / circle / 45° lines'],
  ['Shift + click', 'Add to / remove from selection'],
  ['Ctrl + A', 'Select all'],
  ['Ctrl + D', 'Duplicate'],
  ['Delete / Backspace', 'Delete selection'],
  ['Arrow keys (+ Shift)', 'Nudge 1px (10px)'],
  ['Ctrl + Z', 'Undo'],
  ['Ctrl + Y / Ctrl + Shift + Z', 'Redo'],
  ['Ctrl + wheel, Ctrl + = / -', 'Zoom'],
  ['Ctrl + 0', 'Reset zoom to 100%'],
  ['Shift + 1', 'Zoom to fit'],
  ['Ctrl + S / Ctrl + Shift + S', 'Save / Save as'],
  ['Ctrl + O', 'Open'],
  ['Ctrl + Shift + E', 'Export PNG'],
  ['Ctrl + Delete', 'Clear board'],
  ['Escape', 'Deselect / cancel'],
];

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export function attachShortcuts(store: Store): () => void {
  function onKeyDown(e: KeyboardEvent): void {
    if (isTyping(e) || store.getState().editingText) return;
    const ctrl = e.ctrlKey || e.metaKey;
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
      return;
    }
    if (e.altKey) return;

    if (e.shiftKey && e.code === 'Digit1') return run(() => zoomToFit(store));

    if (key === 'delete' || key === 'backspace') return run(() => deleteSelected(store));
    if (key === 'escape') {
      store.setSelection([]);
      store.setTool('select');
      return;
    }

    const step = e.shiftKey ? 10 : 1;
    if (key === 'arrowleft') return run(() => nudgeSelected(store, -step, 0));
    if (key === 'arrowright') return run(() => nudgeSelected(store, step, 0));
    if (key === 'arrowup') return run(() => nudgeSelected(store, 0, -step));
    if (key === 'arrowdown') return run(() => nudgeSelected(store, 0, step));

    if (e.shiftKey) return;
    for (const [tool, keys] of Object.entries(TOOL_KEYS) as [Tool, { letter: string; number: string }][]) {
      if (key === keys.letter || key === keys.number) return run(() => store.setTool(tool));
    }
  }

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
