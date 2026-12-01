import { describe, expect, it } from 'vitest';
import { Store } from './store';
import type { ShapeElement } from './types';

const el = (id: string): ShapeElement => ({
  id,
  type: 'rectangle',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  strokeColor: '#000',
  fillColor: 'transparent',
  strokeWidth: 2,
  sketchy: false,
  seed: 1,
});

describe('Store history', () => {
  it('commit / undo / redo', () => {
    const s = new Store();
    s.commit([el('a')]);
    s.commit([el('a'), el('b')]);
    expect(s.getState().canUndo).toBe(true);

    s.undo();
    expect(s.getState().elements.map((e) => e.id)).toEqual(['a']);
    expect(s.getState().canRedo).toBe(true);

    s.redo();
    expect(s.getState().elements.map((e) => e.id)).toEqual(['a', 'b']);
  });

  it('temporary changes are not history steps until committed', () => {
    const s = new Store();
    s.commit([el('a')]);
    s.setElements([el('a'), el('draft')]);
    expect(s.getCommitted().length).toBe(1);
    s.revert();
    expect(s.getState().elements.map((e) => e.id)).toEqual(['a']);
  });

  it('a new commit clears the redo stack', () => {
    const s = new Store();
    s.commit([el('a')]);
    s.undo();
    s.commit([el('b')]);
    expect(s.getState().canRedo).toBe(false);
  });

  it('committing the same elements twice adds no history step', () => {
    const s = new Store();
    const els = [el('a')];
    s.commit(els);
    s.commit(els);
    s.undo();
    expect(s.getState().elements).toEqual([]);
    expect(s.getState().canUndo).toBe(false);
  });

  it('undo drops selected ids that no longer exist', () => {
    const s = new Store();
    s.commit([el('a')]);
    s.commit([el('a'), el('b')]);
    s.setSelection(['a', 'b']);
    s.undo();
    expect(s.getState().selectedIds).toEqual(['a']);
  });

  it('notifies subscribers', () => {
    const s = new Store();
    let calls = 0;
    const unsubscribe = s.subscribe(() => calls++);
    s.setTool('rectangle');
    unsubscribe();
    s.setTool('select');
    expect(calls).toBe(1);
  });
});
