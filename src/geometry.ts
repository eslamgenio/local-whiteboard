// Pure math: coordinate conversion, bounds, hit-testing and resizing.
// No DOM access here, so everything is unit-testable.

import { measureText } from './text';
import type {
  Bounds,
  Handle,
  LinearElement,
  Point,
  ShapeElement,
  Viewport,
  WhiteboardElement,
} from './types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 10;
/** Screen pixels between an element and its selection outline. */
export const SELECTION_PADDING = 4;
/** Size of a resize handle in screen pixels. */
export const HANDLE_SIZE = 8;
/** How close (in screen pixels) a click must be to count as hitting a stroke. */
export const HIT_TOLERANCE = 6;

// ---------- Coordinates ----------

export function screenToWorld([sx, sy]: Point, v: Viewport): Point {
  return [(sx - v.offsetX) / v.zoom, (sy - v.offsetY) / v.zoom];
}

export function worldToScreen([wx, wy]: Point, v: Viewport): Point {
  return [wx * v.zoom + v.offsetX, wy * v.zoom + v.offsetY];
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Zoom while keeping the world point under `screenPoint` fixed on screen. */
export function zoomAt(v: Viewport, newZoom: number, screenPoint: Point): Viewport {
  const zoom = clampZoom(newZoom);
  const [wx, wy] = screenToWorld(screenPoint, v);
  return { zoom, offsetX: screenPoint[0] - wx * zoom, offsetY: screenPoint[1] - wy * zoom };
}

// ---------- Element kinds ----------

export function isLinear(el: WhiteboardElement): el is LinearElement {
  return el.type === 'line' || el.type === 'arrow' || el.type === 'freedraw';
}

/** Rectangle, diamond or ellipse: can hold a label and accept arrow bindings. */
export function isShape(el: WhiteboardElement): el is ShapeElement {
  return el.type === 'rectangle' || el.type === 'diamond' || el.type === 'ellipse';
}

/** Line or arrow (not freehand): can have endpoints attached to shapes. */
export function isConnector(el: WhiteboardElement): el is LinearElement {
  return el.type === 'line' || el.type === 'arrow';
}

/** A text label that lives inside a shape. */
export function isBoundText(el: WhiteboardElement): boolean {
  return el.type === 'text' && el.containerId !== undefined;
}

// ---------- Bounds ----------

export function boundsFromPoints(a: Point, b: Point): Bounds {
  return {
    minX: Math.min(a[0], b[0]),
    minY: Math.min(a[1], b[1]),
    maxX: Math.max(a[0], b[0]),
    maxY: Math.max(a[1], b[1]),
  };
}

export function absolutePoints(el: LinearElement): Point[] {
  return el.points.map(([x, y]): Point => [el.x + x, el.y + y]);
}

// ---------- Rotation & curves ----------

/** Rotate `p` around `center` by `angle` radians (clockwise on screen, since y points down). */
export function rotatePoint([px, py]: Point, [cx, cy]: Point, angle: number): Point {
  if (!angle) return [px, py];
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** The element's rotation in radians (0 when missing). */
export const angleOf = (el: WhiteboardElement): number => el.angle ?? 0;

/** Center of the element's unrotated box: the point it rotates around. */
export function elementCenter(el: WhiteboardElement): Point {
  const b = unrotatedBounds(el);
  return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
}

/**
 * A line/arrow/freehand with its rotation applied to its points (angle removed).
 * Lines never keep an angle, so bindings and hit-testing can use plain points.
 */
export function bakeRotation(el: LinearElement, angle: number): LinearElement {
  const next = { ...el };
  delete next.angle;
  if (!angle) return next;
  const c = elementCenter(next);
  const abs = absolutePoints(next).map((p) => rotatePoint(p, c, angle));
  const [ox, oy] = abs[0];
  return { ...next, x: ox, y: oy, points: abs.map(([x, y]): Point => [x - ox, y - oy]) };
}

/**
 * Cubic Bézier segments of a smooth (Catmull-Rom) curve through `points`:
 * for each segment [start, control1, control2, end].
 */
export function curveSegments(points: readonly Point[]): [Point, Point, Point, Point][] {
  const segs: [Point, Point, Point, Point][] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    segs.push([
      p1,
      [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6],
      [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6],
      p2,
    ]);
  }
  return segs;
}

/** SVG path data for a smooth curve through `points`. */
export function curvePath(points: readonly Point[]): string {
  if (points.length === 0) return '';
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (const [, c1, c2, e] of curveSegments(points)) {
    d += ` C ${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${e[0]} ${e[1]}`;
  }
  return d;
}

/** Points along a smooth curve through `points` (for hit-testing, bounds and arrowheads). */
export function sampleCurve(points: readonly Point[], perSegment = 12): Point[] {
  if (points.length < 3) return points.map(([x, y]): Point => [x, y]);
  const out: Point[] = [[points[0][0], points[0][1]]];
  for (const [a, b, c, d] of curveSegments(points)) {
    for (let k = 1; k <= perSegment; k++) {
      const t = k / perSegment;
      const u = 1 - t;
      out.push([
        u * u * u * a[0] + 3 * u * u * t * b[0] + 3 * u * t * t * c[0] + t * t * t * d[0],
        u * u * u * a[1] + 3 * u * u * t * b[1] + 3 * u * t * t * c[1] + t * t * t * d[1],
      ]);
    }
  }
  return out;
}

/** The points a line/arrow is drawn through, relative to (x, y): sampled when curved. */
export function drawnPoints(el: LinearElement): Point[] {
  return el.curved && el.type !== 'freedraw' ? sampleCurve(el.points) : el.points;
}

/** First and last point (nearly) the same: the line outlines a closed area. */
export function isClosed(points: readonly Point[]): boolean {
  if (points.length < 3) return false;
  const [a, b] = [points[0], points[points.length - 1]];
  return Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
}

function pointInPolygon([px, py]: Point, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Axis-aligned box around the element as drawn (including its rotation). */
export function getElementBounds(el: WhiteboardElement): Bounds {
  const b = unrotatedBounds(el);
  const angle = angleOf(el);
  if (!angle) return b;
  const corners = rotatedCorners(el);
  return {
    minX: Math.min(...corners.map((p) => p[0])),
    minY: Math.min(...corners.map((p) => p[1])),
    maxX: Math.max(...corners.map((p) => p[0])),
    maxY: Math.max(...corners.map((p) => p[1])),
  };
}

/** The four corners of the element's box, rotated with it (top-left, top-right, bottom-right, bottom-left). */
export function rotatedCorners(el: WhiteboardElement): Point[] {
  const b = unrotatedBounds(el);
  const c: Point = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  const corners: Point[] = [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.maxX, b.maxY],
    [b.minX, b.maxY],
  ];
  return corners.map((p) => rotatePoint(p, c, angleOf(el)));
}

/** Bounds ignoring rotation (the element's own box). */
export function unrotatedBounds(el: WhiteboardElement): Bounds {
  if (isLinear(el)) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [px, py] of drawnPoints(el)) {
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px);
      maxY = Math.max(maxY, py);
    }
    if (!Number.isFinite(minX)) return { minX: el.x, minY: el.y, maxX: el.x, maxY: el.y };
    return { minX: el.x + minX, minY: el.y + minY, maxX: el.x + maxX, maxY: el.y + maxY };
  }
  return boundsFromPoints([el.x, el.y], [el.x + el.width, el.y + el.height]);
}

export function getCommonBounds(elements: readonly WhiteboardElement[]): Bounds | null {
  if (elements.length === 0) return null;
  const all = elements.map(getElementBounds);
  return {
    minX: Math.min(...all.map((b) => b.minX)),
    minY: Math.min(...all.map((b) => b.minY)),
    maxX: Math.max(...all.map((b) => b.maxX)),
    maxY: Math.max(...all.map((b) => b.maxY)),
  };
}

export function boundsContains(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.minX >= outer.minX &&
    inner.maxX <= outer.maxX &&
    inner.minY >= outer.minY &&
    inner.maxY <= outer.maxY
  );
}

export function boundsContainPoint(b: Bounds, [px, py]: Point): boolean {
  return px >= b.minX && px <= b.maxX && py >= b.minY && py <= b.maxY;
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function expandBounds(b: Bounds, by: number): Bounds {
  return { minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by };
}

export function shapeCenter(el: ShapeElement): Point {
  return [el.x + el.width / 2, el.y + el.height / 2];
}

// ---------- Hit-testing ----------

export function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  // t = how far along the segment the closest point is (0 = a, 1 = b).
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function diamondPoints(b: Bounds): Point[] {
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return [
    [cx, b.minY],
    [b.maxX, cy],
    [cx, b.maxY],
    [b.minX, cy],
  ];
}

/**
 * Does world point `p` hit the element? `tolerance` is in world units.
 * Unfilled shapes are only hit near their outline, like Excalidraw.
 */
export function hitTest(el: WhiteboardElement, point: Point, tolerance: number): boolean {
  // Test in the element's own (unrotated) frame.
  const angle = angleOf(el);
  const p = angle ? rotatePoint(point, elementCenter(el), -angle) : point;
  const [px, py] = p;
  const tol = tolerance + el.strokeWidth / 2;
  const b = unrotatedBounds(el);
  const insideBox = boundsContainPoint(b, p);
  const filled = el.fillColor !== 'transparent';

  switch (el.type) {
    case 'text':
    case 'image':
      return boundsContainPoint(expandBounds(b, tolerance), p);
    case 'rectangle': {
      if (filled && insideBox) return true;
      if (!boundsContainPoint(expandBounds(b, tol), p)) return false;
      if (!insideBox) return true; // in the tolerance band just outside the border
      const distToBorder = Math.min(px - b.minX, b.maxX - px, py - b.minY, b.maxY - py);
      return distToBorder <= tol;
    }
    case 'diamond': {
      const hw = (b.maxX - b.minX) / 2;
      const hh = (b.maxY - b.minY) / 2;
      // |dx|/hw + |dy|/hh <= 1 means "inside the diamond".
      if (filled && hw > 0 && hh > 0) {
        if (Math.abs(px - (b.minX + hw)) / hw + Math.abs(py - (b.minY + hh)) / hh <= 1) return true;
      }
      const pts = diamondPoints(b);
      return pts.some((a, i) => distanceToSegment(p, a, pts[(i + 1) % 4]) <= tol);
    }
    case 'ellipse': {
      const rx = (b.maxX - b.minX) / 2;
      const ry = (b.maxY - b.minY) / 2;
      if (rx < 1e-6 || ry < 1e-6) return boundsContainPoint(expandBounds(b, tol), p);
      const nx = (px - (b.minX + rx)) / rx;
      const ny = (py - (b.minY + ry)) / ry;
      const r = Math.hypot(nx, ny); // 1 = exactly on the ellipse outline
      if (filled && r <= 1) return true;
      return Math.abs(r - 1) * Math.min(rx, ry) <= tol;
    }
    default: {
      const pts = drawnPoints(el).map(([x, y]): Point => [el.x + x, el.y + y]);
      // A closed, filled line is hit anywhere inside.
      if (filled && el.type === 'line' && isClosed(el.points) && pointInPolygon(p, pts)) return true;
      if (pts.length === 1) return Math.hypot(px - pts[0][0], py - pts[0][1]) <= tol;
      for (let i = 1; i < pts.length; i++) {
        if (distanceToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
      }
      return false;
    }
  }
}

/**
 * Topmost element under the point (last drawn = on top). Clicking a shape's
 * label selects the shape itself, so labels are never returned.
 */
export function getElementAt(
  elements: readonly WhiteboardElement[],
  p: Point,
  tolerance: number,
): WhiteboardElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type === 'text' && el.containerId) {
      if (hitTest(el, p, tolerance)) {
        const container = elements.find((c) => c.id === el.containerId);
        if (container) return container;
      }
      continue;
    }
    if (hitTest(el, p, tolerance)) return el;
  }
  return null;
}

/** Topmost shape an arrow end dropped at `p` should attach to (inside or near the shape). */
export function getBindableShapeAt(
  elements: readonly WhiteboardElement[],
  p: Point,
  tolerance: number,
  excludeId?: string,
): ShapeElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (!isShape(el) || el.id === excludeId) continue;
    const local = rotatePoint(p, elementCenter(el), -angleOf(el));
    if (boundsContainPoint(expandBounds(unrotatedBounds(el), tolerance), local)) return el;
  }
  return null;
}

/**
 * Where a ray from the shape's center in direction `toward` leaves the shape outline,
 * pushed `gap` further out. Used to end arrows just outside the shape they attach to.
 */
export function pointOnOutline(shape: ShapeElement, toward: Point, gap: number): Point {
  const [cx, cy] = shapeCenter(shape);
  const len = Math.hypot(toward[0] - cx, toward[1] - cy);
  if (len < 1e-6) return [cx, cy];
  const ux = (toward[0] - cx) / len;
  const uy = (toward[1] - cy) / len;
  // Measure the distance to the outline in the shape's own (unrotated) frame.
  const [dx, dy] = rotatePoint([ux, uy], [0, 0], -angleOf(shape));
  const hw = shape.width / 2;
  const hh = shape.height / 2;
  let t: number; // distance from center to the outline along (dx, dy)
  if (hw < 1e-6 || hh < 1e-6) {
    t = 0;
  } else if (shape.type === 'ellipse') {
    t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
  } else if (shape.type === 'diamond') {
    t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  } else {
    t = Math.min(
      Math.abs(dx) > 1e-9 ? hw / Math.abs(dx) : Infinity,
      Math.abs(dy) > 1e-9 ? hh / Math.abs(dy) : Infinity,
    );
  }
  return [cx + ux * (t + gap), cy + uy * (t + gap)];
}

// ---------- Selection handles & resizing ----------

export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Handle positions of box `b`, turned by `angle` around its center. */
export function getHandlePoints(b: Bounds, angle = 0): Record<Handle, Point> {
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const points: Record<Handle, Point> = {
    nw: [b.minX, b.minY],
    n: [cx, b.minY],
    ne: [b.maxX, b.minY],
    e: [b.maxX, cy],
    se: [b.maxX, b.maxY],
    s: [cx, b.maxY],
    sw: [b.minX, b.maxY],
    w: [b.minX, cy],
  };
  if (angle) for (const h of HANDLES) points[h] = rotatePoint(points[h], [cx, cy], angle);
  return points;
}

/** Screen pixels between the top edge of the selection and the rotation handle. */
export const ROTATION_HANDLE_OFFSET = 22;

/** Position of the rotation handle for the (screen) selection box `b`. */
export function getRotationHandlePoint(b: Bounds, angle = 0): Point {
  const c: Point = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  return rotatePoint([c[0], b.minY - ROTATION_HANDLE_OFFSET], c, angle);
}

/**
 * The box the selection handles are drawn on, in world units, and its rotation.
 * A single rotated shape/text/image gets a box turned with it; anything else an upright box.
 */
export interface SelectionFrame {
  box: Bounds;
  angle: number;
}

export function getSelectionFrame(selected: readonly WhiteboardElement[]): SelectionFrame | null {
  if (selected.length === 1 && !isLinear(selected[0]) && angleOf(selected[0])) {
    return { box: unrotatedBounds(selected[0]), angle: angleOf(selected[0]) };
  }
  const box = getCommonBounds(selected);
  return box ? { box, angle: 0 } : null;
}

/** Is the screen point on the rotation handle of `frame`? */
export function isOnRotationHandle(screenPoint: Point, frame: SelectionFrame, v: Viewport): boolean {
  const [hx, hy] = getRotationHandlePoint(selectionScreenBounds(frame.box, v), frame.angle);
  return Math.hypot(screenPoint[0] - hx, screenPoint[1] - hy) <= HANDLE_SIZE / 2 + 4;
}

/**
 * Resize a single rotated element by dragging `handle` by (dx, dy) world units:
 * the drag is measured in the element's own frame and the opposite side stays put.
 */
export function resizeRotated<T extends WhiteboardElement & { width: number; height: number }>(
  el: T,
  handle: Handle,
  dx: number,
  dy: number,
  keepAspect: boolean,
): { x: number; y: number; width: number; height: number } {
  const angle = angleOf(el);
  const start = unrotatedBounds(el);
  const center = elementCenter(el);
  const [ldx, ldy] = rotatePoint([dx, dy], [0, 0], -angle);
  const t = resizeBounds(start, handle, ldx, ldy, keepAspect);
  const width = Math.max(1, Math.abs(t.maxX - t.minX));
  const height = Math.max(1, Math.abs(t.maxY - t.minY));
  // New center in the local frame, then turned back into world coordinates.
  const local: Point = [(t.minX + t.maxX) / 2, (t.minY + t.maxY) / 2];
  const [wx, wy] = rotatePoint(local, center, angle);
  return { x: wx - width / 2, y: wy - height / 2, width, height };
}

/** Selection outline in screen space (world bounds + padding). */
export function selectionScreenBounds(world: Bounds, v: Viewport): Bounds {
  const [x1, y1] = worldToScreen([world.minX, world.minY], v);
  const [x2, y2] = worldToScreen([world.maxX, world.maxY], v);
  return expandBounds({ minX: x1, minY: y1, maxX: x2, maxY: y2 }, SELECTION_PADDING);
}

/** Which resize handle (if any) is under the screen point. */
export function getHandleAt(screenPoint: Point, world: Bounds, v: Viewport, angle = 0): Handle | null {
  const points = getHandlePoints(selectionScreenBounds(world, v), angle);
  const reach = HANDLE_SIZE / 2 + 3;
  for (const h of HANDLES) {
    const [hx, hy] = points[h];
    if (Math.abs(screenPoint[0] - hx) <= reach && Math.abs(screenPoint[1] - hy) <= reach) return h;
  }
  return null;
}

/** Which end (0 = start, 1 = end) of a line/arrow is under the screen point. */
export function getEndpointAt(screenPoint: Point, el: LinearElement, v: Viewport): 0 | 1 | null {
  const pts = absolutePoints(el);
  const ends: [0 | 1, Point][] = [
    [1, pts[pts.length - 1]],
    [0, pts[0]],
  ];
  for (const [which, p] of ends) {
    const [sx, sy] = worldToScreen(p, v);
    if (Math.hypot(screenPoint[0] - sx, screenPoint[1] - sy) <= HANDLE_SIZE) return which;
  }
  return null;
}

/**
 * Move the dragged edges of `start` by (dx, dy). The result can be "inverted"
 * (minX > maxX) when the user drags past the opposite edge: that means a flip.
 */
export function resizeBounds(
  start: Bounds,
  handle: Handle,
  dx: number,
  dy: number,
  keepAspect: boolean,
): Bounds {
  let { minX, minY, maxX, maxY } = start;
  if (handle.includes('w')) minX += dx;
  if (handle.includes('e')) maxX += dx;
  if (handle.includes('n')) minY += dy;
  if (handle.includes('s')) maxY += dy;

  const w0 = start.maxX - start.minX;
  const h0 = start.maxY - start.minY;
  if (keepAspect && handle.length === 2 && w0 > 0 && h0 > 0) {
    const sx = (maxX - minX) / w0;
    const sy = (maxY - minY) / h0;
    const s = Math.max(Math.abs(sx), Math.abs(sy));
    const w = w0 * s * (Math.sign(sx) || 1);
    const h = h0 * s * (Math.sign(sy) || 1);
    if (handle.includes('w')) minX = maxX - w;
    else maxX = minX + w;
    if (handle.includes('n')) minY = maxY - h;
    else maxY = minY + h;
  }
  return { minX, minY, maxX, maxY };
}

/** Scale/move elements so that box `from` maps onto box `to`. */
export function mapElementsToBounds(
  elements: readonly WhiteboardElement[],
  from: Bounds,
  to: Bounds,
): WhiteboardElement[] {
  const fw = from.maxX - from.minX;
  const fh = from.maxY - from.minY;
  const sx = fw === 0 ? 1 : (to.maxX - to.minX) / fw;
  const sy = fh === 0 ? 1 : (to.maxY - to.minY) / fh;
  const mapX = (x: number) => (fw === 0 ? x + (to.minX - from.minX) : to.minX + (x - from.minX) * sx);
  const mapY = (y: number) => (fh === 0 ? y + (to.minY - from.minY) : to.minY + (y - from.minY) * sy);

  return elements.map((el): WhiteboardElement => {
    if (angleOf(el) && !isLinear(el)) {
      // Rotated elements: move the center and scale the size. Exact for proportional
      // resizing; stretching a rotated element along one axis is an approximation.
      const [cx, cy] = elementCenter(el);
      const ncx = mapX(cx);
      const ncy = mapY(cy);
      if (el.type === 'text') {
        if (el.containerId) return el;
        const fontSize = Math.max(4, el.fontSize * Math.abs(sy || 1));
        const size = measureText(el.text, fontSize, el.sketchy);
        return { ...el, x: ncx - size.width / 2, y: ncy - size.height / 2, fontSize, ...size };
      }
      const w = el.width * Math.abs(sx);
      const h = el.height * Math.abs(sy);
      return { ...el, x: ncx - w / 2, y: ncy - h / 2, width: w, height: h };
    }
    if (isLinear(el)) {
      const abs = el.points.map(([px, py]): Point => [mapX(el.x + px), mapY(el.y + py)]);
      const [ox, oy] = abs[0];
      return { ...el, x: ox, y: oy, points: abs.map(([ax, ay]): Point => [ax - ox, ay - oy]) };
    }
    const x1 = mapX(el.x);
    const x2 = mapX(el.x + el.width);
    const y1 = mapY(el.y);
    const y2 = mapY(el.y + el.height);
    if (el.type === 'text') {
      if (el.containerId) return el; // labels are laid out by their shape
      const fontSize = Math.max(4, el.fontSize * Math.abs(sy || 1));
      const size = measureText(el.text, fontSize, el.sketchy);
      return { ...el, x: Math.min(x1, x2), y: Math.min(y1, y2), fontSize, ...size };
    }
    return {
      ...el,
      x: Math.min(x1, x2),
      y: Math.min(y1, y2),
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
    };
  });
}

/** Angle in [0, 2π), with values within a hair of a full turn rounded to 0. */
export function normalizeAngle(a: number): number {
  const full = Math.PI * 2;
  const n = ((a % full) + full) % full;
  return n < 1e-9 || full - n < 1e-9 ? 0 : n;
}

/** Turn an element by `delta` radians around `center` (lines get their points turned instead). */
export function rotateElement(el: WhiteboardElement, center: Point, delta: number): WhiteboardElement {
  if (isLinear(el)) {
    const abs = absolutePoints(el).map((p) => rotatePoint(p, center, delta));
    const [ox, oy] = abs[0];
    return { ...el, x: ox, y: oy, points: abs.map(([x, y]): Point => [x - ox, y - oy]) };
  }
  const c = elementCenter(el);
  const [nx, ny] = rotatePoint(c, center, delta);
  const next: WhiteboardElement = { ...el, x: el.x + nx - c[0], y: el.y + ny - c[1] };
  const angle = normalizeAngle(angleOf(el) + delta);
  if (angle) next.angle = angle;
  else delete next.angle;
  return next;
}

export function translateElement<T extends WhiteboardElement>(el: T, dx: number, dy: number): T {
  return { ...el, x: el.x + dx, y: el.y + dy };
}

/** Snap a vector to the nearest 45° direction (used with Shift for lines). */
export function snapAngle(dx: number, dy: number): Point {
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const len = Math.hypot(dx, dy);
  return [Math.cos(angle) * len, Math.sin(angle) * len];
}
