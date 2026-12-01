// Single source of truth for the app, with undo/redo.
//
// How history works:
// - `setElements` changes the board *temporarily* (e.g. while dragging).
// - `commit` turns the current board into a history step (one Ctrl+Z each).
// - `revert` throws away temporary changes and goes back to the last commit.
// Every change passes through normalizeScene, which keeps labels inside their
// shapes and attached arrows connected.

import { normalizeScene } from './scene';
import type {
  BinaryFiles,
  Bounds,
  Point,
  Style,
  TextEditing,
  Theme,
  Tool,
  Viewport,
  WhiteboardElement,
} from './types';

/** User preferences kept across sessions (separately from the board). */
export interface Preferences {
  gridOn: boolean;
  theme: Theme;
}

export interface AppState {
  elements: readonly WhiteboardElement[];
  /**
   * Image data by file id. Not part of undo history: files are only ever added during a
   * session (so undoing an image deletion still finds its picture); saving keeps only used ones.
   */
  files: BinaryFiles;
  selectedIds: readonly string[];
  viewport: Viewport;
  tool: Tool;
  /** Keep the current drawing tool after drawing (instead of going back to Select). */
  toolLocked: boolean;
  /** Show the grid and snap to it. */
  gridOn: boolean;
  theme: Theme;
  style: Style;
  selectionBox: Bounds | null;
  /** Shape highlighted because an arrow end would attach to it. */
  bindingHighlightId: string | null;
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
  strokeStyle: 'solid',
  fillStyle: 'hachure',
  opacity: 100,
  rounded: false,
  curved: false,
  startArrowhead: null,
  endArrowhead: 'arrow',
  textAlign: 'left',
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
  /** Last pointer position over the canvas (screen px). Not part of state: changes too often. */
  pointerScreen: Point | null = null;

  constructor(initial?: {
    elements?: readonly WhiteboardElement[];
    files?: BinaryFiles;
    viewport?: Viewport;
    preferences?: Partial<Preferences>;
  }) {
    this.committed = normalizeScene(initial?.elements ?? []);
    this.state = {
      elements: this.committed,
      files: initial?.files ?? {},
      selectedIds: [],
      viewport: initial?.viewport ?? DEFAULT_VIEWPORT,
      tool: 'select',
      toolLocked: false,
      gridOn: initial?.preferences?.gridOn ?? false,
      theme: initial?.preferences?.theme ?? 'light',
      style: DEFAULT_STYLE,
      selectionBox: null,
      bindingHighlightId: null,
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
    this.set({ elements: normalizeScene(elements) });
  }

  /** Record the current (or given) elements as one undoable step. */
  commit(elements?: readonly WhiteboardElement[]): void {
    const next = elements ? normalizeScene(elements) : this.state.elements;
    if (next === this.committed) {
      if (elements) this.set({ elements: next });
      return;
    }
    this.past.push(this.committed);
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    this.committed = next;
    this.set({ elements: next, selectedIds: this.keepExisting(next) });
  }

  /** Add image files (existing ids are kept: ids are content hashes). */
  addFiles(files: BinaryFiles): void {
    const added = Object.keys(files).filter((id) => !(id in this.state.files));
    if (added.length === 0) return;
    const next = { ...this.state.files };
    for (const id of added) next[id] = files[id];
    this.set({ files: next });
  }

  /**
   * Replace the board with another one, starting a fresh undo history
   * (used when switching boards, so Ctrl+Z never brings back another board's content).
   */
  load(elements: readonly WhiteboardElement[], viewport?: Viewport): void {
    this.past = [];
    this.future = [];
    this.committed = normalizeScene(elements);
    this.set({
      elements: this.committed,
      selectedIds: [],
      selectionBox: null,
      editingText: null,
      ...(viewport ? { viewport } : {}),
    });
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

  setToolLocked(toolLocked: boolean): void {
    this.set({ toolLocked });
  }

  setGridOn(gridOn: boolean): void {
    this.set({ gridOn });
  }

  setTheme(theme: Theme): void {
    this.set({ theme });
  }

  setStyle(patch: Partial<Style>): void {
    this.set({ style: { ...this.state.style, ...patch } });
  }

  setSelectionBox(selectionBox: Bounds | null): void {
    this.set({ selectionBox });
  }

  setBindingHighlight(bindingHighlightId: string | null): void {
    if (bindingHighlightId !== this.state.bindingHighlightId) this.set({ bindingHighlightId });
  }

  setEditingText(editingText: TextEditing | null): void {
    this.set({ editingText });
  }

  setMessage(message: string | null): void {
    this.set({ message });
  }
}
