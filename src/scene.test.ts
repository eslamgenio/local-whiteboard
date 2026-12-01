import { describe, expect, it } from 'vitest';
import { createTextElement } from './elements';
import { getElementAt, hitTest } from './geometry';
import { BINDING_GAP, cloneElements, normalizeScene, reorder } from './scene';
import type { LinearElement, ShapeElement, TextElement, WhiteboardElement } from './types';

const style = { strokeColor: '#000', fillColor: 'transparent', strokeWidth: 2, sketchy: false, seed: 1 };
const shape = (id: string, x: number, y: number, over: Partial<ShapeElement> = {}): ShapeElement => ({
  id,
  type: 'rectangle',
  x,
  y,
  width: 100,
  height: 60,
  ...style,
  ...over,
});
const arrow = (over: Partial<LinearElement> = {}): LinearElement => ({
  id: 'a',
  type: 'arrow',
  x: 0,
  y: 0,
  points: [
    [0, 0],
    [10, 0],
  ],
  ...style,
  ...over,
});
const labelFor = (id: string, containerId: string, text: string): TextElement =>
  createTextElement(id, text, [0, 0], 20, '#000', false, containerId);
const byId = (els: readonly WhiteboardElement[], id: string) => els.find((e) => e.id === id)!;

describe('labels inside shapes', () => {
  it('centers the label in its shape and draws it right after the shape', () => {
    const els = normalizeScene([labelFor('t', 'r', 'Hi'), shape('r', 100, 100, { boundTextId: 't' })]);
    expect(els.map((e) => e.id)).toEqual(['r', 't']);
    const t = byId(els, 't') as TextElement;
    expect(t.textAlign).toBe('center');
    expect(t.x + t.width / 2).toBeCloseTo(150);
    expect(t.y + t.height / 2).toBeCloseTo(130);
  });

  it('wraps long labels to the shape width and grows the shape to fit', () => {
    const long = 'one two three four five six seven eight nine ten';
    const els = normalizeScene([shape('r', 0, 0, { boundTextId: 't' }), labelFor('t', 'r', long)]);
    const t = byId(els, 't') as TextElement;
    const r = byId(els, 'r') as ShapeElement;
    expect(t.text.split('\n').length).toBeGreaterThan(1);
    expect(t.originalText).toBe(long);
    expect(t.width).toBeLessThanOrEqual(r.width);
    expect(r.height).toBeGreaterThanOrEqual(t.height);
  });

  it('follows the shape when it moves', () => {
    const before = normalizeScene([shape('r', 0, 0, { boundTextId: 't' }), labelFor('t', 'r', 'Hi')]);
    const moved = before.map((e) => (e.id === 'r' ? { ...e, x: e.x + 50, y: e.y + 20 } : e));
    const after = normalizeScene(moved);
    expect(byId(after, 't').x - byId(before, 't').x).toBeCloseTo(50);
    expect(byId(after, 't').y - byId(before, 't').y).toBeCloseTo(20);
  });

  it('removes a label whose shape was deleted, and unlinks a shape whose label was deleted', () => {
    const els = normalizeScene([shape('r', 0, 0, { boundTextId: 't' }), labelFor('t', 'r', 'Hi')]);
    expect(normalizeScene(els.filter((e) => e.id !== 'r'))).toEqual([]);
    const [r] = normalizeScene(els.filter((e) => e.id !== 't'));
    expect((r as ShapeElement).boundTextId).toBeUndefined();
  });

  it('clicking the label selects the shape', () => {
    const els = normalizeScene([shape('r', 0, 0, { boundTextId: 't' }), labelFor('t', 'r', 'Hi')]);
    expect(getElementAt(els, [50, 30], 4)?.id).toBe('r');
  });

  it('returns the same array when nothing changes (no empty undo steps)', () => {
    const els = normalizeScene([shape('r', 0, 0, { boundTextId: 't' }), labelFor('t', 'r', 'Hi')]);
    expect(normalizeScene(els)).toBe(els);
  });
});

describe('arrows attached to shapes', () => {
  const a = shape('A', 0, 0); // center (50, 30)
  const b = shape('B', 300, 0); // center (350, 30)

  it('ends just outside both shapes, aimed center to center', () => {
    const els = normalizeScene([
      a,
      b,
      arrow({ startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }),
    ]);
    const ar = byId(els, 'a') as LinearElement;
    expect(ar.x).toBeCloseTo(100 + BINDING_GAP);
    expect(ar.y).toBeCloseTo(30);
    expect(ar.x + ar.points[1][0]).toBeCloseTo(300 - BINDING_GAP);
  });

  it('follows a shape when it moves', () => {
    const els = normalizeScene([
      a,
      b,
      arrow({ startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }),
    ]);
    const moved = normalizeScene(els.map((e) => (e.id === 'B' ? { ...e, y: 200 } : e)));
    const ar = byId(moved, 'a') as LinearElement;
    const end = [ar.x + ar.points[1][0], ar.y + ar.points[1][1]];
    expect(hitTest(byId(moved, 'B'), end as [number, number], BINDING_GAP + 1)).toBe(true);
    expect(end[1]).toBeGreaterThan(150);
  });

  it('works with diamonds and ellipses', () => {
    const d = shape('D', 300, 0, { type: 'diamond' });
    const e = shape('E', 0, 0, { type: 'ellipse' });
    const els = normalizeScene([
      d,
      e,
      arrow({ startBinding: { elementId: 'E' }, endBinding: { elementId: 'D' } }),
    ]);
    const ar = byId(els, 'a') as LinearElement;
    expect(ar.x).toBeCloseTo(100 + BINDING_GAP); // rightmost point of the ellipse
    expect(ar.x + ar.points[1][0]).toBeCloseTo(300 - BINDING_GAP); // left corner of the diamond
  });

  it('forgets the binding when the shape is deleted, leaving the arrow in place', () => {
    const els = normalizeScene([
      a,
      b,
      arrow({ startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }),
    ]);
    const ar = normalizeScene(els.filter((e) => e.id !== 'B')).find((e) => e.id === 'a') as LinearElement;
    expect(ar.endBinding).toBeUndefined();
    expect(ar.startBinding).toEqual({ elementId: 'A' });
  });
});

describe('copying', () => {
  it('gives copies new ids and keeps links between copied elements', () => {
    const src = normalizeScene([
      shape('A', 0, 0, { boundTextId: 't' }),
      labelFor('t', 'A', 'Hi'),
      shape('B', 300, 0),
      arrow({ startBinding: { elementId: 'A' }, endBinding: { elementId: 'B' } }),
    ]);
    const copies = cloneElements(src, [10, 10]);
    const ids = new Set(copies.map((c) => c.id));
    expect(copies.some((c) => src.some((s) => s.id === c.id))).toBe(false);
    const copyA = copies[0] as ShapeElement;
    const copyT = copies.find((c) => c.type === 'text') as TextElement;
    const copyArrow = copies.find((c) => c.type === 'arrow') as LinearElement;
    expect(copyA.boundTextId).toBe(copyT.id);
    expect(copyT.containerId).toBe(copyA.id);
    expect(ids.has(copyArrow.startBinding!.elementId)).toBe(true);
    expect(ids.has(copyArrow.endBinding!.elementId)).toBe(true);
  });

  it('drops links to elements that were not copied', () => {
    const [copy] = cloneElements([arrow({ startBinding: { elementId: 'A' } })], [0, 0]) as LinearElement[];
    expect(copy.startBinding).toBeUndefined();
  });
});

describe('layer order', () => {
  const els = normalizeScene([
    shape('1', 0, 0),
    shape('2', 0, 0, { boundTextId: 't' }),
    labelFor('t', '2', 'x'),
    shape('3', 0, 0),
  ]);
  const order = (e: readonly WhiteboardElement[]) => e.map((x) => x.id).join(',');

  it('brings to front and sends to back, keeping labels with their shapes', () => {
    expect(order(reorder(els, ['2'], 'front'))).toBe('1,3,2,t');
    expect(order(reorder(els, ['3'], 'back'))).toBe('3,1,2,t');
  });

  it('moves one step forward / backward', () => {
    expect(order(reorder(els, ['1'], 'forward'))).toBe('2,t,1,3');
    expect(order(reorder(els, ['3'], 'backward'))).toBe('1,3,2,t');
  });
});
