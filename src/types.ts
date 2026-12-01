// Core data model. The whole board is plain JSON built from these types,
// which keeps undo/redo, autosave, file save and export simple.

/** A 2D point as [x, y]. */
export type Point = [number, number];

export type Tool =
  'select' | 'hand' | 'rectangle' | 'diamond' | 'ellipse' | 'arrow' | 'line' | 'freedraw' | 'text' | 'eraser';

export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
/** How a shape's background is painted in the Sketchy look (the Clean look always fills solid). */
export type FillStyle = 'hachure' | 'cross-hatch' | 'zigzag' | 'solid';
/** Line end decorations (same names as Excalidraw; its legacy 'dot' is read as 'circle'). */
export type Arrowhead =
  | 'arrow'
  | 'triangle'
  | 'triangle_outline'
  | 'bar'
  | 'circle'
  | 'circle_outline'
  | 'diamond'
  | 'diamond_outline';
export type TextAlign = 'left' | 'center' | 'right';

/** Style applied to newly created elements (and to the selection when changed). */
export interface Style {
  strokeColor: string;
  /** A CSS color, or 'transparent' for no fill. */
  fillColor: string;
  strokeWidth: number;
  /** true = hand-drawn (rough.js) look, false = clean geometric look. */
  sketchy: boolean;
  fontSize: number;
  strokeStyle: StrokeStyle;
  fillStyle: FillStyle;
  /** 0 (invisible) to 100 (opaque). */
  opacity: number;
  /** Rounded corners for rectangles and diamonds. */
  rounded: boolean;
  /** Smooth curve through the points of lines/arrows. */
  curved: boolean;
  startArrowhead: Arrowhead | null;
  endArrowhead: Arrowhead | null;
  textAlign: TextAlign;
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
  /**
   * Groups this element belongs to, innermost first, outermost last (same as Excalidraw).
   * Clicking any member selects every element of its outermost group.
   */
  groupIds?: string[];
  // Optional style fields (added in file version 3). Missing = the default noted.
  /** Default 'solid'. */
  strokeStyle?: StrokeStyle;
  /** Default 'hachure' (only used by the Sketchy look). */
  fillStyle?: FillStyle;
  /** 0–100, default 100. */
  opacity?: number;
  /**
   * Rotation in radians, clockwise, around the center of the element's (unrotated) box.
   * Lines/arrows/freehand never keep an angle: their rotation is applied to their points.
   */
  angle?: number;
}

/** Shapes that can hold a text label and that arrows can attach to. */
export type ShapeType = 'rectangle' | 'diamond' | 'ellipse';

export interface ShapeElement extends BaseElement {
  type: ShapeType;
  width: number;
  height: number;
  /** Id of the text element shown inside this shape, if any. */
  boundTextId?: string;
  /** Rounded corners (rectangles and diamonds). */
  rounded?: boolean;
}

/** An arrow/line end attached to a shape. The end follows the shape when it moves. */
export interface Binding {
  elementId: string;
}

export interface LinearElement extends BaseElement {
  type: 'line' | 'arrow' | 'freedraw';
  /** Points relative to (x, y). The first point is always [0, 0]. */
  points: Point[];
  startBinding?: Binding;
  endBinding?: Binding;
  /** Draw a smooth curve through the points instead of straight segments. */
  curved?: boolean;
  /** Missing = none. */
  startArrowhead?: Arrowhead | null;
  /** Missing = 'arrow' for arrows (older files), none for lines. `null` = explicitly none. */
  endArrowhead?: Arrowhead | null;
}

export interface TextElement extends BaseElement {
  type: 'text';
  /** What is drawn. For text inside a shape this is the word-wrapped version. */
  text: string;
  fontSize: number;
  /** Measured size of the text block, cached for hit-testing and selection. */
  width: number;
  height: number;
  /** Default 'left'. Labels are always centered. */
  textAlign?: TextAlign;
  /** Set when this text is the label of a shape. */
  containerId?: string;
  /** For labels: the text as typed, before wrapping to the shape's width. */
  originalText?: string;
}

/** A picture. Its pixels live in the board's `files` map under `fileId` (like Excalidraw). */
export interface ImageElement extends BaseElement {
  type: 'image';
  width: number;
  height: number;
  fileId: string;
}

/** Image data stored with the board, as a data: URL. */
export interface BinaryFile {
  mimeType: string;
  dataURL: string;
}

/** Image files by id. Ids are content hashes, so the same picture is stored once. */
export type BinaryFiles = Readonly<Record<string, BinaryFile>>;

export type WhiteboardElement = ShapeElement | LinearElement | TextElement | ImageElement;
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
  /** Set when editing the label of a shape. */
  containerId?: string;
  textAlign?: TextAlign;
  /** Rotation of the text being edited (radians). */
  angle?: number;
}

export type Theme = 'light' | 'dark';

export type AlignMode = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom';
