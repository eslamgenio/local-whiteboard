// Drawing the board onto a <canvas>. The whole scene is redrawn each frame.

import rough from 'roughjs';
import { alphaOf, endHead, startHead } from './elements';
import {
  HANDLE_SIZE,
  HANDLES,
  angleOf,
  boundsIntersect,
  curvePath,
  drawnPoints,
  elementCenter,
  expandBounds,
  getElementBounds,
  getHandlePoints,
  getRotationHandlePoint,
  getSelectionFrame,
  isClosed,
  isConnector,
  isLinear,
  rotatedCorners,
  screenToWorld,
  selectionScreenBounds,
  worldToScreen,
} from './geometry';
import { GRID_SIZE } from './arrange';
import { getLoadedImage } from './images';
import { LINE_HEIGHT, fontString } from './text';
import type {
  Arrowhead,
  BinaryFiles,
  Bounds,
  LinearElement,
  Point,
  Viewport,
  WhiteboardElement,
} from './types';

type RoughGenerator = ReturnType<typeof rough.generator>;
export type Drawable = ReturnType<RoughGenerator['rectangle']>;
type RoughOptions = NonNullable<Parameters<RoughGenerator['rectangle']>[4]>;
type RoughCanvas = ReturnType<typeof rough.canvas>;

export const generator: RoughGenerator = rough.generator();
export const SELECTION_COLOR = '#4a6cf7';
export const BACKGROUND = '#ffffff';

/** Dash pattern for dashed/dotted strokes (same proportions as Excalidraw), or undefined. */
export function dashArray(el: WhiteboardElement): number[] | undefined {
  if (el.strokeStyle === 'dashed') return [8, 8 + el.strokeWidth];
  if (el.strokeStyle === 'dotted') return [1.5, 6 + el.strokeWidth];
  return undefined;
}

function roughOptions(el: WhiteboardElement, withFill: boolean, dashed = true): RoughOptions {
  const filled = withFill && el.fillColor !== 'transparent';
  const dash = dashed ? dashArray(el) : undefined;
  return {
    seed: el.seed,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fill: filled ? el.fillColor : undefined,
    // The Clean look always fills solid; the Sketchy look uses the element's fill style.
    fillStyle: el.sketchy ? (el.fillStyle ?? 'hachure') : 'solid',
    hachureGap: el.strokeWidth * 3 + 4,
    fillWeight: Math.max(0.5, el.strokeWidth / 2),
    roughness: el.sketchy ? 1 : 0,
    bowing: el.sketchy ? 1 : 0,
    // A doubled sketchy stroke would blur the dash pattern.
    disableMultiStroke: !el.sketchy || dash !== undefined,
    preserveVertices: !el.sketchy,
    ...(dash ? { strokeLineDash: dash } : {}),
  };
}

/** Corner radius for rounded rectangles/diamonds (like Excalidraw's adaptive radius). */
export function cornerRadius(width: number, height: number): number {
  return Math.min(32, Math.min(width, height) * 0.25);
}

/** SVG path of a rectangle with rounded corners. */
export function roundedRectPath(w: number, h: number): string {
  const r = cornerRadius(w, h);
  return (
    `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} ` +
    `L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`
  );
}

/** SVG path of a diamond with rounded corners. */
export function roundedDiamondPath(w: number, h: number): string {
  const corners: Point[] = [
    [w / 2, 0],
    [w, h / 2],
    [w / 2, h],
    [0, h / 2],
  ];
  const side = Math.hypot(w / 2, h / 2);
  const t = side > 0 ? Math.min(0.4, cornerRadius(w, h) / side) : 0; // fraction of each side cut off
  const lerp = (a: Point, b: Point, f: number): Point => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  let d = '';
  corners.forEach((c, i) => {
    const prev = corners[(i + 3) % 4];
    const next = corners[(i + 1) % 4];
    const a = lerp(c, prev, t);
    const b = lerp(c, next, t);
    d += `${i === 0 ? 'M' : 'L'} ${a[0]} ${a[1]} Q ${c[0]} ${c[1]} ${b[0]} ${b[1]} `;
  });
  return `${d}Z`;
}

/** The three points of a "V" arrowhead at the end of `points` (kept for tests and simple callers). */
export function arrowheadPoints(points: Point[], strokeWidth: number): Point[] | null {
  const tip = headGeometry(points, 'end', strokeWidth);
  if (!tip) return null;
  const { at, dir, size } = tip;
  const spread = Math.PI / 7;
  const wing = (a: number): Point => {
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    return [at[0] - size * ux, at[1] - size * uy];
  };
  const angle = Math.atan2(dir[1], dir[0]);
  return [wing(angle - spread), at, wing(angle + spread)];
}

/**
 * Where an arrowhead goes: the tip point, the unit direction it points to
 * (away from the line) and its size. Null when the line is too short.
 */
function headGeometry(
  points: readonly Point[],
  which: 'start' | 'end',
  strokeWidth: number,
): { at: Point; dir: Point; size: number } | null {
  const n = points.length;
  if (n < 2) return null;
  const pts = which === 'end' ? points : [...points].reverse();
  const at = pts[n - 1];
  // Walk back to the first point at least 1 unit away (curves are finely sampled).
  let i = n - 2;
  while (i > 0 && Math.hypot(at[0] - pts[i][0], at[1] - pts[i][1]) < 1) i--;
  const len = Math.hypot(at[0] - pts[i][0], at[1] - pts[i][1]);
  if (len < 1) return null;
  let total = 0;
  for (let k = 1; k < n; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
  const size = Math.min(16 + strokeWidth * 2, total * 0.5);
  return { at, dir: [(at[0] - pts[i][0]) / len, (at[1] - pts[i][1]) / len], size };
}

/** rough.js shapes for one arrowhead (never dashed). */
function arrowheadDrawables(
  el: LinearElement,
  points: readonly Point[],
  which: 'start' | 'end',
  head: Arrowhead,
): Drawable[] {
  const g = headGeometry(points, which, el.strokeWidth);
  if (!g) return [];
  const { at, dir, size } = g;
  const [ux, uy] = dir;
  const [px, py] = [-uy, ux]; // perpendicular
  const back = (d: number, side: number): Point => [at[0] - ux * d + px * side, at[1] - uy * d + py * side];
  const line = roughOptions(el, false, false);
  const solid = { ...line, fill: el.strokeColor, fillStyle: 'solid' as const };
  const outline = { ...line, fill: BACKGROUND, fillStyle: 'solid' as const };
  const half = size * Math.tan(Math.PI / 7);
  switch (head) {
    case 'arrow':
      return [generator.linearPath([back(size, half), at, back(size, -half)], line)];
    case 'triangle':
    case 'triangle_outline':
      return [
        generator.polygon(
          [at, back(size, half * 0.9), back(size, -half * 0.9)],
          head === 'triangle' ? solid : outline,
        ),
      ];
    case 'bar':
      return [generator.linearPath([back(0, size / 2), back(0, -size / 2)], line)];
    case 'circle':
    case 'circle_outline': {
      const d = Math.max(4, size * 0.6);
      const c = back(d / 2, 0);
      return [generator.circle(c[0], c[1], d, head === 'circle' ? solid : outline)];
    }
    case 'diamond':
    case 'diamond_outline': {
      const len = size * 0.9;
      const w = len * 0.35;
      return [
        generator.polygon(
          [at, back(len / 2, w), back(len, 0), back(len / 2, -w)],
          head === 'diamond' ? solid : outline,
        ),
      ];
    }
  }
}

// Elements are immutable, so a WeakMap keyed by the element object is a safe cache:
// any change creates a new object and therefore a fresh entry.
const drawableCache = new WeakMap<WhiteboardElement, Drawable[]>();

/** rough.js shapes for an element, in coordinates relative to (el.x, el.y). */
export function getDrawables(el: WhiteboardElement): Drawable[] {
  const cached = drawableCache.get(el);
  if (cached) return cached;
  let result: Drawable[] = [];
  switch (el.type) {
    case 'rectangle':
      result = [
        el.rounded
          ? generator.path(roundedRectPath(el.width, el.height), roughOptions(el, true))
          : generator.rectangle(0, 0, el.width, el.height, roughOptions(el, true)),
      ];
      break;
    case 'diamond': {
      const { width: w, height: h } = el;
      const corners: Point[] = [
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ];
      result = [
        el.rounded
          ? generator.path(roundedDiamondPath(w, h), roughOptions(el, true))
          : generator.polygon(corners, roughOptions(el, true)),
      ];
      break;
    }
    case 'ellipse':
      result = [generator.ellipse(el.width / 2, el.height / 2, el.width, el.height, roughOptions(el, true))];
      break;
    case 'line':
    case 'arrow': {
      // A closed line with a background is drawn as a filled area (Excalidraw allows that).
      const fill = el.type === 'line' && el.fillColor !== 'transparent' && isClosed(el.points);
      const opts = roughOptions(el, fill);
      if (el.curved && el.points.length > 2) result = [generator.path(curvePath(el.points), opts)];
      else if (fill) result = [generator.polygon(el.points, opts)];
      else result = [generator.linearPath(el.points, opts)];
      const pts = drawnPoints(el);
      const s = startHead(el);
      const e = endHead(el);
      if (s) result.push(...arrowheadDrawables(el, pts, 'start', s));
      if (e) result.push(...arrowheadDrawables(el, pts, 'end', e));
      break;
    }
    default:
      break;
  }
  drawableCache.set(el, result);
  return result;
}

/**
 * Top of line `i`'s glyph box. Matches how a <textarea> with line-height 1.25
 * lays text out (half of the extra line spacing goes above the text).
 */
export function textLineTop(i: number, fontSize: number): number {
  return i * fontSize * LINE_HEIGHT + (fontSize * (LINE_HEIGHT - 1)) / 2;
}

/** x of a text line's anchor inside the text box, for its alignment. */
export function textAnchorX(width: number, align: string | undefined): number {
  return align === 'center' ? width / 2 : align === 'right' ? width : 0;
}

/** Smooth SVG path through freehand points (quadratic curves via midpoints). */
export function freedrawPath(points: Point[]): string {
  if (points.length === 0) return '';
  const [x0, y0] = points[0];
  if (points.length === 1) return `M ${x0} ${y0} L ${x0 + 0.01} ${y0}`;
  let d = `M ${x0} ${y0}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    d += ` Q ${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  const [lx, ly] = points[points.length - 1];
  return `${d} L ${lx} ${ly}`;
}

/** Light box with a picture icon, drawn while an image loads or when its data is missing. */
function drawImagePlaceholder(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#f1f3f5';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#ced4da';
  ctx.lineWidth = 1;
  ctx.strokeRect(0, 0, w, h);
  const s = Math.min(w, h) * 0.3;
  if (s < 6) return;
  const [cx, cy] = [w / 2, h / 2];
  ctx.beginPath();
  ctx.moveTo(cx - s / 2, cy + s / 3);
  ctx.lineTo(cx - s / 6, cy - s / 6);
  ctx.lineTo(cx + s / 8, cy + s / 8);
  ctx.lineTo(cx + s / 4, cy);
  ctx.lineTo(cx + s / 2, cy + s / 3);
  ctx.stroke();
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  rc: RoughCanvas,
  el: WhiteboardElement,
  files: BinaryFiles = {},
): void {
  ctx.save();
  ctx.globalAlpha = alphaOf(el);
  const angle = angleOf(el);
  if (angle) {
    const [cx, cy] = elementCenter(el);
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.translate(-cx, -cy);
  }
  ctx.translate(el.x, el.y);
  switch (el.type) {
    case 'text': {
      ctx.font = fontString(el.fontSize, el.sketchy);
      ctx.fillStyle = el.strokeColor;
      ctx.textBaseline = 'top';
      ctx.textAlign = el.textAlign ?? 'left';
      const x = textAnchorX(el.width, el.textAlign);
      el.text.split('\n').forEach((line, i) => {
        ctx.fillText(line, x, textLineTop(i, el.fontSize));
      });
      break;
    }
    case 'freedraw': {
      ctx.strokeStyle = el.strokeColor;
      ctx.lineWidth = el.strokeWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(freedrawPath(el.points)));
      break;
    }
    case 'image': {
      const img = getLoadedImage(el.fileId, files[el.fileId]);
      if (img) ctx.drawImage(img, 0, 0, el.width, el.height);
      else drawImagePlaceholder(ctx, el.width, el.height);
      break;
    }
    default:
      for (const d of getDrawables(el)) rc.draw(d);
  }
  ctx.restore();
}

const roughCanvases = new WeakMap<HTMLCanvasElement, RoughCanvas>();
function getRoughCanvas(canvas: HTMLCanvasElement): RoughCanvas {
  let rc = roughCanvases.get(canvas);
  if (!rc) {
    rc = rough.canvas(canvas);
    roughCanvases.set(canvas, rc);
  }
  return rc;
}

export interface RenderOptions {
  viewport: Viewport;
  /** Device pixel ratio (canvas pixels per CSS pixel). */
  dpr: number;
  selectedIds?: readonly string[];
  selectionBox?: Bounds | null;
  /** Shape to highlight because an arrow end would attach to it. */
  bindingHighlightId?: string | null;
  /** Element not to draw (e.g. text currently in the editor). */
  hiddenId?: string | null;
  /** Draw the snapping grid. */
  grid?: boolean;
  background?: string | null;
  /** Image data for image elements. */
  files?: BinaryFiles;
}

export function renderScene(
  canvas: HTMLCanvasElement,
  elements: readonly WhiteboardElement[],
  opts: RenderOptions,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { viewport: v, dpr } = opts;
  const rc = getRoughCanvas(canvas);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // World space: everything after this is drawn in world coordinates.
  ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.offsetX, dpr * v.offsetY);
  const [vx1, vy1] = screenToWorld([0, 0], v);
  const [vx2, vy2] = screenToWorld([canvas.width / dpr, canvas.height / dpr], v);
  const visible = expandBounds({ minX: vx1, minY: vy1, maxX: vx2, maxY: vy2 }, 50);

  if (opts.grid) drawGrid(ctx, visible, v.zoom);

  for (const el of elements) {
    if (el.id === opts.hiddenId) continue;
    if (!boundsIntersect(getElementBounds(el), visible)) continue; // skip off-screen elements
    drawElement(ctx, rc, el, opts.files);
  }

  // Screen space: selection UI should stay the same size at any zoom.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (opts.bindingHighlightId) {
    const target = elements.find((el) => el.id === opts.bindingHighlightId);
    if (target) {
      ctx.strokeStyle = 'rgba(74, 108, 247, 0.45)';
      ctx.lineWidth = 4;
      ctx.setLineDash([]);
      const b = selectionScreenBounds(getElementBounds(target), v);
      if (angleOf(target)) {
        strokePolygon(
          ctx,
          rotatedCorners(target).map((p) => worldToScreen(p, v)),
        );
      } else {
        ctx.beginPath();
        ctx.roundRect(b.minX - 2, b.minY - 2, b.maxX - b.minX + 4, b.maxY - b.minY + 4, 6);
        ctx.stroke();
      }
    }
  }

  const selected = elements.filter((el) => opts.selectedIds?.includes(el.id));
  if (selected.length > 0) drawSelection(ctx, selected, v);

  if (opts.selectionBox) {
    const [x1, y1] = worldToScreen([opts.selectionBox.minX, opts.selectionBox.minY], v);
    const [x2, y2] = worldToScreen([opts.selectionBox.maxX, opts.selectionBox.maxY], v);
    ctx.fillStyle = 'rgba(74, 108, 247, 0.08)';
    ctx.strokeStyle = SELECTION_COLOR;
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
  }
}

function drawGrid(ctx: CanvasRenderingContext2D, visible: Bounds, zoom: number): void {
  // When zoomed far out, draw every 5th line only so the grid doesn't turn into a gray wash.
  const step = GRID_SIZE * zoom < 8 ? GRID_SIZE * 5 : GRID_SIZE;
  ctx.save();
  ctx.lineWidth = 1 / zoom; // 1 screen pixel
  ctx.beginPath();
  for (let x = Math.floor(visible.minX / step) * step; x <= visible.maxX; x += step) {
    ctx.moveTo(x, visible.minY);
    ctx.lineTo(x, visible.maxY);
  }
  for (let y = Math.floor(visible.minY / step) * step; y <= visible.maxY; y += step) {
    ctx.moveTo(visible.minX, y);
    ctx.lineTo(visible.maxX, y);
  }
  ctx.strokeStyle = '#e9ecef';
  ctx.stroke();
  ctx.restore();
}

function strokePolygon(ctx: CanvasRenderingContext2D, pts: Point[]): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.stroke();
}

function drawSelection(ctx: CanvasRenderingContext2D, selected: WhiteboardElement[], v: Viewport): void {
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = 1;

  // A single line/arrow gets round handles on its two ends instead of a box.
  const only = selected.length === 1 ? selected[0] : null;
  if (only && isConnector(only)) {
    const pts = only.points.map(([x, y]): Point => [only.x + x, only.y + y]);
    ctx.setLineDash([4, 4]);
    const b = selectionScreenBounds(getElementBounds(only), v);
    ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffffff';
    for (const p of [pts[0], pts[pts.length - 1]]) {
      const [x, y] = worldToScreen(p, v);
      ctx.beginPath();
      ctx.arc(x, y, HANDLE_SIZE / 2 + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    return;
  }

  if (selected.length > 1) {
    ctx.setLineDash([4, 4]);
    for (const el of selected) {
      if (angleOf(el) && !isLinear(el)) {
        strokePolygon(
          ctx,
          rotatedCorners(el).map((p) => worldToScreen(p, v)),
        );
        continue;
      }
      const b = selectionScreenBounds(getElementBounds(el), v);
      ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    }
  }

  const frame = getSelectionFrame(selected);
  if (!frame) return;
  const b = selectionScreenBounds(frame.box, v);
  const points = getHandlePoints(b, frame.angle);
  ctx.setLineDash([]);
  strokePolygon(ctx, [points.nw, points.ne, points.se, points.sw]);

  // Rotation handle: a small circle above the top edge, joined by a short line.
  const rot = getRotationHandlePoint(b, frame.angle);
  ctx.beginPath();
  ctx.moveTo(points.n[0], points.n[1]);
  ctx.lineTo(rot[0], rot[1]);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(rot[0], rot[1], HANDLE_SIZE / 2 + 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  for (const h of HANDLES) {
    const [x, y] = points[h];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(frame.angle);
    ctx.beginPath();
    ctx.rect(-HANDLE_SIZE / 2, -HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
