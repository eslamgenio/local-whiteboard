import { describe, expect, it } from 'vitest';
import { exportToSvg } from './exporters';
import { parseScene, serializeScene } from './persistence';
import type { WhiteboardElement } from './types';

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
