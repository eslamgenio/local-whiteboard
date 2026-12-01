// Single source of truth for the app, with undo/redo.
//
// How history works:
// - `setElements` changes the board *temporarily* (e.g. while dragging).
// - `commit` turns the current board into a history step (one Ctrl+Z each).
// - `revert` throws away temporary changes and goes back to the last commit.

import type { Bounds, Style, TextEditing, Tool, Viewport, WhiteboardElement } from './types';

export interface AppState {
  elements: readonly WhiteboardElement[];
  selectedIds: readonly string[];
  viewport: Viewport;
  tool: Tool;
  style: Style;
  selectionBox: Bounds | null;
  editingText: TextEditing | null;
  message: string | null;
  canUndo: boolean;
  canRedo: boolean;
}

export const DEFAULT_STYLE: Style = {
  strokeColor: '#1e1e1e',
  fillColor: 'transparent',
  strokeWidth: 2,
  sketchy: true,
  fontSize: 24,
};

export const DEFAULT_VIEWPORT: Viewport = { offsetX: 0, offsetY: 0, zoom: 1 };

const HISTORY_LIMIT = 200;

type Listener = () => void;

export class Store {
  private state: AppState;
  private committed: readonly WhiteboardElement[];
  private past: (readonly WhiteboardElement[])[] = [];
  private future: (readonly WhiteboardElement[])[] = [];
  private listeners = new Set<Listener>();

  constructor(initial?: { elements?: readonly WhiteboardElement[]; viewport?: Viewport }) {
    this.committed = initial?.elements ?? [];
    this.state = {
      elements: this.committed,
      selectedIds: [],
      viewport: initial?.viewport ?? DEFAULT_VIEWPORT,
      tool: 'select',
      style: DEFAULT_STYLE,
      selectionBox: null,
      editingText: null,
      message: null,
      canUndo: false,
      canRedo: false,
    };
  }

  // Arrow functions so they can be passed directly to React's useSyncExternalStore.
  getState = (): AppState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Elements as of the last commit (what autosave and history see). */
  getCommitted(): readonly WhiteboardElement[] {
    return this.committed;
  }

  private set(patch: Partial<AppState>): void {
    this.state = {
      ...this.state,
      ...patch,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
    };
    for (const l of this.listeners) l();
  }

  setElements(elements: readonly WhiteboardElement[]): void {
    this.set({ elements });
  }

  /** Record the current (or given) elements as one undoable step. */
  commit(elements?: readonly WhiteboardElement[]): void {
    const next = elements ?? this.state.elements;
    if (next === this.committed) {
      if (elements) this.set({ elements });
      return;
    }
    this.past.push(this.committed);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.committed = next;
    this.set({ elements: next });
  }

  revert(): void {
    this.set({ elements: this.committed });
  }

  undo(): void {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.committed);
    this.committed = previous;
    this.set({ elements: previous, selectedIds: this.keepExisting(previous) });
  }

  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.committed);
    this.committed = next;
    this.set({ elements: next, selectedIds: this.keepExisting(next) });
  }

  private keepExisting(elements: readonly WhiteboardElement[]): string[] {
    const ids = new Set(elements.map((e) => e.id));
    return this.state.selectedIds.filter((id) => ids.has(id));
  }

  setSelection(selectedIds: readonly string[]): void {
    this.set({ selectedIds });
  }

  setViewport(viewport: Viewport): void {
    this.set({ viewport });
  }

  setTool(tool: Tool): void {
    this.set({ tool, selectedIds: tool === 'select' ? this.state.selectedIds : [] });
  }

  setStyle(patch: Partial<Style>): void {
    this.set({ style: { ...this.state.style, ...patch } });
  }

  setSelectionBox(selectionBox: Bounds | null): void {
    this.set({ selectionBox });
  }

  setEditingText(editingText: TextEditing | null): void {
    this.set({ editingText });
  }

  setMessage(message: string | null): void {
    this.set({ message });
  }
}
