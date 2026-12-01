import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Images: insert from disk, paste, drop, resize with aspect ratio, copy/duplicate,
// export, autosave (only used pictures are kept) and the "too big for autosave" notice.

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fileId?: string;
}
interface Snapshot {
  elements: El[];
  selectedIds: string[];
  files: Record<string, { mimeType: string; dataURL: string }>;
}

const PICTURE = fileURLToPath(new URL('./fixtures/picture.png', import.meta.url)); // 40 x 30 px

async function board(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as unknown as { __whiteboard: { getState(): Snapshot } }).__whiteboard.getState();
    return JSON.parse(JSON.stringify({ elements: s.elements, selectedIds: s.selectedIds, files: s.files }));
  });
}

async function insertFromDisk(page: Page) {
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: 'Insert image' }).click(),
  ]);
  await chooser.setFiles(PICTURE);
  await expect.poll(async () => (await board(page)).elements.length).toBe(1);
  return (await board(page)).elements[0];
}

/** Make a PNG of the given size inside the page and hand it to `use` as a File (via DataTransfer). */
async function dispatchImage(
  page: Page,
  kind: 'paste' | 'drop',
  width: number,
  height: number,
  at = [640, 400],
) {
  await page.evaluate(
    async ([k, w, h, x, y]) => {
      const canvas = document.createElement('canvas');
      canvas.width = w as number;
      canvas.height = h as number;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#1971c2';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
      if (k === 'paste') {
        document.body.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        );
      } else {
        const target = document.querySelector('[data-testid="whiteboard-canvas"]')!;
        const opts = {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
          clientX: x as number,
          clientY: y as number,
        };
        target.dispatchEvent(new DragEvent('dragover', opts));
        target.dispatchEvent(new DragEvent('drop', opts));
      }
    },
    [kind, width, height, at[0], at[1]] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('insert an image from disk, resize it keeping its proportions, export it', async ({ page }) => {
  const img = await insertFromDisk(page);
  expect(img).toMatchObject({ type: 'image', width: 40, height: 30 });
  const s = await board(page);
  expect(s.files[img.fileId!].dataURL).toMatch(/^data:image\/png;base64,/);
  expect(s.selectedIds).toEqual([img.id]);

  // Drag the bottom-right handle to the right only: the height follows (aspect ratio kept).
  const v = await page.evaluate(
    () =>
      (
        window as unknown as {
          __whiteboard: { getState(): { viewport: { offsetX: number; offsetY: number; zoom: number } } };
        }
      ).__whiteboard.getState().viewport,
  );
  const se: [number, number] = [
    (img.x + img.width) * v.zoom + v.offsetX + 4,
    (img.y + img.height) * v.zoom + v.offsetY + 4,
  ];
  await page.mouse.move(...se);
  await page.mouse.down();
  await page.mouse.move(se[0] + 80, se[1], { steps: 6 });
  await page.mouse.up();
  const resized = (await board(page)).elements[0];
  expect(resized.width).toBeCloseTo(120, 0);
  expect(resized.height).toBeCloseTo(90, 0);

  const [svg] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export SVG' }).click(),
  ]);
  expect(await readFile(await svg.path(), 'utf8')).toContain('<image href="data:image/png;base64,');

  const [png] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export PNG' }).click(),
  ]);
  expect((await readFile(await png.path())).subarray(1, 4).toString()).toBe('PNG');
});

test('paste a big screenshot: it is scaled down to 2000px before storing', async ({ page }) => {
  await dispatchImage(page, 'paste', 3000, 1000);
  await expect.poll(async () => (await board(page)).elements.length).toBe(1);
  const s = await board(page);
  const size = await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  }, s.files[s.elements[0].fileId!].dataURL);
  expect(size).toEqual([2000, 667]);
  // Shown at the same proportions.
  expect(s.elements[0].width / s.elements[0].height).toBeCloseTo(3, 1);
});

test('drop an image on the canvas: it lands where it was dropped', async ({ page }) => {
  await dispatchImage(page, 'drop', 100, 60, [500, 300]);
  await expect.poll(async () => (await board(page)).elements.length).toBe(1);
  const el = (await board(page)).elements[0];
  // Default viewport: screen = world, and the picture is centered on the drop point.
  expect(el.x + el.width / 2).toBeCloseTo(500, 0);
  expect(el.y + el.height / 2).toBeCloseTo(300, 0);
});

test('duplicate and copy/paste keep the picture; autosave keeps only used pictures', async ({ page }) => {
  const img = await insertFromDisk(page);
  await page.keyboard.press('Control+d');
  let s = await board(page);
  expect(s.elements).toHaveLength(2);
  expect(s.elements[1].fileId).toBe(img.fileId);

  // Copy puts the picture data on the clipboard together with the elements.
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.body.dispatchEvent(
      new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }),
    );
    return data.getData('text/plain');
  });
  expect(JSON.parse(copied).files[img.fileId!].dataURL).toMatch(/^data:image\/png/);

  // Survives a reload (autosave includes the picture).
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  s = await board(page);
  expect(s.elements).toHaveLength(2);
  expect(Object.keys(s.files)).toEqual([img.fileId]);

  // Delete both: the autosaved board no longer carries the picture.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('local-whiteboard:scene') ?? '{}'));
  expect(saved.elements).toEqual([]);
  expect(saved.files).toBeUndefined();
});

test('a one-time notice when the board is too big for browser autosave', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'local-whiteboard:scene' && value.includes('data:image')) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return original.call(this, key, value);
    };
  });
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  await insertFromDisk(page);
  await expect(page.getByRole('status')).toContainText('too big for the browser');
});
