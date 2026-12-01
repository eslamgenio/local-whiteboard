// Text measurement and wrapping shared by the renderer, the editor and the geometry code.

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

/** Width of one line of text in world units. */
export function measureLine(line: string, fontSize: number, sketchy: boolean): number {
  const ctx = getMeasureContext();
  if (!ctx) return line.length * fontSize * 0.6; // fallback for unit tests in Node
  ctx.font = fontString(fontSize, sketchy);
  return ctx.measureText(line).width;
}

/** Size of a (possibly multi-line) text block in world units. */
export function measureText(
  text: string,
  fontSize: number,
  sketchy: boolean,
): { width: number; height: number } {
  const lines = text.split('\n');
  let width = 0;
  for (const line of lines) width = Math.max(width, measureLine(line, fontSize, sketchy));
  return { width, height: lines.length * fontSize * LINE_HEIGHT };
}

const wrapCache = new Map<string, string>();

/**
 * Word-wrap `text` so no line is wider than `maxWidth`. Existing line breaks are kept;
 * words longer than a line are split by characters.
 */
export function wrapText(text: string, fontSize: number, sketchy: boolean, maxWidth: number): string {
  const key = `${fontSize}|${sketchy}|${Math.round(maxWidth)}|${text}`;
  const cached = wrapCache.get(key);
  if (cached !== undefined) return cached;

  const fits = (s: string) => measureLine(s, fontSize, sketchy) <= maxWidth;
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const candidate = line === '' ? word : `${line} ${word}`;
      if (fits(candidate)) {
        line = candidate;
        continue;
      }
      if (line !== '') out.push(line);
      // The word alone may still be too long: break it into pieces.
      let rest = word;
      while (rest.length > 1 && !fits(rest)) {
        let cut = rest.length - 1;
        while (cut > 1 && !fits(rest.slice(0, cut))) cut--;
        out.push(rest.slice(0, cut));
        rest = rest.slice(cut);
      }
      line = rest;
    }
    out.push(line);
  }
  const result = out.join('\n');
  if (wrapCache.size > 500) wrapCache.clear();
  wrapCache.set(key, result);
  return result;
}
