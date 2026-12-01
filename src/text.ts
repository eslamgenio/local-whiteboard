// Text measurement shared by the renderer, the editor and the geometry code.

export const LINE_HEIGHT = 1.25;

export function fontFamily(sketchy: boolean): string {
  return sketchy
    ? '"Segoe Print", "Comic Sans MS", "Bradley Hand", cursive'
    : '"Segoe UI", system-ui, -apple-system, sans-serif';
}

export function fontString(fontSize: number, sketchy: boolean): string {
  return `${fontSize}px ${fontFamily(sketchy)}`;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) {
    measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  }
  return measureCtx;
}

/** Size of a (possibly multi-line) text block in world units. */
export function measureText(
  text: string,
  fontSize: number,
  sketchy: boolean,
): { width: number; height: number } {
  const lines = text.split('\n');
  const ctx = getMeasureContext();
  let width = 0;
  for (const line of lines) {
    let w: number;
    if (ctx) {
      ctx.font = fontString(fontSize, sketchy);
      w = ctx.measureText(line).width;
    } else {
      // Fallback when no canvas is available (unit tests in Node).
      w = line.length * fontSize * 0.6;
    }
    width = Math.max(width, w);
  }
  return { width, height: lines.length * fontSize * LINE_HEIGHT };
}
