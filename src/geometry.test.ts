import { describe, expect, it } from 'vitest';
import {
  boundsContains,
  distanceToSegment,
  getCommonBounds,
  getElementAt,
  getElementBounds,
  getHandleAt,
  hitTest,
  mapElementsToBounds,
  resizeBounds,
  screenToWorld,
  snapAngle,
  worldToScreen,
  zoomAt,
} from './geometry';
import type { LinearElement, ShapeElement, Viewport } from './types';

const style = { strokeColor: '#000', fillColor: 'transparent', strokeWidth: 2, sketchy: false, seed: 1 };
const rect = (over: Partial<ShapeElement> = {}): ShapeElement => ({
  id: 'r',
  type: 'rectangle',
  x: 100,
  y: 100,
  width: 200,
  height: 100,
  ...style,
  ...over,
});
const line = (over: Partial<LinearElement> = {}): LinearElement => ({
  id: 'l',
  type: 'line',
  x: 0,
  y: 0,
  points: [
    [0, 0],
    [100, 0],
  ],
  ...style,
  ...over,
});

describe('coordinates', () => {
  const v: Viewport = { offsetX: 50, offsetY: -20, zoom: 2 };

  it('screenToWorld and worldToScreen are inverses', () => {
    const world = screenToWorld([300, 400], v);
    expect(worldToScreen(world, v)).toEqual([300, 400]);
  });

  it('zoomAt keeps the point under the cursor fixed', () => {
    const cursor: [number, number] = [640, 360];
    const before = screenToWorld(cursor, v);
    const zoomed = zoomAt(v, 3, cursor);
    expect(zoomed.zoom).toBe(3);
    const after = screenToWorld(cursor, zoomed);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it('zoomAt clamps the zoom level', () => {
    expect(zoomAt(v, 1000, [0, 0]).zoom).toBe(10);
    expect(zoomAt(v, 0.0001, [0, 0]).zoom).toBe(0.1);
  });
});

describe('bounds', () => {
  it('computes bounds of linear elements from their points', () => {
    const l = line({
      x: 10,
      y: 10,
      points: [
        [0, 0],
        [-5, 20],
        [30, -10],
      ],
    });
    expect(getElementBounds(l)).toEqual({ minX: 5, minY: 0, maxX: 40, maxY: 30 });
  });

  it('combines bounds of several elements', () => {
    expect(getCommonBounds([rect(), line()])).toEqual({ minX: 0, minY: 0, maxX: 300, maxY: 200 });
    expect(getCommonBounds([])).toBeNull();
  });

  it('checks containment', () => {
    const outer = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(boundsContains(outer, { minX: 1, minY: 1, maxX: 9, maxY: 9 })).toBe(true);
    expect(boundsContains(outer, { minX: 1, minY: 1, maxX: 11, maxY: 9 })).toBe(false);
  });
});

describe('hit-testing', () => {
  it('distanceToSegment measures to the closest point', () => {
    expect(distanceToSegment([50, 10], [0, 0], [100, 0])).toBe(10);
    expect(distanceToSegment([-30, 40], [0, 0], [100, 0])).toBe(50); // closest is the end point
  });

  it('unfilled rectangles are hit only near the outline', () => {
    const r = rect();
    expect(hitTest(r, [100, 150], 5)).toBe(true); // on left edge
    expect(hitTest(r, [96, 150], 5)).toBe(true); // just outside, within tolerance
    expect(hitTest(r, [200, 150], 5)).toBe(false); // empty middle
    expect(hitTest(r, [50, 50], 5)).toBe(false);
  });

  it('filled rectangles are hit anywhere inside', () => {
    expect(hitTest(rect({ fillColor: '#ff0000' }), [200, 150], 5)).toBe(true);
  });

  it('ellipses are hit on the outline', () => {
    const e = rect({ type: 'ellipse' });
    expect(hitTest(e, [100, 150], 5)).toBe(true); // leftmost point
    expect(hitTest(e, [200, 150], 5)).toBe(false); // centre, unfilled
    expect(hitTest(e, [102, 102], 5)).toBe(false); // bounding-box corner is outside the ellipse
  });

  it('lines are hit along their segments', () => {
    expect(hitTest(line(), [50, 3], 5)).toBe(true);
    expect(hitTest(line(), [50, 20], 5)).toBe(false);
  });

  it('getElementAt returns the topmost element', () => {
    const bottom = rect({ id: 'bottom', fillColor: '#eee' });
    const top = rect({ id: 'top', fillColor: '#eee' });
    expect(getElementAt([bottom, top], [150, 150], 5)?.id).toBe('top');
    expect(getElementAt([bottom, top], [0, 0], 5)).toBeNull();
  });
});

describe('resizing', () => {
  const start = { minX: 0, minY: 0, maxX: 100, maxY: 50 };

  it('moves only the dragged edges', () => {
    expect(resizeBounds(start, 'se', 20, 10, false)).toEqual({ minX: 0, minY: 0, maxX: 120, maxY: 60 });
    expect(resizeBounds(start, 'w', 10, 999, false)).toEqual({ minX: 10, minY: 0, maxX: 100, maxY: 50 });
  });

  it('keeps the aspect ratio with Shift on corners', () => {
    const b = resizeBounds(start, 'se', 100, 0, true);
    expect(b.maxX - b.minX).toBe(200);
    expect(b.maxY - b.minY).toBe(100);
  });

  it('maps elements into new bounds (scale + flip)', () => {
    const [r] = mapElementsToBounds([rect({ x: 0, y: 0, width: 100, height: 50 })], start, {
      minX: 0,
      minY: 0,
      maxX: 200,
      maxY: 100,
    });
    expect(r).toMatchObject({ x: 0, y: 0, width: 200, height: 100 });

    // Dragging the right edge past the left edge flips the shape.
    const [flipped] = mapElementsToBounds([rect({ x: 0, y: 0, width: 100, height: 50 })], start, {
      minX: 0,
      minY: 0,
      maxX: -50,
      maxY: 50,
    });
    expect(flipped).toMatchObject({ x: -50, width: 50 });
  });

  it('scales line points', () => {
    const [l] = mapElementsToBounds(
      [line()],
      { minX: 0, minY: 0, maxX: 100, maxY: 0 },
      {
        minX: 10,
        minY: 0,
        maxX: 210,
        maxY: 0,
      },
    );
    expect(l.x).toBe(10);
    expect((l as LinearElement).points).toEqual([
      [0, 0],
      [200, 0],
    ]);
  });

  it('finds the handle under the cursor', () => {
    const v: Viewport = { offsetX: 0, offsetY: 0, zoom: 1 };
    // Selection outline is padded by 4px, so the "se" handle sits at (104, 54).
    expect(getHandleAt([104, 54], start, v)).toBe('se');
    expect(getHandleAt([50, 25], start, v)).toBeNull();
  });
});

it('snapAngle snaps to 45° steps', () => {
  const [x, y] = snapAngle(100, 10);
  expect(y).toBeCloseTo(0);
  expect(x).toBeCloseTo(Math.hypot(100, 10));
});
