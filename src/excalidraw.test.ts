import { describe, expect, it } from 'vitest';
import { parseScene } from './persistence';
import { normalizeScene } from './scene';
import type { LinearElement, ShapeElement, TextElement } from './types';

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

  it('skips deleted and unsupported elements and reports what changed', () => {
    expect(get('gone')).toBeUndefined();
    expect(get('pic')).toBeUndefined();
    expect(scene.warnings.join(' ')).toMatch(/1 unsupported/);
    expect(scene.warnings.join(' ')).toMatch(/1 rotated/);
  });

  it('maps arrowheads: none = line, start-only = reversed arrow', () => {
    expect(get('plain')?.type).toBe('line');
    const back = get('back') as LinearElement;
    expect(back.type).toBe('arrow');
    expect(back.x + back.points[1][0]).toBeCloseTo(0); // head now at the old start point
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
