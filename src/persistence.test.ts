import { describe, expect, it } from 'vitest';
import { exportToSvg } from './exporters';
import { parseScene, serializeScene } from './persistence';
import { endHead, startHead } from './elements';
import type { LinearElement, WhiteboardElement } from './types';

const base = { strokeColor: '#1e1e1e', fillColor: 'transparent', strokeWidth: 2, sketchy: true, seed: 42 };
const elements: WhiteboardElement[] = [
  { id: 'r', type: 'rectangle', x: 0, y: 0, width: 100, height: 50, ...base },
  { id: 'e', type: 'ellipse', x: 150, y: 0, width: 80, height: 80, ...base, fillColor: '#a5d8ff' },
  {
    id: 'a',
    type: 'arrow',
    x: 0,
    y: 100,
    points: [
      [0, 0],
      [120, 40],
    ],
    ...base,
  },
  {
    id: 'f',
    type: 'freedraw',
    x: 0,
    y: 200,
    points: [
      [0, 0],
      [5, 5],
      [10, 3],
    ],
    ...base,
  },
  {
    id: 't',
    type: 'text',
    x: 0,
    y: 300,
    text: 'Hi <there>\n& bye',
    fontSize: 24,
    textAlign: 'left',
    width: 120,
    height: 60,
    ...base,
  },
];

describe('scene files', () => {
  it('round-trips through serialize/parse', () => {
    const viewport = { offsetX: 10, offsetY: 20, zoom: 1.5 };
    const parsed = parseScene(serializeScene(elements, viewport));
    expect(parsed.elements).toEqual(elements);
    expect(parsed.viewport).toEqual(viewport);
  });

  it('rejects files that are not boards', () => {
    expect(() => parseScene('not json')).toThrow(/not valid JSON/);
    expect(() => parseScene('{"type":"something-else","elements":[]}')).toThrow(/not a Local Whiteboard/);
  });

  it('drops invalid elements but keeps valid ones', () => {
    const text = JSON.stringify({
      type: 'local-whiteboard',
      version: 1,
      elements: [
        elements[0],
        { id: 'bad', type: 'rectangle', x: 'oops', y: 0 },
        { id: 'unknown', type: 'triangle', x: 0, y: 0 },
        {
          id: 'l',
          type: 'line',
          x: 0,
          y: 0,
          points: [
            [0, 0],
            ['x', 1],
          ],
        },
      ],
    });
    expect(parseScene(text).elements.map((e) => e.id)).toEqual(['r']);
  });
});

describe('SVG export', () => {
  it('produces an SVG document with every element and escaped text', () => {
    const svg = exportToSvg(elements);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg.match(/<g /g)?.length).toBe(elements.length);
    expect(svg).toContain('Hi &lt;there&gt;');
    expect(svg).toContain('&amp; bye');
    expect(svg).not.toContain('NaN');
  });
});

describe('file version 3 style fields', () => {
  const styled: WhiteboardElement[] = [
    {
      id: 'r',
      type: 'rectangle',
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      ...base,
      strokeStyle: 'dashed',
      fillStyle: 'cross-hatch',
      opacity: 50,
      angle: 0.5,
      rounded: true,
    },
    {
      id: 'a',
      type: 'arrow',
      x: 0,
      y: 100,
      points: [
        [0, 0],
        [50, 40],
        [120, 0],
      ],
      ...base,
      curved: true,
      startArrowhead: 'triangle',
      endArrowhead: null,
      strokeStyle: 'dotted',
    },
    { id: 't', type: 'text', x: 0, y: 300, text: 'Hi', fontSize: 20, width: 30, height: 25, textAlign: 'right', ...base },
  ];

  it('round-trips the new fields', () => {
    expect(parseScene(serializeScene(styled)).elements).toEqual(styled);
  });

  it('drops invalid values and still reads version 2 files', () => {
    const text = JSON.stringify({
      type: 'local-whiteboard',
      version: 2,
      elements: [
        {
          ...styled[0],
          strokeStyle: 'wavy',
          fillStyle: 'dots',
          opacity: 'half',
          angle: 'tilted',
          rounded: 'yes',
        },
        { ...styled[1], startArrowhead: 'crowfoot', endArrowhead: 7, curved: 1 },
        { id: 'old', type: 'arrow', x: 0, y: 0, points: [[0, 0], [10, 0]], ...base },
      ],
    });
    const [r, a, old] = parseScene(text).elements;
    for (const key of ['strokeStyle', 'fillStyle', 'opacity', 'angle', 'rounded']) expect(r).not.toHaveProperty(key);
    for (const key of ['startArrowhead', 'endArrowhead', 'curved']) expect(a).not.toHaveProperty(key);
    expect(endHead(old as LinearElement)).toBe('arrow'); // arrows from older files keep their head
    expect(startHead(old as LinearElement)).toBeNull();
  });

  it('applies a stored line rotation to its points', () => {
    const text = JSON.stringify({
      type: 'local-whiteboard',
      elements: [{ id: 'l', type: 'line', x: 0, y: 0, points: [[0, 0], [100, 0]], angle: Math.PI, ...base }],
    });
    const l = parseScene(text).elements[0] as LinearElement;
    expect(l.angle).toBeUndefined();
    expect(l.x).toBeCloseTo(100);
    expect(l.points[1][0]).toBeCloseTo(-100);
  });

  it('exports dashes, rotation, opacity and alignment to SVG', () => {
    const svg = exportToSvg(styled);
    expect(svg).toContain('stroke-dasharray="8 10"'); // dashed, stroke width 2
    expect(svg).toContain('rotate(28.6'); // 0.5 rad ≈ 28.65°
    expect(svg).toContain('opacity="0.5"');
    expect(svg).toContain('text-anchor="end"');
    expect(svg).not.toContain('NaN');
  });
});
