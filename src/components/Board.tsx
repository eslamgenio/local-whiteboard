import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { commitTextEditing } from '../actions';
import { store, useAppState } from '../appStore';
import { isShape, shapeCenter, worldToScreen } from '../geometry';
import { onImageLoaded } from '../images';
import { attachInteractions } from '../interactions';
import { BACKGROUND, renderScene } from '../render';
import { labelMaxWidth } from '../scene';
import { LINE_HEIGHT, fontFamily, measureText, wrapText } from '../text';
import type { ShapeElement, TextEditing, Viewport } from '../types';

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
        bindingHighlightId: s.bindingHighlightId,
        grid: s.gridOn,
        hiddenId: s.editingText?.id,
        background: BACKGROUND,
        files: s.files,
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
    const stopImages = onImageLoaded(schedule); // redraw when a picture finishes decoding
    const detach = attachInteractions(canvas, store);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      unsubscribe();
      stopImages();
      detach();
    };
  }, []);

  return <canvas ref={ref} className="board" data-testid="whiteboard-canvas" />;
}

/** On-canvas <textarea> used while typing text. */
export function TextEditor() {
  const { editingText, viewport, elements } = useAppState();
  if (!editingText) return null;
  const found = editingText.containerId
    ? elements.find((el) => el.id === editingText.containerId)
    : undefined;
  const container = found && isShape(found) ? found : undefined;
  return (
    <TextEditorField key={editingText.id} editing={editingText} viewport={viewport} container={container} />
  );
}

function TextEditorField({
  editing,
  viewport,
  container,
}: {
  editing: TextEditing;
  viewport: Viewport;
  /** Set when typing a label inside a shape: the editor is centered and wraps. */
  container?: ShapeElement;
}) {
  const [value, setValue] = useState(editing.text);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Focus immediately (before the browser handles the next key press), so fast typing
  // right after Enter / a click never leaks into tool shortcuts.
  useLayoutEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const { fontSize, sketchy } = editing;
  let box: { x: number; y: number; width: number; height: number };
  /** Rotation pivot inside the editor box (world units), for rotated text and labels. */
  let pivot: [number, number];
  if (container) {
    const maxWidth = labelMaxWidth(container, fontSize);
    const size = measureText(wrapText(value || ' ', fontSize, sketchy, maxWidth), fontSize, sketchy);
    const [cx, cy] = shapeCenter(container);
    box = { x: cx - maxWidth / 2, y: cy - size.height / 2, width: maxWidth, height: size.height };
    pivot = [maxWidth / 2, size.height / 2];
  } else {
    const size = measureText(value || ' ', fontSize, sketchy);
    box = { x: editing.x, y: editing.y, width: size.width + fontSize, height: size.height };
    pivot = [size.width / 2, size.height / 2];
  }
  const angle = container ? (container.angle ?? 0) : (editing.angle ?? 0);
  const [left, top] = worldToScreen([box.x, box.y], viewport);

  return (
    <textarea
      ref={ref}
      data-text-editor
      className="text-editor"
      aria-label="Text"
      spellCheck={false}
      wrap={container ? 'soft' : 'off'}
      value={value}
      style={{
        left,
        top,
        fontSize: fontSize * viewport.zoom,
        fontFamily: fontFamily(sketchy),
        lineHeight: LINE_HEIGHT,
        color: editing.color,
        width: box.width * viewport.zoom,
        height: box.height * viewport.zoom,
        textAlign: container ? 'center' : (editing.textAlign ?? 'left'),
        transform: angle ? `rotate(${angle}rad)` : undefined,
        transformOrigin: `${pivot[0] * viewport.zoom}px ${pivot[1] * viewport.zoom}px`,
        whiteSpace: container ? 'pre-wrap' : 'pre',
        overflowWrap: container ? 'break-word' : 'normal',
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
