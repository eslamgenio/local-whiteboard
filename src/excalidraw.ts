// Import Excalidraw drawings (.excalidraw files and Excalidraw clipboard data).
// Excalidraw's format: https://docs.excalidraw.com/docs/codebase/json-schema

import { FILL_STYLES, STROKE_STYLES, createTextElement, newSeed, toArrowhead } from './elements';
import { bakeRotation, isShape, normalizeAngle } from './geometry';
import { measureText } from './text';
import type {
  Arrowhead,
  BinaryFile,
  Binding,
  FillStyle,
  LinearElement,
  Point,
  StrokeStyle,
  TextAlign,
  WhiteboardElement,
} from './types';

export interface ImportResult {
  elements: WhiteboardElement[];
  /** Picture data of the imported images. */
  files: Record<string, BinaryFile>;
  warnings: string[];
}

type Raw = Record<string, unknown>;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null;
const isPoint = (v: unknown): v is Point => Array.isArray(v) && v.length >= 2 && isNum(v[0]) && isNum(v[1]);

/** Excalidraw font ids that are hand-drawn style: 1 = Virgil, 5 = Excalifont. */
const HAND_DRAWN_FONTS = new Set([1, 5]);

export function isExcalidrawData(data: unknown): boolean {
  return isObj(data) && (data.type === 'excalidraw' || data.type === 'excalidraw/clipboard');
}

function binding(v: unknown): Binding | undefined {
  return isObj(v) && isStr(v.elementId) ? { elementId: v.elementId } : undefined;
}

/** Counts of things that could not be imported exactly, turned into messages at the end. */
class Report {
  private counts = new Map<string, number>();
  add(message: string): void {
    this.counts.set(message, (this.counts.get(message) ?? 0) + 1);
  }
  messages(): string[] {
    return [...this.counts].map(([message, n]) => message.replace('{n}', String(n)));
  }
}

/** Excalidraw's `roundness` (or the older `strokeSharpness`) asks for rounded corners / curves. */
function isRounded(r: Raw): boolean {
  if (r.roundness !== undefined) return isObj(r.roundness);
  return r.strokeSharpness === 'round';
}

/**
 * Convert Excalidraw data. `files` is its (already validated) `files` map with the image data.
 */
export function convertExcalidraw(data: Raw, files: Record<string, BinaryFile> = {}): ImportResult {
  const raw = Array.isArray(data.elements) ? data.elements : [];
  const out: WhiteboardElement[] = [];
  const usedFiles: Record<string, BinaryFile> = {};
  const report = new Report();
  let skipped = 0;
  const skippedTypes = new Set<string>();

  for (const r of raw) {
    if (!isObj(r) || r.isDeleted === true) continue;
    if (!isStr(r.id) || !isNum(r.x) || !isNum(r.y)) {
      skipped++;
      continue;
    }

    const strokeStyle = STROKE_STYLES.includes(r.strokeStyle as StrokeStyle)
      ? (r.strokeStyle as StrokeStyle)
      : 'solid';
    let fillStyle: FillStyle = 'hachure';
    if (FILL_STYLES.includes(r.fillStyle as FillStyle)) fillStyle = r.fillStyle as FillStyle;
    else if (r.fillStyle !== undefined)
      report.add('{n} element(s) with an unknown fill style drawn with hachure');
    const angle = isNum(r.angle) ? normalizeAngle(r.angle) : 0;
    if (isStr(r.link) && r.link.trim() !== '') report.add('{n} link(s) on elements not imported');

    const base = {
      id: r.id,
      x: r.x,
      y: r.y,
      strokeColor: isStr(r.strokeColor) ? r.strokeColor : '#1e1e1e',
      fillColor: isStr(r.backgroundColor) ? r.backgroundColor : 'transparent',
      strokeWidth: isNum(r.strokeWidth) && r.strokeWidth > 0 ? r.strokeWidth : 2,
      sketchy: !isNum(r.roughness) || r.roughness > 0,
      seed: isNum(r.seed) && r.seed > 0 ? Math.floor(r.seed) : newSeed(),
      ...(Array.isArray(r.groupIds) && r.groupIds.length > 0 && r.groupIds.every(isStr)
        ? { groupIds: [...(r.groupIds as string[])] }
        : {}),
      ...(isNum(r.opacity) && r.opacity < 100 ? { opacity: Math.max(0, r.opacity) } : {}),
    };
    const stroke = strokeStyle !== 'solid' ? { strokeStyle } : {};
    const rotation = angle ? { angle } : {};

    switch (r.type) {
      case 'rectangle':
      case 'ellipse':
      case 'diamond': {
        if (!isNum(r.width) || !isNum(r.height)) {
          skipped++;
          break;
        }
        const label = Array.isArray(r.boundElements)
          ? r.boundElements.find((b): b is Raw => isObj(b) && b.type === 'text' && isStr(b.id))
          : undefined;
        out.push({
          ...base,
          ...stroke,
          ...rotation,
          ...(fillStyle !== 'hachure' ? { fillStyle } : {}),
          type: r.type,
          width: Math.abs(r.width),
          height: Math.abs(r.height),
          ...(label ? { boundTextId: label.id as string } : {}),
          ...(r.type !== 'ellipse' && isRounded(r) ? { rounded: true } : {}),
        });
        break;
      }
      case 'arrow':
      case 'line':
      case 'freedraw': {
        if (!Array.isArray(r.points) || r.points.length === 0 || !r.points.every(isPoint)) {
          skipped++;
          break;
        }
        const points = (r.points as Point[]).map(([px, py]): Point => [px, py]);
        let type: LinearElement['type'] = r.type;
        let startArrowhead: Arrowhead | null = null;
        let endArrowhead: Arrowhead | null = null;
        if (type !== 'freedraw') {
          for (const [value, set] of [
            [r.startArrowhead, (h: Arrowhead) => (startArrowhead = h)],
            [r.endArrowhead, (h: Arrowhead) => (endArrowhead = h)],
          ] as const) {
            if (!isStr(value)) continue;
            const head = toArrowhead(value);
            if (!head)
              report.add('{n} arrowhead(s) of an unsupported kind (e.g. crow’s foot) drawn as plain arrows');
            set(head ?? 'arrow');
          }
          // No heads = a plain line; any head = an arrow (Excalidraw lines can have heads too).
          type = startArrowhead || endArrowhead ? 'arrow' : 'line';
        }
        // Make the first point [0, 0] by moving the origin onto it.
        const [ox, oy] = points[0];
        let el: LinearElement = {
          ...base,
          ...(type !== 'freedraw' ? stroke : {}),
          type,
          x: base.x + ox,
          y: base.y + oy,
          points: points.map(([px, py]): Point => [px - ox, py - oy]),
        };
        if (type !== 'freedraw') {
          if (type === 'arrow') {
            el.startArrowhead = startArrowhead;
            el.endArrowhead = endArrowhead;
          }
          if (isRounded(r) && points.length > 2) el.curved = true;
          const elbowed = r.elbowed === true;
          if (elbowed)
            report.add('{n} elbow arrow(s) imported as fixed bent lines (they no longer re-route)');
          // Elbow arrows keep their exact shape, so they are not re-attached to shapes.
          const start = elbowed ? undefined : binding(r.startBinding);
          const end = elbowed ? undefined : binding(r.endBinding);
          if (start) el.startBinding = start;
          if (end) el.endBinding = end;
        }
        // Lines keep no angle: the rotation is applied to their points.
        el = bakeRotation(el, angle);
        out.push(el);
        break;
      }
      case 'text': {
        const text = isStr(r.originalText) ? r.originalText : isStr(r.text) ? r.text : '';
        if (text.trim() === '') break;
        const fontSize = isNum(r.fontSize) && r.fontSize > 0 ? r.fontSize : 20;
        const sketchy = !isNum(r.fontFamily) || HAND_DRAWN_FONTS.has(r.fontFamily);
        const containerId = isStr(r.containerId) ? r.containerId : undefined;
        const el = createTextElement(
          r.id,
          text,
          [r.x, r.y],
          fontSize,
          base.strokeColor,
          sketchy,
          containerId,
        );
        if (containerId) {
          if (r.verticalAlign === 'top' || r.verticalAlign === 'bottom') {
            report.add('{n} label(s) aligned to the top/bottom of their shape imported centered');
          }
        } else {
          const align: TextAlign = r.textAlign === 'center' || r.textAlign === 'right' ? r.textAlign : 'left';
          el.textAlign = align;
          if (align !== 'left' && isNum(r.width)) {
            // Our font measures differently: keep the center / right edge where Excalidraw had it.
            const width = measureText(text, fontSize, sketchy).width;
            el.x += align === 'center' ? (r.width - width) / 2 : r.width - width;
          }
        }
        // Labels follow their shape (and its rotation), so only free text keeps groups and angle.
        out.push({
          ...el,
          seed: base.seed,
          ...(base.opacity !== undefined ? { opacity: base.opacity } : {}),
          ...(!containerId && base.groupIds ? { groupIds: base.groupIds } : {}),
          ...(!containerId ? rotation : {}),
        });
        break;
      }
      case 'image': {
        if (!isNum(r.width) || !isNum(r.height) || !isStr(r.fileId)) {
          skipped++;
          break;
        }
        const file = files[r.fileId];
        if (!file) {
          report.add('{n} image(s) skipped because the file has no picture data for them');
          break;
        }
        if (Array.isArray(r.scale) && r.scale.some((v) => isNum(v) && v < 0)) {
          report.add('{n} flipped image(s) imported unflipped');
        }
        if (isObj(r.crop)) report.add('{n} cropped image(s) imported uncropped');
        usedFiles[r.fileId] = file;
        out.push({
          ...base,
          ...rotation,
          type: 'image',
          width: Math.abs(r.width),
          height: Math.abs(r.height),
          fileId: r.fileId,
        });
        break;
      }
      case 'frame':
      case 'magicframe':
        report.add('{n} frame(s) skipped (the drawings inside them were kept)');
        break;
      default:
        skipped++; // images, embeds…
        if (isStr(r.type)) skippedTypes.add(r.type);
    }
  }

  // Make labels and their shapes point at each other (Excalidraw files may only link one way).
  const byId = new Map(out.map((el) => [el.id, el]));
  for (const el of out) {
    if (el.type !== 'text' || !el.containerId) continue;
    const container = byId.get(el.containerId);
    if (container && isShape(container)) container.boundTextId = el.id;
    else {
      if (container) report.add('{n} label(s) on arrows/lines imported as free text');
      delete el.containerId;
      delete el.originalText;
      el.textAlign = 'left';
    }
  }

  const warnings: string[] = [];
  if (skipped) {
    const kinds = skippedTypes.size > 0 ? `: ${[...skippedTypes].join(', ')}` : '';
    warnings.push(`${skipped} unsupported element(s) skipped${kinds}`);
  }
  warnings.push(...report.messages());
  return { elements: out, files: usedFiles, warnings };
}
