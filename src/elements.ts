// Creating and restyling elements.

import { measureText } from './text';
import type {
  Arrowhead,
  ElementType,
  FillStyle,
  ImageElement,
  LinearElement,
  Point,
  StrokeStyle,
  Style,
  TextAlign,
  TextElement,
  WhiteboardElement,
} from './types';

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31) + 1;
}

// ---------- Style values (shared by validation, import and the style panel) ----------

export const STROKE_STYLES: readonly StrokeStyle[] = ['solid', 'dashed', 'dotted'];
export const FILL_STYLES: readonly FillStyle[] = ['hachure', 'cross-hatch', 'zigzag', 'solid'];
export const ARROWHEADS: readonly Arrowhead[] = [
  'arrow',
  'triangle',
  'triangle_outline',
  'bar',
  'circle',
  'circle_outline',
  'diamond',
  'diamond_outline',
];
export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right'];

/** A known arrowhead name, or null. Excalidraw's legacy 'dot' is a filled circle. */
export function toArrowhead(v: unknown): Arrowhead | null {
  if (v === 'dot') return 'circle';
  return ARROWHEADS.includes(v as Arrowhead) ? (v as Arrowhead) : null;
}

/** Arrowhead drawn at the start of a line/arrow. */
export function startHead(el: LinearElement): Arrowhead | null {
  return el.type === 'freedraw' ? null : (el.startArrowhead ?? null);
}

/** Arrowhead drawn at the end. Arrows from older files have no field and get the classic head. */
export function endHead(el: LinearElement): Arrowhead | null {
  if (el.type === 'freedraw') return null;
  if (el.endArrowhead !== undefined) return el.endArrowhead;
  return el.type === 'arrow' ? 'arrow' : null;
}

/** Opacity as 0–1 for drawing. */
export const alphaOf = (el: WhiteboardElement): number =>
  Math.max(0, Math.min(100, el.opacity ?? 100)) / 100;

/** A new zero-size element at world point `at`, styled with `style`. */
export function createElement(
  type: Exclude<ElementType, 'text' | 'image'>,
  at: Point,
  style: Style,
): WhiteboardElement {
  const base = {
    id: newId(),
    x: at[0],
    y: at[1],
    strokeColor: style.strokeColor,
    fillColor: style.fillColor,
    strokeWidth: style.strokeWidth,
    sketchy: style.sketchy,
    seed: newSeed(),
    ...(style.opacity !== 100 ? { opacity: style.opacity } : {}),
  };
  if (type === 'rectangle' || type === 'ellipse' || type === 'diamond') {
    return {
      ...base,
      type,
      width: 0,
      height: 0,
      ...(style.strokeStyle !== 'solid' ? { strokeStyle: style.strokeStyle } : {}),
      ...(style.fillStyle !== 'hachure' ? { fillStyle: style.fillStyle } : {}),
      ...(style.rounded && type !== 'ellipse' ? { rounded: true } : {}),
    };
  }
  if (type === 'freedraw') return { ...base, type, points: [[0, 0]] };
  return {
    ...base,
    type,
    points: [[0, 0]],
    ...(style.strokeStyle !== 'solid' ? { strokeStyle: style.strokeStyle } : {}),
    ...(style.curved ? { curved: true } : {}),
    // Lines start plain; arrows take the arrowheads chosen in the style panel.
    ...(type === 'arrow' ? { startArrowhead: style.startArrowhead, endArrowhead: style.endArrowhead } : {}),
  };
}

export function createTextElement(
  id: string,
  text: string,
  at: Point,
  fontSize: number,
  color: string,
  sketchy: boolean,
  containerId?: string,
): TextElement {
  const el: TextElement = {
    id,
    type: 'text',
    x: at[0],
    y: at[1],
    text,
    fontSize,
    strokeColor: color,
    fillColor: 'transparent',
    strokeWidth: 1,
    sketchy,
    seed: newSeed(),
    textAlign: 'left',
    ...measureText(text, fontSize, sketchy),
  };
  if (containerId) {
    // Position and wrapping are filled in by normalizeScene (scene.ts).
    el.containerId = containerId;
    el.originalText = text;
    el.textAlign = 'center';
  }
  return el;
}

/**
 * Re-measure free text after its content or font changed, keeping the anchor its
 * alignment implies fixed: the left edge, the center or the right edge.
 */
export function remeasureText(el: TextElement): TextElement {
  const size = measureText(el.text, el.fontSize, el.sketchy);
  const align = el.textAlign ?? 'left';
  const x =
    align === 'center'
      ? el.x + (el.width - size.width) / 2
      : align === 'right'
        ? el.x + el.width - size.width
        : el.x;
  return { ...el, x, ...size };
}

const isShapeType = (t: ElementType) => t === 'rectangle' || t === 'ellipse' || t === 'diamond';

/** Apply a style change to an element, keeping only fields that make sense for its type. */
export function applyStyle(el: WhiteboardElement, patch: Partial<Style>): WhiteboardElement {
  const next: WhiteboardElement = { ...el };
  if (patch.strokeColor !== undefined) next.strokeColor = patch.strokeColor;
  if (patch.strokeWidth !== undefined && next.type !== 'text') next.strokeWidth = patch.strokeWidth;
  if (patch.fillColor !== undefined && isShapeType(next.type)) next.fillColor = patch.fillColor;
  if (patch.sketchy !== undefined) next.sketchy = patch.sketchy;
  if (patch.opacity !== undefined) {
    if (patch.opacity >= 100) delete next.opacity;
    else next.opacity = Math.max(0, patch.opacity);
  }
  if (patch.strokeStyle !== undefined && next.type !== 'text' && next.type !== 'freedraw') {
    if (patch.strokeStyle === 'solid') delete next.strokeStyle;
    else next.strokeStyle = patch.strokeStyle;
  }
  if (patch.fillStyle !== undefined && isShapeType(next.type)) {
    if (patch.fillStyle === 'hachure') delete next.fillStyle;
    else next.fillStyle = patch.fillStyle;
  }
  if (patch.rounded !== undefined && (next.type === 'rectangle' || next.type === 'diamond')) {
    if (patch.rounded) next.rounded = true;
    else delete next.rounded;
  }
  if (next.type === 'line' || next.type === 'arrow') {
    if (patch.curved !== undefined) {
      if (patch.curved) next.curved = true;
      else delete next.curved;
    }
    if (patch.startArrowhead !== undefined) next.startArrowhead = patch.startArrowhead;
    if (patch.endArrowhead !== undefined) next.endArrowhead = patch.endArrowhead;
  }
  if (next.type === 'text') {
    if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
    if (!next.containerId) {
      if (patch.textAlign !== undefined) next.textAlign = patch.textAlign;
      if (patch.fontSize !== undefined || patch.sketchy !== undefined) return remeasureText(next);
    }
  }
  return next;
}

/** A picture element showing file `fileId`, with its top-left corner at `at`. */
export function createImageElement(fileId: string, at: Point, width: number, height: number): ImageElement {
  return {
    id: newId(),
    type: 'image',
    x: at[0],
    y: at[1],
    width,
    height,
    fileId,
    strokeColor: 'transparent',
    fillColor: 'transparent',
    strokeWidth: 1,
    sketchy: false,
    seed: newSeed(),
  };
}
