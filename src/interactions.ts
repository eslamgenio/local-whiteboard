// Mouse/pen/touch handling on the canvas: a small state machine of "gestures".

import { commitTextEditing, editShapeLabel, finishDrawing, startTextEditing } from './actions';
import { expandGroups, snapPoint, snapValue } from './arrange';
import { createElement, newId } from './elements';
import {
  HIT_TOLERANCE,
  absolutePoints,
  boundsContains,
  boundsFromPoints,
  getBindableShapeAt,
  getCommonBounds,
  getElementAt,
  getElementBounds,
  getEndpointAt,
  getHandleAt,
  getSelectionFrame,
  isBoundText,
  isConnector,
  isLinear,
  isOnRotationHandle,
  isShape,
  mapElementsToBounds,
  resizeBounds,
  resizeRotated,
  rotateElement,
  screenToWorld,
  snapAngle,
  zoomAt,
} from './geometry';
import { measureText } from './text';
import type { Store } from './store';
import type { Bounds, Handle, LinearElement, Point, Tool, Viewport, WhiteboardElement } from './types';

type Gesture =
  | { kind: 'none' }
  | { kind: 'pan'; startScreen: Point; startViewport: Viewport }
  | {
      kind: 'create';
      id: string;
      start: Point;
      startScreen: Point;
      lastScreen: Point;
      startShapeId: string | null;
    }
  | { kind: 'freedraw'; id: string; lastScreen: Point }
  | {
      kind: 'move';
      startWorld: Point;
      startScreen: Point;
      startElements: Map<string, WhiteboardElement>;
      /** Combined bounds of what is being moved (used for grid snapping). */
      startBounds: Bounds;
      moved: boolean;
      /** If the user just clicks (no drag) on a multi-selection, select only this element/group. */
      selectOnlyOnClick: string[] | null;
    }
  | {
      kind: 'resize';
      handle: Handle;
      startWorld: Point;
      startBounds: Bounds;
      startElements: WhiteboardElement[];
      /** Rotation of the selection box (only a single rotated element has one). */
      angle: number;
    }
  | {
      kind: 'rotate';
      center: Point;
      startPointerAngle: number;
      /** Rotation of the selection box when the drag started (for 15° snapping). */
      startAngle: number;
      startElements: WhiteboardElement[];
    }
  | { kind: 'endpoint'; id: string; which: 0 | 1 }
  | { kind: 'box'; start: Point; baseSelection: readonly string[] }
  | { kind: 'erase'; lastWorld: Point; erased: number }
  /** Text tool: the editor opens on pointer-up, after the browser's own click handling. */
  | { kind: 'text'; world: Point };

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
  diamond: 'crosshair',
  ellipse: 'crosshair',
  line: 'crosshair',
  arrow: 'crosshair',
  freedraw: 'crosshair',
  eraser: 'crosshair',
};

/** Minimum drag distance (screen px) before a click becomes a move / a shape. */
const DRAG_THRESHOLD = 3;
/** How far outside a shape (screen px) an arrow end still attaches to it. */
const BIND_DISTANCE = 10;

function replaceById(
  elements: readonly WhiteboardElement[],
  updates: Map<string, WhiteboardElement>,
): WhiteboardElement[] {
  return elements.map((el) => updates.get(el.id) ?? el);
}

/** Whether resizing keeps proportions without Shift (Shift then frees them). */
function keepsAspectByDefault(elements: readonly WhiteboardElement[]): boolean {
  return elements.length > 0 && elements.every((el) => el.type === 'image');
}

/** Copy of a line/arrow with one end (0 = start, 1 = end) moved and (un)attached. */
function withEndpoint(el: LinearElement, which: 0 | 1, p: Point, shapeId: string | null): LinearElement {
  const pts = absolutePoints(el);
  pts[which === 0 ? 0 : pts.length - 1] = p;
  const [ox, oy] = pts[0];
  const next: LinearElement = { ...el, x: ox, y: oy, points: pts.map(([x, y]): Point => [x - ox, y - oy]) };
  const key = which === 0 ? 'startBinding' : 'endBinding';
  if (shapeId) next[key] = { elementId: shapeId };
  else delete next[key];
  return next;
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
  /** World point, snapped to the grid when the grid is on. */
  const snapped = (p: Point): Point => (store.getState().gridOn ? snapPoint(p) : p);
  const bindDistance = () => BIND_DISTANCE / store.getState().viewport.zoom;

  function selectedElements(): WhiteboardElement[] {
    const s = store.getState();
    return s.elements.filter((el) => s.selectedIds.includes(el.id));
  }

  /** The single selected line/arrow, if that is the whole selection. */
  function singleConnector(): LinearElement | null {
    const sel = selectedElements();
    return sel.length === 1 && isConnector(sel[0]) ? sel[0] : null;
  }

  function updateCursor(screen: Point | null): void {
    const s = store.getState();
    if (gesture.kind === 'pan') return void (canvas.style.cursor = 'grabbing');
    if (spaceDown) return void (canvas.style.cursor = 'grab');
    if (s.tool !== 'select') return void (canvas.style.cursor = TOOL_CURSORS[s.tool] ?? 'default');
    if (!screen) return void (canvas.style.cursor = 'default');
    const connector = singleConnector();
    if (connector && getEndpointAt(screen, connector, s.viewport) !== null) {
      return void (canvas.style.cursor = 'pointer');
    }
    const frame = connector ? null : getSelectionFrame(selectedElements());
    if (frame && isOnRotationHandle(screen, frame, s.viewport)) return void (canvas.style.cursor = 'grab');
    const handle = frame ? getHandleAt(screen, frame.box, s.viewport, frame.angle) : null;
    if (handle) return void (canvas.style.cursor = RESIZE_CURSORS[handle]);
    canvas.style.cursor = getElementAt(s.elements, toWorld(screen), tolerance()) ? 'move' : 'default';
  }

  /** Erase whatever is under the segment from `from` to `to` (sampled, so fast drags work). */
  function eraseAlong(from: Point, to: Point): number {
    const steps = Math.max(
      1,
      Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / (4 / store.getState().viewport.zoom)),
    );
    let erased = 0;
    for (let i = 1; i <= steps; i++) {
      const p: Point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps];
      const hit = getElementAt(store.getState().elements, p, tolerance());
      if (hit) {
        store.setElements(store.getState().elements.filter((el) => el.id !== hit.id));
        erased++;
      }
    }
    return erased;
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
        const connector = singleConnector();
        const which = connector ? getEndpointAt(screen, connector, s.viewport) : null;
        if (connector && which !== null) {
          gesture = { kind: 'endpoint', id: connector.id, which };
          return;
        }

        const selected = selectedElements();
        const frame = connector ? null : getSelectionFrame(selected);
        if (frame && isOnRotationHandle(screen, frame, s.viewport)) {
          const center: Point = [
            (frame.box.minX + frame.box.maxX) / 2,
            (frame.box.minY + frame.box.maxY) / 2,
          ];
          gesture = {
            kind: 'rotate',
            center,
            startPointerAngle: Math.atan2(world[1] - center[1], world[0] - center[0]),
            startAngle: frame.angle,
            // Labels turn with their shapes (see normalizeScene), so they are left out.
            startElements: selected.filter((el) => !isBoundText(el)),
          };
          return;
        }
        const handle = frame ? getHandleAt(screen, frame.box, s.viewport, frame.angle) : null;
        if (frame && handle) {
          gesture = {
            kind: 'resize',
            handle,
            startWorld: world,
            startBounds: frame.angle ? getCommonBounds(selected)! : frame.box,
            startElements: selected,
            angle: frame.angle,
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

        // Clicking a grouped element picks up its whole (outermost) group.
        const unit = expandGroups(s.elements, [hit.id]);
        const alreadySelected = s.selectedIds.includes(hit.id);
        let selection: readonly string[];
        if (e.shiftKey) {
          selection = alreadySelected
            ? s.selectedIds.filter((id) => !unit.includes(id))
            : [...new Set([...s.selectedIds, ...unit])];
        } else {
          selection = alreadySelected ? s.selectedIds : unit;
        }
        store.setSelection(selection);
        if (!selection.includes(hit.id)) return; // shift-click removed it: nothing to drag

        // Lines/arrows dragged away from their shapes let go of them.
        const moving = new Set(selection);
        const startElements = new Map<string, WhiteboardElement>();
        for (const el of s.elements) {
          if (!moving.has(el.id)) continue;
          if (isConnector(el)) {
            const copy = { ...el };
            if (copy.startBinding && !moving.has(copy.startBinding.elementId)) delete copy.startBinding;
            if (copy.endBinding && !moving.has(copy.endBinding.elementId)) delete copy.endBinding;
            startElements.set(el.id, copy);
          } else {
            startElements.set(el.id, el);
          }
        }
        gesture = {
          kind: 'move',
          startWorld: world,
          startScreen: screen,
          startElements,
          startBounds: getCommonBounds([...startElements.values()])!,
          moved: false,
          selectOnlyOnClick: !e.shiftKey && alreadySelected && selection.length > unit.length ? unit : null,
        };
        return;
      }
      case 'rectangle':
      case 'diamond':
      case 'ellipse':
      case 'line':
      case 'arrow': {
        const start = snapped(world);
        const el = createElement(s.tool, start, s.style);
        let startShapeId: string | null = null;
        if (isConnector(el)) {
          startShapeId = getBindableShapeAt(s.elements, world, bindDistance())?.id ?? null;
          if (startShapeId) el.startBinding = { elementId: startShapeId };
        }
        store.setSelection([]);
        store.setElements([...s.elements, el]);
        gesture = {
          kind: 'create',
          id: el.id,
          start,
          startScreen: screen,
          lastScreen: screen,
          startShapeId,
        };
        return;
      }
      case 'freedraw': {
        const el = createElement('freedraw', world, s.style);
        store.setSelection([]);
        store.setElements([...s.elements, el]);
        gesture = { kind: 'freedraw', id: el.id, lastScreen: screen };
        return;
      }
      case 'eraser': {
        const erased = eraseAlong(world, world);
        gesture = { kind: 'erase', lastWorld: world, erased };
        return;
      }
      case 'text':
        gesture = { kind: 'text', world };
        return;
      default:
        return;
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const screen = toScreen(e);
    store.pointerScreen = screen;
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
        gesture.lastScreen = screen;
        const { id, start, startShapeId } = gesture;
        const current = snapped(world);
        let dx = current[0] - start[0];
        let dy = current[1] - start[1];
        let highlight: string | null = null;
        const updated = s.elements.map((el): WhiteboardElement => {
          if (el.id !== id) return el;
          if (isShape(el)) {
            if (e.shiftKey) {
              // Shift = perfect square / circle.
              const size = Math.max(Math.abs(dx), Math.abs(dy));
              dx = size * (Math.sign(dx) || 1);
              dy = size * (Math.sign(dy) || 1);
            }
            const b = boundsFromPoints(start, [start[0] + dx, start[1] + dy]);
            return { ...el, x: b.minX, y: b.minY, width: b.maxX - b.minX, height: b.maxY - b.minY };
          }
          if (isConnector(el)) {
            const [ex, ey] = e.shiftKey ? snapAngle(dx, dy) : [dx, dy];
            const endPoint: Point = [start[0] + ex, start[1] + ey];
            const endShape = getBindableShapeAt(
              s.elements,
              endPoint,
              bindDistance(),
              startShapeId ?? undefined,
            );
            highlight = endShape?.id ?? null;
            // Rebuild from the raw drag each time (normalizeScene may have moved the ends).
            const next: LinearElement = {
              ...el,
              x: start[0],
              y: start[1],
              points: [
                [0, 0],
                [ex, ey],
              ],
            };
            if (startShapeId) next.startBinding = { elementId: startShapeId };
            if (endShape) next.endBinding = { elementId: endShape.id };
            else delete next.endBinding;
            return next;
          }
          return el;
        });
        store.setBindingHighlight(highlight);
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
        let dx = world[0] - gesture.startWorld[0];
        let dy = world[1] - gesture.startWorld[1];
        if (s.gridOn) {
          // Snap the top-left corner of what is moving onto the grid.
          dx = snapValue(gesture.startBounds.minX + dx) - gesture.startBounds.minX;
          dy = snapValue(gesture.startBounds.minY + dy) - gesture.startBounds.minY;
        }
        const updates = new Map<string, WhiteboardElement>();
        for (const [id, el] of gesture.startElements) updates.set(id, { ...el, x: el.x + dx, y: el.y + dy });
        store.setElements(replaceById(s.elements, updates));
        return;
      }
      case 'resize': {
        const dx = world[0] - gesture.startWorld[0];
        const dy = world[1] - gesture.startWorld[1];
        const keepAspect = e.shiftKey !== keepsAspectByDefault(gesture.startElements);
        if (gesture.angle && gesture.startElements.length === 1) {
          // A single rotated element: resize in its own frame.
          const el = gesture.startElements[0];
          if (isLinear(el)) return;
          const box = resizeRotated(el, gesture.handle, dx, dy, keepAspect || el.type === 'text');
          let next: WhiteboardElement = { ...el, ...box };
          if (el.type === 'text') {
            const fontSize = Math.max(4, (el.fontSize * box.height) / Math.max(1, el.height));
            const size = measureText(el.text, fontSize, el.sketchy);
            const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
            next = { ...el, fontSize, ...size, x: cx - size.width / 2, y: cy - size.height / 2 };
          }
          store.setElements(replaceById(s.elements, new Map([[el.id, next]])));
          return;
        }
        const target = resizeBounds(gesture.startBounds, gesture.handle, dx, dy, keepAspect);
        if (s.gridOn && !keepAspect) {
          // Snap only the edges being dragged.
          const h = gesture.handle;
          if (h.includes('w')) target.minX = snapValue(target.minX);
          if (h.includes('e')) target.maxX = snapValue(target.maxX);
          if (h.includes('n')) target.minY = snapValue(target.minY);
          if (h.includes('s')) target.maxY = snapValue(target.maxY);
        }
        const resized = mapElementsToBounds(gesture.startElements, gesture.startBounds, target);
        store.setElements(replaceById(s.elements, new Map(resized.map((el) => [el.id, el]))));
        return;
      }
      case 'rotate': {
        const { center, startElements, startAngle } = gesture;
        let delta = Math.atan2(world[1] - center[1], world[0] - center[0]) - gesture.startPointerAngle;
        if (e.shiftKey) {
          // Shift snaps the resulting angle to 15° steps.
          const step = Math.PI / 12;
          delta = Math.round((startAngle + delta) / step) * step - startAngle;
        }
        const updates = new Map<string, WhiteboardElement>();
        for (const el of startElements) updates.set(el.id, rotateElement(el, center, delta));
        store.setElements(replaceById(s.elements, updates));
        return;
      }
      case 'endpoint': {
        const { id, which } = gesture;
        const el = s.elements.find((x) => x.id === id);
        if (!el || !isConnector(el)) return;
        const other = which === 0 ? el.endBinding : el.startBinding;
        const shape = getBindableShapeAt(s.elements, world, bindDistance(), other?.elementId);
        store.setBindingHighlight(shape?.id ?? null);
        store.setElements(
          replaceById(
            s.elements,
            new Map([[id, withEndpoint(el, which, shape ? world : snapped(world), shape?.id ?? null)]]),
          ),
        );
        return;
      }
      case 'box': {
        const box = boundsFromPoints(gesture.start, world);
        store.setSelectionBox(box);
        const inside = s.elements
          .filter((el) => !isBoundText(el) && boundsContains(box, getElementBounds(el)))
          .map((el) => el.id);
        store.setSelection([...new Set([...gesture.baseSelection, ...expandGroups(s.elements, inside)])]);
        return;
      }
      case 'erase': {
        gesture.erased += eraseAlong(gesture.lastWorld, world);
        gesture.lastWorld = world;
        return;
      }
    }
  }

  function onPointerUp(e: PointerEvent): void {
    const s = store.getState();
    const g = gesture;
    gesture = { kind: 'none' };
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    store.setBindingHighlight(null);

    switch (g.kind) {
      case 'create': {
        const dragged = Math.hypot(g.lastScreen[0] - g.startScreen[0], g.lastScreen[1] - g.startScreen[1]);
        const el = s.elements.find((x) => x.id === g.id);
        // With grid snapping a short drag can still end on the start point: that's empty too.
        const empty =
          !el ||
          (isShape(el) && (el.width === 0 || el.height === 0)) ||
          (isConnector(el) && el.points.every(([x, y]) => x === 0 && y === 0));
        if (empty || dragged < DRAG_THRESHOLD) {
          store.revert(); // a click without dragging creates nothing
        } else {
          store.commit();
          finishDrawing(store, g.id);
        }
        break;
      }
      case 'freedraw':
        store.commit();
        break;
      case 'move':
        if (g.moved) store.commit();
        else if (g.selectOnlyOnClick) store.setSelection(g.selectOnlyOnClick);
        break;
      case 'resize':
      case 'rotate':
      case 'endpoint':
        store.commit();
        break;
      case 'erase':
        if (g.erased > 0) store.commit();
        break;
      case 'box':
        store.setSelectionBox(null);
        break;
      case 'text': {
        // Clicking inside a shape with the text tool edits that shape's label.
        const shape = getBindableShapeAt(s.elements, g.world, 0);
        if (shape) {
          editShapeLabel(store, shape);
        } else {
          startTextEditing(store, {
            id: newId(),
            isNew: true,
            x: g.world[0],
            y: g.world[1] - (s.style.fontSize * 1.25) / 2, // center first line on the click
            text: '',
            fontSize: s.style.fontSize,
            color: s.style.strokeColor,
            sketchy: s.style.sketchy,
            textAlign: s.style.textAlign,
          });
        }
        break;
      }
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
    store.setBindingHighlight(null);
  }

  function onDoubleClick(e: MouseEvent): void {
    const s = store.getState();
    if (s.tool !== 'select' || s.editingText) return;
    const world = toWorld(toScreen(e));
    const hit = getElementAt(s.elements, world, tolerance()) ?? getBindableShapeAt(s.elements, world, 0);
    if (hit && isShape(hit)) {
      editShapeLabel(store, hit); // double-click a shape to type inside it
    } else if (hit && hit.type === 'text') {
      startTextEditing(store, {
        id: hit.id,
        isNew: false,
        x: hit.x,
        y: hit.y,
        text: hit.text,
        fontSize: hit.fontSize,
        color: hit.strokeColor,
        sketchy: hit.sketchy,
        textAlign: hit.textAlign,
        angle: hit.angle,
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
        textAlign: s.style.textAlign,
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
      store.setBindingHighlight(null);
    }
  }

  function onKeyUp(e: KeyboardEvent): void {
    if (e.code === 'Space') {
      spaceDown = false;
      updateCursor(null);
    }
  }

  function onPointerLeave(): void {
    store.pointerScreen = null;
  }

  // Keep the cursor right when the tool changes.
  const unsubscribe = store.subscribe(() => {
    if (gesture.kind === 'none') updateCursor(store.pointerScreen);
  });

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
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
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('dblclick', onDoubleClick);
    canvas.removeEventListener('wheel', onWheel);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
  };
}
