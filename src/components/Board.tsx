import { useEffect, useRef, useState } from 'react';
import { commitTextEditing } from '../actions';
import { store, useAppState } from '../appStore';
import { worldToScreen } from '../geometry';
import { attachInteractions } from '../interactions';
import { BACKGROUND, renderScene } from '../render';
import { LINE_HEIGHT, fontFamily, measureText } from '../text';
import type { TextEditing, Viewport } from '../types';

/** The full-screen drawing canvas. Redraws on every store change (once per frame). */
export function BoardCanvas() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const s = store.getState();
      renderScene(canvas, s.elements, {
        viewport: s.viewport,
        dpr: window.devicePixelRatio || 1,
        selectedIds: s.selectedIds,
        selectionBox: s.selectionBox,
        hiddenId: s.editingText?.id,
        background: BACKGROUND,
      });
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const resize = () => {
      // Size the canvas in device pixels so drawings stay sharp on high-DPI screens.
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      draw();
    };

    resize();
    window.addEventListener('resize', resize);
    const unsubscribe = store.subscribe(schedule);
    const detach = attachInteractions(canvas, store);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      unsubscribe();
      detach();
    };
  }, []);

  return <canvas ref={ref} className="board" data-testid="whiteboard-canvas" />;
}

/** On-canvas <textarea> used while typing text. */
export function TextEditor() {
  const { editingText, viewport } = useAppState();
  if (!editingText) return null;
  return <TextEditorField key={editingText.id} editing={editingText} viewport={viewport} />;
}

function TextEditorField({ editing, viewport }: { editing: TextEditing; viewport: Viewport }) {
  const [value, setValue] = useState(editing.text);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // Focus on the next frame so the click that opened the editor doesn't steal focus back.
    const id = requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.select();
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const [left, top] = worldToScreen([editing.x, editing.y], viewport);
  const size = measureText(value || ' ', editing.fontSize, editing.sketchy);

  return (
    <textarea
      ref={ref}
      data-text-editor
      className="text-editor"
      aria-label="Text"
      spellCheck={false}
      wrap="off"
      value={value}
      style={{
        left,
        top,
        fontSize: editing.fontSize * viewport.zoom,
        fontFamily: fontFamily(editing.sketchy),
        lineHeight: LINE_HEIGHT,
        color: editing.color,
        width: (size.width + editing.fontSize) * viewport.zoom,
        height: size.height * viewport.zoom,
      }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={(e) => commitTextEditing(store, e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation(); // don't trigger tool shortcuts while typing
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          commitTextEditing(store, e.currentTarget.value);
        }
      }}
    />
  );
}
