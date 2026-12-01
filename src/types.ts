// Core data model. The whole board is plain JSON built from these types,
// which keeps undo/redo, autosave, file save and export simple.

/** A 2D point as [x, y]. */
export type Point = [number, number];

export type Tool = 'select' | 'hand' | 'rectangle' | 'ellipse' | 'line' | 'arrow' | 'freedraw' | 'text';

/** Style applied to newly created elements (and to the selection when changed). */
export interface Style {
  strokeColor: string;
  /** A CSS color, or 'transparent' for no fill. */
  fillColor: string;
  strokeWidth: number;
  /** true = hand-drawn (rough.js) look, false = clean geometric look. */
  sketchy: boolean;
  fontSize: number;
}

interface BaseElement {
  id: string;
  /** World position. For shapes/text: top-left corner. For linear elements: origin of `points`. */
  x: number;
  y: number;
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  sketchy: boolean;
  /** Random seed so the hand-drawn look stays stable between redraws. */
  seed: number;
}

export interface ShapeElement extends BaseElement {
  type: 'rectangle' | 'ellipse';
  width: number;
  height: number;
}

export interface LinearElement extends BaseElement {
  type: 'line' | 'arrow' | 'freedraw';
  /** Points relative to (x, y). The first point is always [0, 0]. */
  points: Point[];
}

export interface TextElement extends BaseElement {
  type: 'text';
  text: string;
  fontSize: number;
  /** Measured size of the text block, cached for hit-testing and selection. */
  width: number;
  height: number;
}

export type WhiteboardElement = ShapeElement | LinearElement | TextElement;
export type ElementType = WhiteboardElement['type'];

/** Maps world coordinates to screen coordinates: screen = world * zoom + offset. */
export interface Viewport {
  offsetX: number;
  offsetY: number;
  zoom: number;
}

/** Axis-aligned box. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

/** State of the on-canvas text editor while the user is typing. */
export interface TextEditing {
  /** Id of the element being edited, or the id the new element will get. */
  id: string;
  isNew: boolean;
  x: number;
  y: number;
  text: string;
  fontSize: number;
  color: string;
  sketchy: boolean;
}
