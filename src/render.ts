// Drawing the board onto a <canvas>. The whole scene is redrawn each frame.

import rough from 'roughjs';
import {
  HANDLE_SIZE,
  HANDLES,
  absolutePoints,
  boundsIntersect,
  expandBounds,
  getCommonBounds,
  getElementBounds,
  getHandlePoints,
  isConnector,
  screenToWorld,
  selectionScreenBounds,
  worldToScreen,
} from './geometry';
import { GRID_SIZE } from './arrange';
import { LINE_HEIGHT, fontString } from './text';
import type { Bounds, Point, Viewport, WhiteboardElement } from './types';

type RoughGenerator = ReturnType<typeof rough.generator>;
export type Drawable = ReturnType<RoughGenerator['rectangle']>;
type RoughOptions = NonNullable<Parameters<RoughGenerator['rectangle']>[4]>;
type RoughCanvas = ReturnType<typeof rough.canvas>;

export const generator: RoughGenerator = rough.generator();
export const SELECTION_COLOR = '#4a6cf7';
export const BACKGROUND = '#ffffff';

function roughOptions(el: WhiteboardElement, withFill: boolean): RoughOptions {
  const filled = withFill && el.fillColor !== 'transparent';
  return {
    seed: el.seed,
    stroke: el.strokeColor,
    strokeWidth: el.strokeWidth,
    fill: filled ? el.fillColor : undefined,
    fillStyle: el.sketchy ? 'hachure' : 'solid',
    hachureGap: el.strokeWidth * 3 + 4,
    fillWeight: Math.max(0.5, el.strokeWidth / 2),
    roughness: el.sketchy ? 1 : 0,
    bowing: el.sketchy ? 1 : 0,
    disableMultiStroke: !el.sketchy,
    preserveVertices: !el.sketchy,
  };
}

/** The three points of an arrowhead ("V" shape) at the end of `points`. */
export function arrowheadPoints(points: Point[], strokeWidth: number): Point[] | null {
  const n = points.length;
  if (n < 2) return null;
  const [x2, y2] = points[n - 1];
  const [x1, y1] = points[n - 2];
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return null;
  const size = Math.min(16 + strokeWidth * 2, len * 0.5);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const spread = Math.PI / 7;
  return [
    [x2 - size * Math.cos(angle - spread), y2 - size * Math.sin(angle - spread)],
    [x2, y2],
    [x2 - size * Math.cos(angle + spread), y2 - size * Math.sin(angle + spread)],
  ];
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
      result = [generator.rectangle(0, 0, el.width, el.height, roughOptions(el, true))];
      break;
    case 'diamond': {
      const { width: w, height: h } = el;
      const corners: Point[] = [
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ];
      result = [generator.polygon(corners, roughOptions(el, true))];
      break;
    }
    case 'ellipse':
      result = [generator.ellipse(el.width / 2, el.height / 2, el.width, el.height, roughOptions(el, true))];
      break;
    case 'line':
      result = [generator.linearPath(el.points, roughOptions(el, false))];
      break;
    case 'arrow': {
      result = [generator.linearPath(el.points, roughOptions(el, false))];
      const head = arrowheadPoints(el.points, el.strokeWidth);
      if (head) result.push(generator.linearPath(head, roughOptions(el, false)));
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

export function drawElement(ctx: CanvasRenderingContext2D, rc: RoughCanvas, el: WhiteboardElement): void {
  ctx.save();
  ctx.translate(el.x, el.y);
  switch (el.type) {
    case 'text': {
      ctx.font = fontString(el.fontSize, el.sketchy);
      ctx.fillStyle = el.strokeColor;
      ctx.textBaseline = 'top';
      const centered = el.textAlign === 'center';
      ctx.textAlign = centered ? 'center' : 'left';
      const x = centered ? el.width / 2 : 0;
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
    drawElement(ctx, rc, el);
  }

  // Screen space: selection UI should stay the same size at any zoom.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (opts.bindingHighlightId) {
    const target = elements.find((el) => el.id === opts.bindingHighlightId);
    if (target) {
      const b = selectionScreenBounds(getElementBounds(target), v);
      ctx.strokeStyle = 'rgba(74, 108, 247, 0.45)';
      ctx.lineWidth = 4;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.roundRect(b.minX - 2, b.minY - 2, b.maxX - b.minX + 4, b.maxY - b.minY + 4, 6);
      ctx.stroke();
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

function drawSelection(ctx: CanvasRenderingContext2D, selected: WhiteboardElement[], v: Viewport): void {
  ctx.strokeStyle = SELECTION_COLOR;
  ctx.lineWidth = 1;

  // A single line/arrow gets round handles on its two ends instead of a box.
  const only = selected.length === 1 ? selected[0] : null;
  if (only && isConnector(only)) {
    const pts = absolutePoints(only);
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
      const b = selectionScreenBounds(getElementBounds(el), v);
      ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    }
  }

  const group = getCommonBounds(selected);
  if (!group) return;
  const b = selectionScreenBounds(group, v);
  ctx.setLineDash([]);
  ctx.strokeRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);

  const points = getHandlePoints(b);
  ctx.fillStyle = '#ffffff';
  for (const h of HANDLES) {
    const [x, y] = points[h];
    ctx.beginPath();
    ctx.rect(x - HANDLE_SIZE / 2, y - HANDLE_SIZE / 2, HANDLE_SIZE, HANDLE_SIZE);
    ctx.fill();
    ctx.stroke();
  }
}
