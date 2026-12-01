// Images: a cache of decoded pictures for drawing, and turning picked / pasted / dropped
// image files into board files (downscaled, stored as data: URLs, keyed by content hash).

import { newId } from './elements';
import type { BinaryFile, BinaryFiles, WhiteboardElement } from './types';

/** Longest side (in pixels) an inserted image is stored at. Bigger pictures are scaled down. */
export const MAX_IMAGE_SIDE = 2000;

interface CacheEntry {
  img: HTMLImageElement;
  dataURL: string;
  ready: boolean;
}

const cache = new Map<string, CacheEntry>();
const listeners = new Set<() => void>();

/** Called whenever a picture finishes decoding (so the canvas can redraw). */
export function onImageLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The decoded picture for `fileId`, or null while it is still loading (or missing).
 * Starts loading on first use.
 */
export function getLoadedImage(fileId: string, file: BinaryFile | undefined): HTMLImageElement | null {
  if (!file || typeof Image === 'undefined') return null;
  let entry = cache.get(fileId);
  if (!entry || entry.dataURL !== file.dataURL) {
    const img = new Image();
    const created: CacheEntry = { img, dataURL: file.dataURL, ready: false };
    img.onload = () => {
      created.ready = true;
      for (const l of listeners) l();
    };
    img.src = file.dataURL;
    cache.set(fileId, created);
    entry = created;
  }
  return entry.ready ? entry.img : null;
}

/** Wait until every picture used by `elements` is decoded (before exporting a PNG). */
export async function preloadImages(
  elements: readonly WhiteboardElement[],
  files: BinaryFiles,
): Promise<void> {
  await Promise.all(
    elements.map(async (el) => {
      if (el.type !== 'image' || !files[el.fileId]) return;
      getLoadedImage(el.fileId, files[el.fileId]);
      const entry = cache.get(el.fileId);
      if (!entry || entry.ready) return;
      try {
        await entry.img.decode();
        entry.ready = true;
      } catch {
        // Broken picture: it is drawn as a placeholder.
      }
    }),
  );
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/');
}

function readAsDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image'));
    reader.readAsDataURL(blob);
  });
}

async function decode(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    throw new Error('This file is not an image the browser can show');
  }
  return img;
}

/** A content hash, so the same picture pasted twice is stored once. */
export async function fileIdFor(dataURL: string): Promise<string> {
  try {
    const bytes = new TextEncoder().encode(dataURL);
    const hash = await crypto.subtle.digest('SHA-1', bytes);
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return newId(); // no WebCrypto (non-secure context): random id
  }
}

export interface PreparedImage {
  fileId: string;
  file: BinaryFile;
  /** Size of the stored picture in pixels. */
  width: number;
  height: number;
}

/** Read an image file, scaling it down if its longest side is over MAX_IMAGE_SIDE. */
export async function prepareImage(blob: Blob): Promise<PreparedImage> {
  let dataURL = await readAsDataURL(blob);
  let mimeType = blob.type || 'image/png';
  const img = await decode(dataURL);
  let width = img.naturalWidth || 300;
  let height = img.naturalHeight || 150;
  const longest = Math.max(width, height);
  if (mimeType !== 'image/svg+xml' && longest > MAX_IMAGE_SIDE) {
    const scale = MAX_IMAGE_SIDE / longest;
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not resize the image');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    // Photos stay JPEG (much smaller); everything else becomes PNG to keep transparency.
    mimeType = mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    dataURL = canvas.toDataURL(mimeType, 0.9);
  }
  return { fileId: await fileIdFor(dataURL), file: { mimeType, dataURL }, width, height };
}

/** Only the files that `elements` use (unused pictures are not saved). */
export function usedFiles(
  elements: readonly WhiteboardElement[],
  files: BinaryFiles,
): Record<string, BinaryFile> {
  const used: Record<string, BinaryFile> = {};
  for (const el of elements) {
    if (el.type === 'image' && files[el.fileId]) used[el.fileId] = files[el.fileId];
  }
  return used;
}
