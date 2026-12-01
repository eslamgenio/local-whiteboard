// Scene-wide rules that keep related elements consistent:
// - a shape's label is wrapped, centered inside it and drawn right after it;
// - arrow/line ends attached to shapes follow those shapes.
// `normalizeScene` runs on every change (see store.ts), so the rest of the
// code can simply move shapes around and everything attached follows.

import { absolutePoints, isConnector, isShape, pointOnOutline, shapeCenter } from './geometry';
import { measureText, wrapText } from './text';
import type { LinearElement, Point, ShapeElement, TextElement, WhiteboardElement } from './types';
import { newId } from './elements';

/** Space between a label and its shape's edge (world units). */
export const LABEL_PADDING = 8;
/** Space between an attached arrow end and the shape outline (world units). */
export const BINDING_GAP = 5;

/** Fraction of the shape's width/height usable for text (the largest centered box that fits). */
function innerFactor(shape: ShapeElement): number {
  if (shape.type === 'ellipse') return Math.SQRT1_2;
  if (shape.type === 'diamond') return 0.5;
  return 1;
}

/** Maximum label width (world units) for a shape. */
export function labelMaxWidth(shape: ShapeElement, fontSize: number): number {
  return Math.max(fontSize, shape.width * innerFactor(shape) - LABEL_PADDING * 2);
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01;

/** Wrap and center a label inside its shape, growing the shape if the text is too tall. */
export function layoutLabel(
  label: TextElement,
  shape: ShapeElement,
): { label: TextElement; shape: ShapeElement } {
  const source = label.originalText ?? label.text;
  const wrapped = wrapText(source, label.fontSize, label.sketchy, labelMaxWidth(shape, label.fontSize));
  const size = measureText(wrapped, label.fontSize, label.sketchy);

  const neededHeight = (size.height + LABEL_PADDING * 2) / innerFactor(shape);
  const nextShape = shape.height + 0.01 < neededHeight ? { ...shape, height: neededHeight } : shape;

  const [cx, cy] = shapeCenter(nextShape);
  const x = cx - size.width / 2;
  const y = cy - size.height / 2;
  const angle = nextShape.angle ?? 0; // labels turn with their shape
  const unchanged =
    label.text === wrapped &&
    label.originalText === source &&
    label.textAlign === 'center' &&
    (label.angle ?? 0) === angle &&
    same(label.x, x) &&
    same(label.y, y) &&
    same(label.width, size.width) &&
    same(label.height, size.height);
  if (unchanged) return { label, shape: nextShape };
  const nextLabel: TextElement = {
    ...label,
    text: wrapped,
    originalText: source,
    textAlign: 'center',
    x,
    y,
    ...size,
  };
  if (angle) nextLabel.angle = angle;
  else delete nextLabel.angle;
  return { label: nextLabel, shape: nextShape };
}

/** Re-aim the attached ends of a line/arrow at the shapes they are bound to. */
export function routeConnector(el: LinearElement, shapes: Map<string, ShapeElement>): LinearElement {
  let next = el;
  const start = el.startBinding ? shapes.get(el.startBinding.elementId) : undefined;
  const end = el.endBinding ? shapes.get(el.endBinding.elementId) : undefined;

  // Forget bindings to shapes that no longer exist.
  if (el.startBinding && !start) next = { ...next, startBinding: undefined };
  if (el.endBinding && !end) next = { ...next, endBinding: undefined };

  const pts = absolutePoints(next);
  const n = pts.length;
  if (n < 2 || (!start && !end) || (start && end && start.id === end.id)) return clean(next, el);

  // Each attached end aims along the line toward its neighbour (or the other shape's center).
  const towardStart = n > 2 ? pts[1] : end ? shapeCenter(end) : pts[n - 1];
  const towardEnd = n > 2 ? pts[n - 2] : start ? shapeCenter(start) : pts[0];
  const newStart: Point = start ? pointOnOutline(start, towardStart, BINDING_GAP) : pts[0];
  const newEnd: Point = end ? pointOnOutline(end, towardEnd, BINDING_GAP) : pts[n - 1];

  if (
    same(newStart[0], pts[0][0]) &&
    same(newStart[1], pts[0][1]) &&
    same(newEnd[0], pts[n - 1][0]) &&
    same(newEnd[1], pts[n - 1][1])
  ) {
    return clean(next, el);
  }
  const abs: Point[] = [newStart, ...pts.slice(1, n - 1), newEnd];
  return {
    ...next,
    x: newStart[0],
    y: newStart[1],
    points: abs.map(([x, y]): Point => [x - newStart[0], y - newStart[1]]),
  };
}

/** Drop `undefined` binding keys so files stay tidy; keep the original object if nothing changed. */
function clean(next: LinearElement, original: LinearElement): LinearElement {
  if (next === original) return original;
  const copy = { ...next };
  if (!copy.startBinding) delete copy.startBinding;
  if (!copy.endBinding) delete copy.endBinding;
  return copy;
}

/**
 * Apply the scene rules. Returns the same array (same reference) when nothing
 * needed to change, which keeps undo history free of no-op steps.
 */
export function normalizeScene(elements: readonly WhiteboardElement[]): readonly WhiteboardElement[] {
  const byId = new Map(elements.map((el) => [el.id, el]));
  const result: WhiteboardElement[] = [];

  for (const el of elements) {
    if (el.type === 'text' && el.containerId !== undefined) continue; // placed with its shape below
    if (!isShape(el) || !el.boundTextId) {
      result.push(el);
      continue;
    }
    const label = byId.get(el.boundTextId);
    if (!label || label.type !== 'text' || label.containerId !== el.id) {
      const withoutLabel = { ...el };
      delete withoutLabel.boundTextId;
      result.push(withoutLabel);
      continue;
    }
    const laidOut = layoutLabel(label, el);
    result.push(laidOut.shape, laidOut.label); // label right after its shape, so it is drawn on top
  }

  const shapes = new Map<string, ShapeElement>();
  for (const el of result) if (isShape(el)) shapes.set(el.id, el);
  for (let i = 0; i < result.length; i++) {
    const el = result[i];
    if (isConnector(el) && (el.startBinding || el.endBinding)) result[i] = routeConnector(el, shapes);
  }

  const unchanged = result.length === elements.length && result.every((el, i) => el === elements[i]);
  return unchanged ? elements : result;
}

// ---------- Selection helpers ----------

/** The given ids plus the labels of any selected shapes. */
export function withLabels(elements: readonly WhiteboardElement[], ids: readonly string[]): Set<string> {
  const set = new Set(ids);
  for (const el of elements) {
    if (set.has(el.id) && isShape(el) && el.boundTextId) set.add(el.boundTextId);
  }
  return set;
}

/**
 * Copies with new ids, shifted by `offset`. Links between copied elements
 * (labels, arrow bindings) are kept; links to elements outside the set are dropped.
 */
export function cloneElements(elements: readonly WhiteboardElement[], offset: Point): WhiteboardElement[] {
  const ids = new Map(elements.map((el) => [el.id, newId()]));
  const groups = new Map<string, string>(); // old group id -> new group id, so copies form their own groups
  return elements.map((el): WhiteboardElement => {
    const copy: WhiteboardElement = { ...el, id: ids.get(el.id)!, x: el.x + offset[0], y: el.y + offset[1] };
    if (copy.type === 'text' && copy.containerId !== undefined) {
      const mapped = ids.get(copy.containerId);
      if (mapped) copy.containerId = mapped;
      else {
        delete copy.containerId;
        delete copy.originalText;
        copy.textAlign = 'left';
      }
    }
    if (isShape(copy) && copy.boundTextId !== undefined) {
      const mapped = ids.get(copy.boundTextId);
      if (mapped) copy.boundTextId = mapped;
      else delete copy.boundTextId;
    }
    if (copy.groupIds?.length) {
      copy.groupIds = copy.groupIds.map((g) => {
        if (!groups.has(g)) groups.set(g, newId());
        return groups.get(g)!;
      });
    }
    if (isConnector(copy)) {
      for (const key of ['startBinding', 'endBinding'] as const) {
        const binding = copy[key];
        if (!binding) continue;
        const mapped = ids.get(binding.elementId);
        if (mapped) copy[key] = { elementId: mapped };
        else delete copy[key];
      }
    }
    return copy;
  });
}

// ---------- Layer order ----------
// Labels are taken out first and put back by normalizeScene right after their shapes.

function split(elements: readonly WhiteboardElement[]) {
  const labels = elements.filter((el) => el.type === 'text' && el.containerId !== undefined);
  const others = elements.filter((el) => !(el.type === 'text' && el.containerId !== undefined));
  return { labels, others };
}

export type LayerMove = 'front' | 'back' | 'forward' | 'backward';

export function reorder(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
  move: LayerMove,
): readonly WhiteboardElement[] {
  const selected = new Set(ids);
  const { labels, others } = split(elements);
  let order: WhiteboardElement[];
  if (move === 'front') {
    order = [...others.filter((el) => !selected.has(el.id)), ...others.filter((el) => selected.has(el.id))];
  } else if (move === 'back') {
    order = [...others.filter((el) => selected.has(el.id)), ...others.filter((el) => !selected.has(el.id))];
  } else {
    order = [...others];
    if (move === 'forward') {
      for (let i = order.length - 2; i >= 0; i--) {
        if (selected.has(order[i].id) && !selected.has(order[i + 1].id)) {
          [order[i], order[i + 1]] = [order[i + 1], order[i]];
        }
      }
    } else {
      for (let i = 1; i < order.length; i++) {
        if (selected.has(order[i].id) && !selected.has(order[i - 1].id)) {
          [order[i], order[i - 1]] = [order[i - 1], order[i]];
        }
      }
    }
  }
  return normalizeScene([...order, ...labels]);
}
