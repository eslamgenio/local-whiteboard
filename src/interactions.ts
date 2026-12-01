// Mouse/pen/touch handling on the canvas: a small state machine of "gestures".

import { commitTextEditing, startTextEditing } from './actions';
import { createElement, newId } from './elements';
import {
  HIT_TOLERANCE,
  boundsContains,
  boundsFromPoints,
  getCommonBounds,
  getElementAt,
  getElementBounds,
  getHandleAt,
  mapElementsToBounds,
  resizeBounds,
  screenToWorld,
  snapAngle,
  zoomAt,
} from './geometry';
import type { Store } from './store';
import type { Bounds, Handle, Point, Tool, Viewport, WhiteboardElement } from './types';

type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; startScreen: Point; startViewport: Viewport }
  | { kind: 'create'; id: string; start: Point }
  | { kind: 'freedraw'; id: string; lastScreen: Point }
  | {
      kind: 'move';
      startWorld: Point;
      startScreen: Point;
      startElements: Map<string, WhiteboardElement>;
      moved: boolean;
      /** If the user just clicks (no drag) on a multi-selection, select only this one. */
      selectOnlyOnClick: string | null;
    }
  | {
      kind: 'resize';
      handle: Handle;
      startWorld: Point;
      startBounds: Bounds;
      startElements: WhiteboardElement[];
    }
  | { kind: 'box'; start: Point; baseSelection: readonly string[] };

const RESIZE_CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

const TOOL_CURSORS: Partial<Record<Tool, string>> = {
  hand: 'grab',
  text: 'text',
  rectangle: 'crosshair',
  ellipse: 'crosshair',
  line: 'crosshair',
  arrow: 'crosshair',
  freedraw: 'crosshair',
};

/** Minimum drag distance (screen px) before a click becomes a move. */
const DRAG_THRESHOLD = 3;

function replaceById(
  elements: readonly WhiteboardElement[],
  updates: Map<string, WhiteboardElement>,
): WhiteboardElement[] {
  return elements.map((el) => updates.get(el.id) ?? el);
}

/** Wire up all pointer/wheel/keyboard canvas interactions. Returns a cleanup function. */
export function attachInteractions(canvas: HTMLCanvasElement, store: Store): () => void {
  let gesture: Gesture = { kind: 'none' };
  let spaceDown = false;

  const toScreen = (e: { clientX: number; clientY: number }): Point => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const toWorld = (screen: Point): Point => screenToWorld(screen, store.getState().viewport);
  const tolerance = () => HIT_TOLERANCE / store.getState().viewport.zoom;

  function updateCursor(screen: Point | null): void {
    const s = store.getState();
    if (gesture.kind === 'pan') return void (canvas.style.cursor = 'grabbing');
    if (spaceDown) return void (canvas.style.cursor = 'grab');
    if (s.tool !== 'select') return void (canvas.style.cursor = TOOL_CURSORS[s.tool] ?? 'default');
    if (!screen) return void (canvas.style.cursor = 'default');
    const selected = s.elements.filter((el) => s.selectedIds.includes(el.id));
    const group = getCommonBounds(selected);
    const handle = group ? getHandleAt(screen, group, s.viewport) : null;
    if (handle) return void (canvas.style.cursor = RESIZE_CURSORS[handle]);
    canvas.style.cursor = getElementAt(s.elements, toWorld(screen), tolerance()) ? 'move' : 'default';
  }

  function onPointerDown(e: PointerEvent): void {
    if (e.button === 2) return;
    const s = store.getState();

    // A click outside the text editor finishes the text first.
    if (s.editingText) {
      const textarea = document.querySelector<HTMLTextAreaElement>('[data-text-editor]');
      commitTextEditing(store, textarea?.value ?? s.editingText.text);
      return;
    }

    const screen = toScreen(e);
    const world = toWorld(screen);
    canvas.setPointerCapture(e.pointerId);

    if (e.button === 1 || spaceDown || s.tool === 'hand') {
      gesture = { kind: 'pan', startScreen: screen, startViewport: s.viewport };
      updateCursor(screen);
      return;
    }

    switch (s.tool) {
      case 'select': {
        const selected = s.elements.filter((el) => s.selectedIds.includes(el.id));
        const group = getCommonBounds(selected);
        const handle = group ? getHandleAt(screen, group, s.viewport) : null;
        if (group && handle) {
          gesture = {
            kind: 'resize',
            handle,
            startWorld: world,
            startBounds: group,
            startElements: selected,
          };
          return;
        }

        const hit = getElementAt(s.elements, world, tolerance());
        if (!hit) {
          const base = e.shiftKey ? s.selectedIds : [];
          store.setSelection(base);
          gesture = { kind: 'box', start: world, baseSelection: base };
          return;
        }

        const alreadySelected = s.selectedIds.includes(hit.id);
        let selection: readonly string[];
        if (e.shiftKey) {
          selection = alreadySelected
            ? s.selectedIds.filter((id) => id !== hit.id)
            : [...s.selectedIds, hit.id];
        } else {
          selection = alreadySelected ? s.selectedIds : [hit.id];
        }
        store.setSelection(selection);
        if (!selection.includes(hit.id)) return; // shift-click removed it: nothing to drag

        const startElements = new Map(
          s.elements.filter((el) => selection.includes(el.id)).map((el) => [el.id, el]),
        );
        gesture = {
          kind: 'move',
          startWorld: world,
          startScreen: screen,
          startElements,
          moved: false,
          selectOnlyOnClick: !e.shiftKey && alreadySelected && selection.length > 1 ? hit.id : null,
        };
        return;
      }
      case 'rectangle':
      case 'ellipse':
      case 'line':
      case 'arrow': {
        const el = createElement(s.tool, world, s.style);
        store.setSelection([]);
        store.setElements([...s.elements, el]);
        gesture = { kind: 'create', id: el.id, start: world };
        return;
      }
      case 'freedraw': {
        const el = createElement('freedraw', world, s.style);
        store.setSelection([]);
        store.setElements([...s.elements, el]);
        gesture = { kind: 'freedraw', id: el.id, lastScreen: screen };
        return;
      }
      case 'text': {
        e.preventDefault();
        startTextEditing(store, {
          id: newId(),
          isNew: true,
          x: world[0],
          y: world[1] - (s.style.fontSize * 1.25) / 2, // center first line on the click
          text: '',
          fontSize: s.style.fontSize,
          color: s.style.strokeColor,
          sketchy: s.style.sketchy,
        });
        return;
      }
      default:
        return;
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const screen = toScreen(e);
    if (gesture.kind === 'none') return updateCursor(screen);

    const s = store.getState();
    const world = toWorld(screen);

    switch (gesture.kind) {
      case 'pan': {
        const v = gesture.startViewport;
        store.setViewport({
          ...v,
          offsetX: v.offsetX + screen[0] - gesture.startScreen[0],
          offsetY: v.offsetY + screen[1] - gesture.startScreen[1],
        });
        return;
      }
      case 'create': {
        const { id, start } = gesture;
        let dx = world[0] - start[0];
        let dy = world[1] - start[1];
        const updated = s.elements.map((el): WhiteboardElement => {
          if (el.id !== id) return el;
          if (el.type === 'rectangle' || el.type === 'ellipse') {
            if (e.shiftKey) {
              // Shift = perfect square / circle.
              const size = Math.max(Math.abs(dx), Math.abs(dy));
              dx = size * (Math.sign(dx) || 1);
              dy = size * (Math.sign(dy) || 1);
            }
            const b = boundsFromPoints(start, [start[0] + dx, start[1] + dy]);
            return { ...el, x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
          }
          if (el.type === 'line' || el.type === 'arrow') {
            const [ex, ey] = e.shiftKey ? snapAngle(dx, dy) : [dx, dy];
            return {
              ...el,
              points: [
                [0, 0],
                [ex, ey],
              ],
            };
          }
          return el;
        });
        store.setElements(updated);
        return;
      }
      case 'freedraw': {
        // Only add a point once the pointer has moved at least 1 screen pixel.
        if (Math.hypot(screen[0] - gesture.lastScreen[0], screen[1] - gesture.lastScreen[1]) < 1) return;
        gesture.lastScreen = screen;
        const id = gesture.id;
        store.setElements(
          s.elements.map((el) =>
            el.id === id && el.type === 'freedraw'
              ? { ...el, points: [...el.points, [world[0] - el.x, world[1] - el.y]] }
              : el,
          ),
        );
        return;
      }
      case 'move': {
        const distance = Math.hypot(screen[0] - gesture.startScreen[0], screen[1] - gesture.startScreen[1]);
        if (!gesture.moved && distance < DRAG_THRESHOLD) return;
        gesture.moved = true;
        const dx = world[0] - gesture.startWorld[0];
        const dy = world[1] - gesture.startWorld[1];
        const updates = new Map<string, WhiteboardElement>();
        for (const [id, el] of gesture.startElements) updates.set(id, { ...el, x: el.x + dx, y: el.y + dy });
        store.setElements(replaceById(s.elements, updates));
        return;
      }
      case 'resize': {
        const dx = world[0] - gesture.startWorld[0];
        const dy = world[1] - gesture.startWorld[1];
        const target = resizeBounds(gesture.startBounds, gesture.handle, dx, dy, e.shiftKey);
        const resized = mapElementsToBounds(gesture.startElements, gesture.startBounds, target);
        store.setElements(replaceById(s.elements, new Map(resized.map((el) => [el.id, el]))));
        return;
      }
      case 'box': {
        const box = boundsFromPoints(gesture.start, world);
        store.setSelectionBox(box);
        const inside = s.elements
          .filter((el) => boundsContains(box, getElementBounds(el)))
          .map((el) => el.id);
        store.setSelection([...new Set([...gesture.baseSelection, ...inside])]);
        return;
      }
    }
  }

  function onPointerUp(e: PointerEvent): void {
    const s = store.getState();
    const g = gesture;
    gesture = { kind: 'none' };
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);

    switch (g.kind) {
      case 'create': {
        const el = s.elements.find((x) => x.id === g.id);
        const tiny =
          !el ||
          ((el.type === 'rectangle' || el.type === 'ellipse') && el.width < 1 && el.height < 1) ||
          ((el.type === 'line' || el.type === 'arrow') && Math.hypot(...el.points[el.points.length - 1]) < 1);
        if (tiny) {
          store.revert(); // a click without dragging creates nothing
        } else {
          store.commit();
          store.setTool('select');
          store.setSelection([g.id]);
        }
        break;
      }
      case 'freedraw':
        store.commit();
        break;
      case 'move':
        if (g.moved) store.commit();
        else if (g.selectOnlyOnClick) store.setSelection([g.selectOnlyOnClick]);
        break;
      case 'resize':
        store.commit();
        break;
      case 'box':
        store.setSelectionBox(null);
        break;
      default:
        break;
    }
    updateCursor(toScreen(e));
  }

  function onPointerCancel(): void {
    if (gesture.kind === 'none') return;
    gesture = { kind: 'none' };
    store.revert();
    store.setSelectionBox(null);
  }

  function onDoubleClick(e: MouseEvent): void {
    const s = store.getState();
    if (s.tool !== 'select' || s.editingText) return;
    const world = toWorld(toScreen(e));
    const hit = getElementAt(s.elements, world, tolerance());
    if (hit && hit.type === 'text') {
      startTextEditing(store, {
        id: hit.id,
        isNew: false,
        x: hit.x,
        y: hit.y,
        text: hit.text,
        fontSize: hit.fontSize,
        color: hit.strokeColor,
        sketchy: hit.sketchy,
      });
    } else if (!hit) {
      // Double-click on empty canvas starts a new text, like Excalidraw.
      startTextEditing(store, {
        id: newId(),
        isNew: true,
        x: world[0],
        y: world[1] - (s.style.fontSize * 1.25) / 2,
        text: '',
        fontSize: s.style.fontSize,
        color: s.style.strokeColor,
        sketchy: s.style.sketchy,
      });
    }
  }

  function onWheel(e: WheelEvent): void {
    e.preventDefault(); // stop the browser from zooming/scrolling the page
    const s = store.getState();
    const unit = e.deltaMode === 1 ? 16 : 1; // lines -> pixels
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey || e.metaKey) {
      // Ctrl+wheel (and trackpad pinch) zooms around the pointer.
      const clamped = Math.max(-50, Math.min(50, dy));
      store.setViewport(zoomAt(s.viewport, s.viewport.zoom * Math.exp(-clamped * 0.004), toScreen(e)));
      return;
    }
    const v = s.viewport;
    if (e.shiftKey && dx === 0) {
      store.setViewport({ ...v, offsetX: v.offsetX - dy });
    } else {
      store.setViewport({ ...v, offsetX: v.offsetX - dx, offsetY: v.offsetY - dy });
    }
  }

  const isTyping = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  };

  function onKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Space' && !isTyping(e)) {
      e.preventDefault();
      if (!spaceDown) {
        spaceDown = true;
        updateCursor(null);
      }
    }
    if (e.key === 'Escape' && gesture.kind !== 'none') {
      gesture = { kind: 'none' };
      store.revert();
      store.setSelectionBox(null);
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space') {
      spaceDown = false;
      updateCursor(null);
    }
  }

  // Keep the cursor right when the tool changes.
  const unsubscribe = store.subscribe(() => {
    if (gesture.kind === 'none') updateCursor(null);
  });

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  return () => {
    unsubscribe();
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('dblclick', onDoubleClick);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };
}
