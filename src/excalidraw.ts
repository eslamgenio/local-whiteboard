// Import Excalidraw drawings (.excalidraw files and Excalidraw clipboard data).
// Excalidraw's format: https://docs.excalidraw.com/docs/codebase/json-schema

import { createTextElement, newSeed } from './elements';
import { isShape } from './geometry';
import { measureText } from './text';
import type { Binding, LinearElement, Point, WhiteboardElement } from './types';

export interface ImportResult {
  elements: WhiteboardElement[];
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

export function convertExcalidraw(data: Raw): ImportResult {
  const raw = Array.isArray(data.elements) ? data.elements : [];
  const out: WhiteboardElement[] = [];
  let skipped = 0;
  let rotated = 0;
  let startArrowheads = 0;

  for (const r of raw) {
    if (!isObj(r) || r.isDeleted === true) continue;
    if (!isStr(r.id) || !isNum(r.x) || !isNum(r.y)) {
      skipped++;
      continue;
    }
    if (isNum(r.angle) && Math.abs(r.angle) > 1e-3) rotated++;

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
    };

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
          type: r.type,
          width: Math.abs(r.width),
          height: Math.abs(r.height),
          ...(label ? { boundTextId: label.id as string } : {}),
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
        let points = (r.points as Point[]).map(([px, py]): Point => [px, py]);
        let start = binding(r.startBinding);
        let end = binding(r.endBinding);
        let type: LinearElement['type'] = r.type;
        if (type !== 'freedraw') {
          const startHead = isStr(r.startArrowhead);
          const endHead = isStr(r.endArrowhead);
          if (!startHead && !endHead) type = 'line';
          else {
            type = 'arrow';
            if (startHead && !endHead) {
              // We only draw heads at the end, so flip the line around.
              points = points.reverse();
              [start, end] = [end, start];
            } else if (startHead) {
              startArrowheads++;
            }
          }
        }
        // Make the first point [0, 0] by moving the origin onto it.
        const [ox, oy] = points[0];
        const el: LinearElement = {
          ...base,
          type,
          x: base.x + ox,
          y: base.y + oy,
          points: points.map(([px, py]): Point => [px - ox, py - oy]),
        };
        if (type !== 'freedraw') {
          if (start) el.startBinding = start;
          if (end) el.endBinding = end;
        }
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
        if (!containerId && r.textAlign === 'center' && isNum(r.width)) {
          // Keep centered free text visually in place (we draw free text left-aligned).
          el.x += (r.width - measureText(text, fontSize, sketchy).width) / 2;
        }
        // Labels follow their shape, so only free text keeps Excalidraw's groups.
        out.push({
          ...el,
          seed: base.seed,
          ...(!containerId && base.groupIds ? { groupIds: base.groupIds } : {}),
        });
        break;
      }
      default:
        skipped++; // images, frames, embeds…
    }
  }

  // Make labels and their shapes point at each other (Excalidraw files may only link one way).
  const byId = new Map(out.map((el) => [el.id, el]));
  for (const el of out) {
    if (el.type !== 'text' || !el.containerId) continue;
    const container = byId.get(el.containerId);
    if (container && isShape(container)) container.boundTextId = el.id;
    else {
      delete el.containerId;
      delete el.originalText;
      el.textAlign = 'left';
    }
  }

  const warnings: string[] = [];
  if (skipped) warnings.push(`${skipped} unsupported element(s) skipped (e.g. images or frames)`);
  if (rotated) warnings.push(`${rotated} rotated element(s) imported without rotation`);
  if (startArrowheads) warnings.push(`${startArrowheads} double-headed arrow(s) imported with one head`);
  return { elements: out, warnings };
}
