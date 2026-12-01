import { describe, expect, it } from 'vitest';
import {
  alignElements,
  distributeElements,
  expandGroups,
  groupElements,
  selectionUnits,
  snapPoint,
  ungroupElements,
} from './arrange';
import { cloneElements } from './scene';
import type { ShapeElement, WhiteboardElement } from './types';

const style = { strokeColor: '#000', fillColor: 'transparent', strokeWidth: 2, sketchy: false, seed: 1 };
const box = (id: string, x: number, y: number, w = 100, h = 50, groupIds?: string[]): ShapeElement => ({
  id,
  type: 'rectangle',
  x,
  y,
  width: w,
  height: h,
  ...style,
  ...(groupIds ? { groupIds } : {}),
});
const get = (els: readonly WhiteboardElement[], id: string) => els.find((e) => e.id === id) as ShapeElement;

describe('grid', () => {
  it('snaps points to the nearest 20 units', () => {
    expect(snapPoint([29, 31])).toEqual([20, 40]);
    expect(snapPoint([-9, 0])).toEqual([-0, 0]);
  });
});

describe('groups', () => {
  const els = [box('a', 0, 0), box('b', 200, 0), box('c', 400, 0)];

  it('groups and ungroups', () => {
    const grouped = groupElements(els, ['a', 'b'])!;
    const g = get(grouped, 'a').groupIds![0];
    expect(get(grouped, 'b').groupIds).toEqual([g]);
    expect(get(grouped, 'c').groupIds).toBeUndefined();
    const back = ungroupElements(grouped, ['a', 'b'])!;
    expect(get(back, 'a').groupIds).toBeUndefined();
  });

  it('needs at least two things to group', () => {
    expect(groupElements(els, ['a'])).toBeNull();
  });

  it('selecting one member selects its whole outermost group', () => {
    const grouped = groupElements(groupElements(els, ['a', 'b'])!, ['a', 'b', 'c'])!;
    expect(get(grouped, 'a').groupIds).toHaveLength(2); // nested: inner + outer
    expect(expandGroups(grouped, ['a']).sort()).toEqual(['a', 'b', 'c']);
    // Ungrouping the outer group brings back the inner one.
    const inner = ungroupElements(grouped, ['a', 'b', 'c'])!;
    expect(expandGroups(inner, ['a']).sort()).toEqual(['a', 'b']);
    expect(expandGroups(inner, ['c'])).toEqual(['c']);
  });

  it('copies of a group form a new, separate group', () => {
    const grouped = groupElements(els, ['a', 'b'])!;
    const copies = cloneElements(grouped.slice(0, 2), [10, 10]);
    expect(copies[0].groupIds).toEqual(copies[1].groupIds);
    expect(copies[0].groupIds).not.toEqual(get(grouped, 'a').groupIds);
  });
});

describe('align and distribute', () => {
  const els = [box('a', 0, 0, 100, 50), box('b', 300, 40, 50, 100), box('c', 120, 200, 80, 20)];

  it('aligns to the left edge, right edge and centers', () => {
    const left = alignElements(els, ['a', 'b', 'c'], 'left');
    expect(['a', 'b', 'c'].map((id) => get(left, id).x)).toEqual([0, 0, 0]);
    const right = alignElements(els, ['a', 'b', 'c'], 'right');
    expect(['a', 'b', 'c'].map((id) => get(right, id).x + get(right, id).width)).toEqual([350, 350, 350]);
    const middle = alignElements(els, ['a', 'b', 'c'], 'centerY');
    for (const id of ['a', 'b', 'c']) expect(get(middle, id).y + get(middle, id).height / 2).toBe(110);
  });

  it('treats a group as one unit', () => {
    const grouped = groupElements(els, ['a', 'c'])!;
    expect(selectionUnits(grouped, ['a', 'b', 'c'])).toHaveLength(2);
    const top = alignElements(grouped, ['a', 'b', 'c'], 'top');
    expect(get(top, 'a').y).toBe(0); // group's top was already the top edge
    expect(get(top, 'c').y).toBe(200); // moved with its group, not on its own
    expect(get(top, 'b').y).toBe(0);
  });

  it('distributes with equal gaps between items', () => {
    const row = [box('a', 0, 0, 100), box('b', 130, 0, 40), box('c', 400, 0, 100)];
    const spaced = distributeElements(row, ['a', 'b', 'c'], 'x');
    const gap1 = get(spaced, 'b').x - (get(spaced, 'a').x + 100);
    const gap2 = get(spaced, 'c').x - (get(spaced, 'b').x + 40);
    expect(gap1).toBeCloseTo(gap2);
    expect(get(spaced, 'a').x).toBe(0);
    expect(get(spaced, 'c').x).toBe(400); // outer items stay put
  });
});
