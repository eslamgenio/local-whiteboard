import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Import fidelity features in the UI: rotation handle, rotated hit-testing, the new style
// controls (stroke/fill style, edges, arrowheads, opacity, text align), and opening an
// Excalidraw file that uses them.

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  angle?: number;
  strokeStyle?: string;
  fillStyle?: string;
  rounded?: boolean;
  opacity?: number;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  textAlign?: string;
}

async function state(page: Page): Promise<{ elements: El[]; selectedIds: string[] }> {
  return page.evaluate(() => {
    const s = (
      window as unknown as { __whiteboard: { getState(): { elements: El[]; selectedIds: string[] } } }
    ).__whiteboard.getState();
    return JSON.parse(JSON.stringify({ elements: s.elements, selectedIds: s.selectedIds }));
  });
}

async function drag(page: Page, from: [number, number], to: [number, number], shift = false) {
  await page.mouse.move(...from);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('rotate with the rotation handle; the rotated shape is hit where it is drawn', async ({ page }) => {
  await page.keyboard.press('r');
  await drag(page, [400, 300], [600, 400]); // 200 x 100, centered on (500, 350), stays selected
  // The rotation handle sits above the top edge (4px selection padding + 22px).
  await drag(page, [500, 274], [650, 350], true); // to the right of the center: a quarter turn
  let s = await state(page);
  expect(s.elements[0].angle).toBeCloseTo(Math.PI / 2, 3);

  // Now upright: 100 wide, 200 tall (x 450..550, y 250..450). Its top edge is at y = 250,
  // where the unrotated rectangle had nothing.
  await page.keyboard.press('Escape');
  await page.mouse.click(500, 251);
  s = await state(page);
  expect(s.selectedIds).toEqual([s.elements[0].id]);
  await page.keyboard.press('Escape');
  await page.mouse.click(420, 301); // old top-left corner: empty now
  expect((await state(page)).selectedIds).toEqual([]);

  await page.keyboard.press('Control+z');
  expect((await state(page)).elements[0].angle).toBeUndefined();
});

test('style panel: stroke style, fill style, edges, opacity', async ({ page }) => {
  await page.keyboard.press('r');
  await drag(page, [400, 300], [600, 400]);
  await page.getByRole('button', { name: 'Background Light blue' }).click();
  await page.getByRole('button', { name: 'Stroke Dashed' }).click();
  await page.getByRole('button', { name: 'Fill Cross' }).click();
  await page.getByRole('button', { name: 'Round edges' }).click();
  // Drag the opacity slider from 100% to about 60%: one undo step for the whole drag.
  const box = (await page.getByRole('slider', { name: 'Opacity' }).boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 4 });
  await page.mouse.move(box.x + box.width * 0.6, y, { steps: 4 });
  await page.mouse.up();
  const el = (await state(page)).elements[0];
  expect(el).toMatchObject({ strokeStyle: 'dashed', fillStyle: 'cross-hatch', rounded: true, opacity: 60 });
  await page.keyboard.press('Control+z');
  expect((await state(page)).elements[0].opacity).toBeUndefined();
});

test('arrowheads at both ends and of several kinds', async ({ page }) => {
  await page.keyboard.press('a');
  await drag(page, [300, 300], [600, 300]);
  await page.getByRole('combobox', { name: 'Start arrowhead' }).selectOption('triangle');
  await page.getByRole('combobox', { name: 'End arrowhead' }).selectOption('bar');
  expect((await state(page)).elements[0]).toMatchObject({ startArrowhead: 'triangle', endArrowhead: 'bar' });
  await page.getByRole('combobox', { name: 'End arrowhead' }).selectOption('none');
  expect((await state(page)).elements[0].endArrowhead).toBeNull();
});

test('free text alignment keeps the chosen edge in place', async ({ page }) => {
  await page.keyboard.press('t');
  await page.mouse.click(400, 300);
  await page.keyboard.type('Hello');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.mouse.click(420, 300);
  const before = (await state(page)).elements[0];
  await page.getByRole('button', { name: 'Align text Right' }).click();
  await page.getByRole('button', { name: 'Font size XL' }).click();
  const after = (await state(page)).elements[0];
  expect(after.textAlign).toBe('right');
  expect(after.x + after.width!).toBeCloseTo(before.x + before.width!, 0);
});

test('opening an Excalidraw file keeps dashes, rotation, arrowheads and images, and lists what was lost', async ({
  page,
}) => {
  const text = await readFile(
    fileURLToPath(new URL('./fixtures/fidelity.excalidraw', import.meta.url)),
    'utf8',
  );
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.items.add(new File([t], 'fidelity.excalidraw', { type: 'application/json' }));
    document
      .querySelector('[data-testid="whiteboard-canvas"]')!
      .dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, text);
  await expect(page.getByRole('status').filter({ hasText: 'Opened board (9 elements)' })).toContainText(
    '1 frame(s) skipped',
  );
  const els = (await state(page)).elements;
  const get = (id: string) => els.find((e) => e.id === id)!;
  expect(get('dashed')).toMatchObject({ strokeStyle: 'dashed', rounded: true, fillStyle: 'cross-hatch' });
  expect(get('dotted')).toMatchObject({ strokeStyle: 'dotted', fillStyle: 'zigzag' });
  expect(get('tilted').angle).toBeCloseTo(0.4);
  expect(get('tiltedLabel').angle).toBeCloseTo(0.4); // the label turns with its shape
  expect(get('both')).toMatchObject({ startArrowhead: 'triangle', endArrowhead: 'circle' });
  expect(get('note')).toMatchObject({ textAlign: 'center' });
  expect(get('faded').opacity).toBe(40);
  expect(get('pic')).toMatchObject({ type: 'image' });
});
