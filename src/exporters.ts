// Export the board as PNG or SVG.

import { alphaOf } from './elements';
import { angleOf, elementCenter, getCommonBounds } from './geometry';
import {
  BACKGROUND,
  freedrawPath,
  generator,
  getDrawables,
  renderScene,
  textAnchorX,
  textLineTop,
  type Drawable,
} from './render';
import { preloadImages } from './images';
import { fontFamily } from './text';
import type { BinaryFiles, Bounds, WhiteboardElement } from './types';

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

/**
 * Draws the elements onto a new canvas at `scale`x resolution with a white background.
 * Pictures must already be decoded (see preloadImages), or they are drawn as placeholders.
 */
export function exportToCanvas(
  elements: readonly WhiteboardElement[],
  files: BinaryFiles = {},
  scale = 2,
): HTMLCanvasElement {
  const b = exportBounds(elements);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((b.maxX - b.minX) * scale));
  canvas.height = Math.max(1, Math.ceil((b.maxY - b.minY) * scale));
  renderScene(canvas, elements, {
    viewport: { zoom: scale, offsetX: -b.minX * scale, offsetY: -b.minY * scale },
    dpr: 1,
    background: BACKGROUND,
    files,
  });
  return canvas;
}

export async function exportToPngBlob(
  elements: readonly WhiteboardElement[],
  files: BinaryFiles = {},
): Promise<Blob> {
  await preloadImages(elements, files);
  const canvas = exportToCanvas(elements, files);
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

/** SVG <path>s for one rough.js drawable: outline (possibly dashed), solid fill or hachure lines. */
function drawableToSvg(drawable: Drawable): string[] {
  const o = drawable.options;
  return drawable.sets.map((set) => {
    const d = generator.opsToPath(set);
    if (set.type === 'fillPath') {
      return `<path d="${d}" stroke="none" fill="${escapeXml(o.fill ?? 'none')}"/>`;
    }
    if (set.type === 'fillSketch') {
      const weight = o.fillWeight && o.fillWeight > 0 ? o.fillWeight : o.strokeWidth / 2;
      return (
        `<path d="${d}" stroke="${escapeXml(o.fill ?? 'none')}" stroke-width="${weight}" ` +
        `fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
    const dash = o.strokeLineDash?.length ? ` stroke-dasharray="${o.strokeLineDash.join(' ')}"` : '';
    return (
      `<path d="${d}" stroke="${escapeXml(o.stroke)}" stroke-width="${o.strokeWidth}"${dash} ` +
      `fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  });
}

/** A standalone SVG document for the elements. */
export function exportToSvg(elements: readonly WhiteboardElement[], files: BinaryFiles = {}): string {
  const b = exportBounds(elements);
  const width = b.maxX - b.minX;
  const height = b.maxY - b.minY;
  const parts: string[] = [];

  for (const el of elements) {
    const inner: string[] = [];
    if (el.type === 'text') {
      const anchor = el.textAlign === 'center' ? 'middle' : el.textAlign === 'right' ? 'end' : 'start';
      el.text.split('\n').forEach((line, i) => {
        inner.push(
          `<text x="${textAnchorX(el.width, el.textAlign)}" y="${textLineTop(i, el.fontSize)}" ` +
            `font-size="${el.fontSize}" font-family="${escapeXml(fontFamily(el.sketchy))}" ` +
            `fill="${escapeXml(el.strokeColor)}" text-anchor="${anchor}" ` +
            `dominant-baseline="text-before-edge" xml:space="preserve">${escapeXml(line)}</text>`,
        );
      });
    } else if (el.type === 'freedraw') {
      inner.push(
        `<path d="${freedrawPath(el.points)}" fill="none" stroke="${escapeXml(el.strokeColor)}" ` +
          `stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    } else if (el.type === 'image') {
      // The picture is embedded as a data: URL, so the SVG is self-contained.
      const file = files[el.fileId];
      inner.push(
        file
          ? `<image href="${escapeXml(file.dataURL)}" width="${el.width}" height="${el.height}" preserveAspectRatio="none"/>`
          : `<rect width="${el.width}" height="${el.height}" fill="#f1f3f5" stroke="#ced4da"/>`,
      );
    } else {
      for (const drawable of getDrawables(el)) inner.push(...drawableToSvg(drawable));
    }
    const transforms: string[] = [];
    const angle = angleOf(el);
    if (angle) {
      const [cx, cy] = elementCenter(el);
      transforms.push(`rotate(${(angle * 180) / Math.PI} ${cx} ${cy})`);
    }
    transforms.push(`translate(${el.x} ${el.y})`);
    const alpha = alphaOf(el);
    const opacity = alpha < 1 ? ` opacity="${alpha}"` : '';
    parts.push(`<g transform="${transforms.join(' ')}"${opacity}>${inner.join('')}</g>`);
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
