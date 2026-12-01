import { describe, expect, it } from 'vitest';
import { parseScene } from './persistence';
import { normalizeScene } from './scene';
import type { LinearElement, ShapeElement, TextElement, WhiteboardElement } from './types';

// A small drawing in Excalidraw's file format: a labelled box connected to a diamond.
const file = {
  type: 'excalidraw',
  version: 2,
  source: 'https://excalidraw.com',
  elements: [
    {
      id: 'box',
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 120,
      height: 60,
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: '#a5d8ff',
      strokeWidth: 2,
      roughness: 1,
      seed: 123,
      boundElements: [
        { id: 'label', type: 'text' },
        { id: 'arrow', type: 'arrow' },
      ],
    },
    {
      id: 'label',
      type: 'text',
      x: 30,
      y: 20,
      width: 60,
      height: 25,
      text: 'Start',
      originalText: 'Start',
      fontSize: 20,
      fontFamily: 1,
      containerId: 'box',
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
    },
    {
      id: 'decision',
      type: 'diamond',
      x: 300,
      y: 0,
      width: 100,
      height: 80,
      strokeColor: '#e03131',
      backgroundColor: 'transparent',
      roughness: 0,
    },
    {
      id: 'arrow',
      type: 'arrow',
      x: 125,
      y: 30,
      points: [
        [0, 0],
        [170, 10],
      ],
      startBinding: { elementId: 'box', focus: 0, gap: 5 },
      endBinding: { elementId: 'decision', focus: 0, gap: 5 },
      startArrowhead: null,
      endArrowhead: 'arrow',
    },
    { id: 'gone', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, isDeleted: true },
    { id: 'pic', type: 'image', x: 0, y: 0, width: 10, height: 10, fileId: 'f1' },
    { id: 'tilted', type: 'ellipse', x: 0, y: 200, width: 50, height: 50, angle: 0.5 },
    {
      id: 'plain',
      type: 'line',
      x: 0,
      y: 300,
      points: [
        [0, 0],
        [50, 0],
      ],
      startArrowhead: null,
      endArrowhead: null,
    },
    {
      id: 'back',
      type: 'arrow',
      x: 0,
      y: 400,
      points: [
        [0, 0],
        [50, 0],
      ],
      startArrowhead: 'arrow',
      endArrowhead: null,
    },
  ],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {},
};

describe('Excalidraw import', () => {
  const scene = parseScene(JSON.stringify(file));
  const get = (id: string) => scene.elements.find((e) => e.id === id);

  it('converts shapes, labels and arrows', () => {
    expect(get('box')).toMatchObject({
      type: 'rectangle',
      fillColor: '#a5d8ff',
      sketchy: true,
      boundTextId: 'label',
    });
    expect(get('decision')).toMatchObject({ type: 'diamond', strokeColor: '#e03131', sketchy: false });
    expect(get('label')).toMatchObject({
      type: 'text',
      containerId: 'box',
      originalText: 'Start',
      sketchy: true,
    });
    expect(get('arrow')).toMatchObject({
      type: 'arrow',
      startBinding: { elementId: 'box' },
      endBinding: { elementId: 'decision' },
    });
  });

  it('skips deleted elements and keeps rotation', () => {
    expect(get('gone')).toBeUndefined();
    expect(get('tilted')).toMatchObject({ type: 'ellipse', angle: 0.5 });
    expect(scene.warnings.join(' ')).not.toMatch(/rotat/);
  });

  it('maps arrowheads: none = line, start-only keeps its head at the start', () => {
    expect(get('plain')?.type).toBe('line');
    const back = get('back') as LinearElement;
    expect(back).toMatchObject({ type: 'arrow', startArrowhead: 'arrow', endArrowhead: null });
    expect(back.x).toBeCloseTo(0); // not reversed
    expect(get('arrow')).toMatchObject({ startArrowhead: null, endArrowhead: 'arrow' });
  });

  it('lays out cleanly after import', () => {
    const els = normalizeScene(scene.elements);
    const label = els.find((e) => e.id === 'label') as TextElement;
    const box = els.find((e) => e.id === 'box') as ShapeElement;
    expect(label.x + label.width / 2).toBeCloseTo(box.x + box.width / 2);
    const ar = els.find((e) => e.id === 'arrow') as LinearElement;
    expect(ar.x).toBeGreaterThan(box.x + box.width); // starts just outside the box
  });

  it('accepts Excalidraw clipboard data too', () => {
    const clip = parseScene(
      JSON.stringify({ type: 'excalidraw/clipboard', elements: file.elements.slice(2, 3) }),
    );
    expect(clip.elements.map((e) => e.type)).toEqual(['diamond']);
  });
});

describe('Excalidraw import fidelity', () => {
  const el = (extra: Record<string, unknown>) => ({
    x: 0,
    y: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: 'transparent',
    strokeWidth: 2,
    roughness: 1,
    ...extra,
  });
  const line = (id: string, extra: Record<string, unknown>) =>
    el({
      id,
      type: 'arrow',
      points: [
        [0, 0],
        [100, 0],
      ],
      ...extra,
    });
  const scene = parseScene(
    JSON.stringify({
      type: 'excalidraw',
      elements: [
        el({ id: 'dashed', type: 'rectangle', width: 10, height: 10, strokeStyle: 'dashed' }),
        el({ id: 'dotted', type: 'ellipse', width: 10, height: 10, strokeStyle: 'dotted' }),
        el({ id: 'round', type: 'rectangle', width: 10, height: 10, roundness: { type: 3 } }),
        el({ id: 'roundDiamond', type: 'diamond', width: 10, height: 10, roundness: { type: 2 } }),
        el({ id: 'sharp', type: 'rectangle', width: 10, height: 10, roundness: null }),
        el({ id: 'cross', type: 'rectangle', width: 10, height: 10, fillStyle: 'cross-hatch' }),
        el({ id: 'zig', type: 'rectangle', width: 10, height: 10, fillStyle: 'zigzag' }),
        el({ id: 'solid', type: 'rectangle', width: 10, height: 10, fillStyle: 'solid' }),
        el({ id: 'faint', type: 'rectangle', width: 10, height: 10, opacity: 40 }),
        el({ id: 'turned', type: 'rectangle', width: 10, height: 10, angle: Math.PI / 4 }),
        line('both', { startArrowhead: 'triangle', endArrowhead: 'dot' }),
        line('bar', { startArrowhead: null, endArrowhead: 'bar' }),
        line('crow', { endArrowhead: 'crowfoot_many' }),
        line('curvy', {
          points: [
            [0, 0],
            [50, 40],
            [100, 0],
          ],
          roundness: { type: 2 },
          endArrowhead: 'arrow',
        }),
        line('spun', { angle: Math.PI / 2, x: 0, y: 0, endArrowhead: 'arrow' }),
        line('elbow', { elbowed: true, startBinding: { elementId: 'dashed' }, endArrowhead: 'arrow' }),
        el({
          id: 'centered',
          type: 'text',
          x: 100,
          y: 0,
          width: 200,
          height: 25,
          text: 'Hi',
          fontSize: 20,
          textAlign: 'center',
          angle: 0.3,
        }),
        el({
          id: 'right',
          type: 'text',
          x: 0,
          y: 50,
          width: 200,
          height: 25,
          text: 'Hi',
          fontSize: 20,
          textAlign: 'right',
        }),
        el({ id: 'frame1', type: 'frame', width: 10, height: 10, name: 'F' }),
        el({ id: 'linked', type: 'rectangle', width: 10, height: 10, link: 'https://example.com' }),
      ],
    }),
  );
  const get = (id: string) => scene.elements.find((e) => e.id === id) as WhiteboardElement;
  const warnings = scene.warnings.join(' | ');

  it('keeps stroke styles, rounded corners, fill styles and opacity', () => {
    expect(get('dashed').strokeStyle).toBe('dashed');
    expect(get('dotted').strokeStyle).toBe('dotted');
    expect(get('round')).toMatchObject({ rounded: true });
    expect(get('roundDiamond')).toMatchObject({ rounded: true });
    expect(get('sharp')).not.toHaveProperty('rounded');
    expect(get('cross').fillStyle).toBe('cross-hatch');
    expect(get('zig').fillStyle).toBe('zigzag');
    expect(get('solid').fillStyle).toBe('solid');
    expect(get('faint').opacity).toBe(40);
    expect(get('turned').angle).toBeCloseTo(Math.PI / 4);
  });

  it('keeps both arrowheads and their kinds', () => {
    expect(get('both')).toMatchObject({ type: 'arrow', startArrowhead: 'triangle', endArrowhead: 'circle' });
    expect(get('bar')).toMatchObject({ startArrowhead: null, endArrowhead: 'bar' });
    expect(get('crow')).toMatchObject({ endArrowhead: 'arrow' });
    expect(warnings).toMatch(/1 arrowhead\(s\) of an unsupported kind/);
  });

  it('keeps curves and applies line rotation to the points', () => {
    expect(get('curvy')).toMatchObject({ curved: true });
    const spun = get('spun') as LinearElement;
    expect(spun.angle).toBeUndefined();
    // A horizontal 100px arrow turned 90° around its middle (50, 0) becomes vertical.
    expect(spun.x).toBeCloseTo(50);
    expect(spun.y).toBeCloseTo(-50);
    expect(spun.points[1][0]).toBeCloseTo(0);
    expect(spun.points[1][1]).toBeCloseTo(100);
  });

  it('imports elbow arrows as fixed lines and says so', () => {
    expect(get('elbow')).not.toHaveProperty('startBinding');
    expect(warnings).toMatch(/1 elbow arrow/);
  });

  it('keeps text alignment and rotation, anchored like Excalidraw', () => {
    const c = get('centered') as TextElement;
    expect(c.textAlign).toBe('center');
    expect(c.x + c.width / 2).toBeCloseTo(200);
    expect(c.angle).toBeCloseTo(0.3);
    const r = get('right') as TextElement;
    expect(r.textAlign).toBe('right');
    expect(r.x + r.width).toBeCloseTo(200);
  });

  it('warns about frames and links instead of dropping them silently', () => {
    expect(get('frame1')).toBeUndefined();
    expect(warnings).toMatch(/1 frame\(s\) skipped/);
    expect(warnings).toMatch(/1 link\(s\)/);
  });
});

describe('Excalidraw images', () => {
  const dataURL = 'data:image/png;base64,iVBORw0KGgo=';
  const img = (id: string, fileId: string, extra: Record<string, unknown> = {}) => ({
    id,
    type: 'image',
    x: 0,
    y: 0,
    width: 40,
    height: 30,
    fileId,
    angle: 0.25,
    ...extra,
  });
  const scene = parseScene(
    JSON.stringify({
      type: 'excalidraw',
      elements: [
        img('a', 'f1'),
        img('b', 'missing'),
        img('c', 'f1', { scale: [-1, 1], crop: { x: 0, y: 0 } }),
      ],
      files: {
        f1: { mimeType: 'image/png', id: 'f1', dataURL, created: 1 },
        unused: { mimeType: 'image/png', dataURL },
      },
    }),
  );

  it('imports images with their picture data and rotation', () => {
    expect(scene.elements.find((e) => e.id === 'a')).toMatchObject({
      type: 'image',
      fileId: 'f1',
      angle: 0.25,
    });
    expect(scene.files).toEqual({ f1: { mimeType: 'image/png', dataURL } });
  });

  it('warns about images without data, flips and crops', () => {
    const w = scene.warnings.join(' | ');
    expect(scene.elements.find((e) => e.id === 'b')).toBeUndefined();
    expect(w).toMatch(/1 image\(s\) skipped because the file has no picture data/);
    expect(w).toMatch(/1 flipped image/);
    expect(w).toMatch(/1 cropped image/);
  });
});
