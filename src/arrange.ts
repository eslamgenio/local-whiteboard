// Grouping, align / distribute, and grid snapping. All pure functions.

import { newId } from './elements';
import { getCommonBounds, isBoundText, translateElement } from './geometry';
import type { AlignMode, Bounds, Point, WhiteboardElement } from './types';

// ---------- Grid ----------

/** Grid spacing in world units. */
export const GRID_SIZE = 20;

export const snapValue = (v: number): number => Math.round(v / GRID_SIZE) * GRID_SIZE;
export const snapPoint = ([x, y]: Point): Point => [snapValue(x), snapValue(y)];

// ---------- Groups ----------

/** The outermost group an element belongs to, or null. */
export function outerGroup(el: WhiteboardElement): string | null {
  return el.groupIds?.length ? el.groupIds[el.groupIds.length - 1] : null;
}

/** The given ids plus every other member of their outermost groups. */
export function expandGroups(elements: readonly WhiteboardElement[], ids: readonly string[]): string[] {
  const idSet = new Set(ids);
  const groups = new Set<string>();
  for (const el of elements) {
    const g = idSet.has(el.id) ? outerGroup(el) : null;
    if (g) groups.add(g);
  }
  if (groups.size === 0) return [...ids];
  const result = [...ids];
  for (const el of elements) {
    if (!idSet.has(el.id) && !isBoundText(el) && el.groupIds?.some((g) => groups.has(g))) result.push(el.id);
  }
  return result;
}

/**
 * Selected elements split into "units" that move together: one unit per outermost
 * group, and one per ungrouped element. Labels are left out (they follow their shapes).
 */
export function selectionUnits(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
): WhiteboardElement[][] {
  const idSet = new Set(ids);
  const units = new Map<string, WhiteboardElement[]>();
  for (const el of elements) {
    if (!idSet.has(el.id) || isBoundText(el)) continue;
    const key = outerGroup(el) ?? `element:${el.id}`;
    const unit = units.get(key) ?? [];
    unit.push(el);
    units.set(key, unit);
  }
  return [...units.values()];
}

/** Put the selected elements into a new group. Returns null if fewer than 2 units are selected. */
export function groupElements(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
): WhiteboardElement[] | null {
  if (selectionUnits(elements, ids).length < 2) return null;
  const groupId = newId();
  const idSet = new Set(ids);
  return elements.map((el) =>
    idSet.has(el.id) && !isBoundText(el) ? { ...el, groupIds: [...(el.groupIds ?? []), groupId] } : el,
  );
}

/** Remove the outermost group from each selected element. Returns null if nothing was grouped. */
export function ungroupElements(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
): WhiteboardElement[] | null {
  const idSet = new Set(ids);
  let changed = false;
  const next = elements.map((el) => {
    if (!idSet.has(el.id) || !el.groupIds?.length) return el;
    changed = true;
    const copy: WhiteboardElement = { ...el, groupIds: el.groupIds.slice(0, -1) };
    if (copy.groupIds?.length === 0) delete copy.groupIds;
    return copy;
  });
  return changed ? next : null;
}

// ---------- Align & distribute ----------

function moveUnits(elements: readonly WhiteboardElement[], moves: Map<string, Point>): WhiteboardElement[] {
  return elements.map((el) => {
    const d = moves.get(el.id);
    return d && (d[0] !== 0 || d[1] !== 0) ? translateElement(el, d[0], d[1]) : el;
  });
}

/** Line up the selected units along an edge or center of their combined bounds. */
export function alignElements(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
  mode: AlignMode,
): readonly WhiteboardElement[] {
  const units = selectionUnits(elements, ids);
  if (units.length < 2) return elements;
  const all = getCommonBounds(units.flat())!;
  const moves = new Map<string, Point>();
  for (const unit of units) {
    const b = getCommonBounds(unit)!;
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = all.minX - b.minX;
    if (mode === 'right') dx = all.maxX - b.maxX;
    if (mode === 'centerX') dx = (all.minX + all.maxX) / 2 - (b.minX + b.maxX) / 2;
    if (mode === 'top') dy = all.minY - b.minY;
    if (mode === 'bottom') dy = all.maxY - b.maxY;
    if (mode === 'centerY') dy = (all.minY + all.maxY) / 2 - (b.minY + b.maxY) / 2;
    for (const el of unit) moves.set(el.id, [dx, dy]);
  }
  return moveUnits(elements, moves);
}

/** Space the selected units evenly between the first and last one (needs 3 or more). */
export function distributeElements(
  elements: readonly WhiteboardElement[],
  ids: readonly string[],
  axis: 'x' | 'y',
): readonly WhiteboardElement[] {
  const units = selectionUnits(elements, ids).map((unit) => ({ unit, b: getCommonBounds(unit)! }));
  if (units.length < 3) return elements;
  const min = (b: Bounds) => (axis === 'x' ? b.minX : b.minY);
  const max = (b: Bounds) => (axis === 'x' ? b.maxX : b.maxY);
  units.sort((a, b) => min(a.b) - min(b.b));

  const span = Math.max(...units.map((u) => max(u.b))) - min(units[0].b);
  const totalSize = units.reduce((sum, u) => sum + (max(u.b) - min(u.b)), 0);
  const gap = (span - totalSize) / (units.length - 1);

  const moves = new Map<string, Point>();
  let position = min(units[0].b);
  for (const { unit, b } of units) {
    const delta = position - min(b);
    for (const el of unit) moves.set(el.id, axis === 'x' ? [delta, 0] : [0, delta]);
    position += max(b) - min(b) + gap;
  }
  return moveUnits(elements, moves);
}
