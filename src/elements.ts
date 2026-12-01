// Creating and copying elements.

import { measureText } from './text';
import type { ElementType, Point, Style, TextElement, WhiteboardElement } from './types';

export function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 31) + 1;
}

/** A new zero-size element at world point `at`, styled with `style`. */
export function createElement(
  type: Exclude<ElementType, 'text'>,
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
  };
  if (type === 'rectangle' || type === 'ellipse') {
    return { ...base, type, width: 0, height: 0 };
  }
  return { ...base, type, points: [[0, 0]] };
}

export function createTextElement(
  id: string,
  text: string,
  at: Point,
  fontSize: number,
  color: string,
  sketchy: boolean,
): TextElement {
  return {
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
    ...measureText(text, fontSize, sketchy),
  };
}

/** Copies with new ids, shifted by `offset` world units. */
export function duplicateElements(
  elements: readonly WhiteboardElement[],
  offset: number,
): WhiteboardElement[] {
  return elements.map((el) => ({ ...el, id: newId(), x: el.x + offset, y: el.y + offset }));
}

/** Apply a style change to an element, keeping only fields that make sense for its type. */
export function applyStyle(el: WhiteboardElement, patch: Partial<Style>): WhiteboardElement {
  const next: WhiteboardElement = { ...el };
  if (patch.strokeColor !== undefined) next.strokeColor = patch.strokeColor;
  if (patch.strokeWidth !== undefined && next.type !== 'text') next.strokeWidth = patch.strokeWidth;
  if (patch.fillColor !== undefined && (next.type === 'rectangle' || next.type === 'ellipse')) {
    next.fillColor = patch.fillColor;
  }
  if (patch.sketchy !== undefined) next.sketchy = patch.sketchy;
  if (next.type === 'text') {
    if (patch.fontSize !== undefined) next.fontSize = patch.fontSize;
    if (patch.fontSize !== undefined || patch.sketchy !== undefined) {
      Object.assign(next, measureText(next.text, next.fontSize, next.sketchy));
    }
  }
  return next;
}
