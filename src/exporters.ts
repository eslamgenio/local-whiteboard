// Export the board as PNG or SVG.

import { getCommonBounds } from './geometry';
import { BACKGROUND, freedrawPath, generator, getDrawables, renderScene, textLineTop } from './render';
import { fontFamily } from './text';
import type { Bounds, WhiteboardElement } from './types';

export const EXPORT_PADDING = 24;

function exportBounds(elements: readonly WhiteboardElement[]): Bounds {
  const b = getCommonBounds(elements) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return {
    minX: b.minX - EXPORT_PADDING,
    minY: b.minY - EXPORT_PADDING,
    maxX: b.maxX + EXPORT_PADDING,
    maxY: b.maxY + EXPORT_PADDING,
  };
}

/** Draws the elements onto a new canvas at `scale`x resolution with a white background. */
export function exportToCanvas(elements: readonly WhiteboardElement[], scale = 2): HTMLCanvasElement {
  const b = exportBounds(elements);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((b.maxX - b.minX) * scale));
  canvas.height = Math.max(1, Math.ceil((b.maxY - b.minY) * scale));
  renderScene(canvas, elements, {
    viewport: { zoom: scale, offsetX: -b.minX * scale, offsetY: -b.minY * scale },
    dpr: 1,
    background: BACKGROUND,
  });
  return canvas;
}

export function exportToPngBlob(elements: readonly WhiteboardElement[]): Promise<Blob> {
  const canvas = exportToCanvas(elements);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
  });
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** A standalone SVG document for the elements. */
export function exportToSvg(elements: readonly WhiteboardElement[]): string {
  const b = exportBounds(elements);
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  const parts: string[] = [];

  for (const el of elements) {
    const inner: string[] = [];
    if (el.type === 'text') {
      const centered = el.textAlign === 'center';
      el.text.split('\n').forEach((line, i) => {
        inner.push(
          `<text x="${centered ? el.width / 2 : 0}" y="${textLineTop(i, el.fontSize)}" ` +
            `font-size="${el.fontSize}" font-family="${escapeXml(fontFamily(el.sketchy))}" ` +
            `fill="${escapeXml(el.strokeColor)}" text-anchor="${centered ? 'middle' : 'start'}" ` +
            `dominant-baseline="text-before-edge" xml:space="preserve">${escapeXml(line)}</text>`,
        );
      });
    } else if (el.type === 'freedraw') {
      inner.push(
        `<path d="${freedrawPath(el.points)}" fill="none" stroke="${escapeXml(el.strokeColor)}" ` +
          `stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    } else {
      for (const drawable of getDrawables(el)) {
        for (const p of generator.toPaths(drawable)) {
          inner.push(
            `<path d="${p.d}" stroke="${escapeXml(p.stroke)}" stroke-width="${p.strokeWidth}" ` +
              `fill="${escapeXml(p.fill ?? 'none')}" stroke-linecap="round" stroke-linejoin="round"/>`,
          );
        }
      }
    }
    parts.push(`<g transform="translate(${el.x} ${el.y})">${inner.join('')}</g>`);
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${b.minX} ${b.minY} ${width} ${height}">` +
    `<rect x="${b.minX}" y="${b.minY}" width="${width}" height="${height}" fill="${BACKGROUND}"/>` +
    parts.join('') +
    `</svg>`
  );
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
