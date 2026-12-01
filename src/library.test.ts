import { describe, expect, it } from 'vitest';
import { cleanTitle, sortBoards, titleOf, uniqueName, type BoardEntry } from './library';

describe('board file names', () => {
  it('never reuses a taken name (case-insensitively, like Windows)', () => {
    expect(uniqueName('Plan', [])).toBe('Plan.json');
    expect(uniqueName('Plan', ['plan.JSON'])).toBe('Plan (2).json');
    expect(uniqueName('Plan', ['Plan.json', 'Plan (2).json'])).toBe('Plan (3).json');
    expect(uniqueName('Plan', ['Plan.excalidraw'])).toBe('Plan.json'); // a different file
  });

  it('cleans names Windows would refuse', () => {
    expect(cleanTitle('a/b:c*d?"e<f>g|h')).toBe('a-b-c-d--e-f-g-h');
    expect(cleanTitle('  trailing dots... ')).toBe('trailing dots');
    expect(cleanTitle('   ')).toBe('Untitled');
  });

  it('shows names without extensions, sorted naturally', () => {
    expect(titleOf('Roadmap.json')).toBe('Roadmap');
    expect(titleOf('Old.excalidraw')).toBe('Old');
    const entry = (title: string): BoardEntry => ({
      name: `${title}.json`,
      title,
      kind: 'board',
      lastModified: 0,
    });
    expect(sortBoards([entry('b10'), entry('B2'), entry('a')]).map((b) => b.title)).toEqual([
      'a',
      'B2',
      'b10',
    ]);
  });
});
