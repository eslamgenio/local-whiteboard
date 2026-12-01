import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// The dev build exposes the store as window.__whiteboard so tests can check
// what is on the canvas (a canvas has no DOM to inspect).
interface Snapshot {
  elements: {
    id: string;
    type: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
    text?: string;
    strokeColor: string;
    points?: number[][];
  }[];
  selectedIds: string[];
  viewport: { offsetX: number; offsetY: number; zoom: number };
  tool: string;
}

async function board(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as unknown as { __whiteboard: { getState(): Snapshot } }).__whiteboard.getState();
    return JSON.parse(
      JSON.stringify({
        elements: s.elements,
        selectedIds: s.selectedIds,
        viewport: s.viewport,
        tool: s.tool,
      }),
    );
  });
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

async function drawRect(page: Page, from: [number, number], to: [number, number]) {
  await page.keyboard.press('r');
  await drag(page, from, to);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('draws a rectangle with the toolbar and returns to Select', async ({ page }) => {
  await page.getByRole('button', { name: 'Rectangle' }).click();
  await drag(page, [400, 300], [600, 420]);
  const s = await board(page);
  expect(s.elements).toHaveLength(1);
  expect(s.elements[0]).toMatchObject({ type: 'rectangle', x: 400, y: 300, width: 200, height: 120 });
  expect(s.tool).toBe('select');
  expect(s.selectedIds).toEqual([s.elements[0].id]);
});

test('every drawing tool creates its element type', async ({ page }) => {
  await page.keyboard.press('o');
  await drag(page, [300, 300], [400, 380]);
  await page.keyboard.press('a');
  await drag(page, [450, 300], [600, 380]);
  await page.keyboard.press('l');
  await drag(page, [650, 300], [800, 380]);
  await page.keyboard.press('p');
  await drag(page, [300, 500], [500, 600]);
  const s = await board(page);
  expect(s.elements.map((e) => e.type)).toEqual(['ellipse', 'arrow', 'line', 'freedraw']);
  expect(s.elements[3].points!.length).toBeGreaterThan(3);
});

test('a click with a shape tool (no drag) creates nothing', async ({ page }) => {
  await page.keyboard.press('r');
  await page.mouse.click(500, 400);
  expect((await board(page)).elements).toHaveLength(0);
});

test('select, move and delete an element', async ({ page }) => {
  await drawRect(page, [400, 300], [600, 400]);
  await page.keyboard.press('Escape');
  expect((await board(page)).selectedIds).toEqual([]);

  // Unfilled shapes are grabbed by their outline (left edge here).
  await drag(page, [400, 350], [500, 400]);
  let s = await board(page);
  expect(s.elements[0]).toMatchObject({ x: 500, y: 350 });
  expect(s.selectedIds).toHaveLength(1);

  await page.keyboard.press('Delete');
  s = await board(page);
  expect(s.elements).toHaveLength(0);
});

test('resize with a corner handle', async ({ page }) => {
  await drawRect(page, [400, 300], [600, 400]);
  // The bottom-right handle sits 4px outside the corner.
  await drag(page, [604, 404], [704, 454]);
  const s = await board(page);
  expect(s.elements[0]).toMatchObject({ x: 400, y: 300, width: 300, height: 150 });
});

test('box select, duplicate and select all', async ({ page }) => {
  await drawRect(page, [300, 300], [400, 400]);
  await drawRect(page, [500, 300], [600, 400]);
  await page.keyboard.press('Escape');

  await drag(page, [250, 250], [650, 450]);
  expect((await board(page)).selectedIds).toHaveLength(2);

  await page.keyboard.press('Control+d');
  let s = await board(page);
  expect(s.elements).toHaveLength(4);
  expect(s.selectedIds).toHaveLength(2);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  s = await board(page);
  expect(s.selectedIds).toHaveLength(4);
});

test('undo and redo', async ({ page }) => {
  await drawRect(page, [400, 300], [600, 400]);
  await page.keyboard.press('Control+z');
  expect((await board(page)).elements).toHaveLength(0);
  await page.keyboard.press('Control+y');
  expect((await board(page)).elements).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect((await board(page)).elements).toHaveLength(0);
  await page.getByRole('button', { name: 'Redo' }).click();
  expect((await board(page)).elements).toHaveLength(1);
});

test('create and edit text', async ({ page }) => {
  await page.keyboard.press('t');
  await page.mouse.click(400, 300);
  const editor = page.getByRole('textbox', { name: 'Text' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Hello');
  await page.keyboard.press('Enter');
  await page.keyboard.type('world');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();

  let s = await board(page);
  expect(s.elements).toHaveLength(1);
  expect(s.elements[0]).toMatchObject({ type: 'text', text: 'Hello\nworld' });

  // Double-click the text to edit it.
  const t = s.elements[0];
  await page.mouse.dblclick(t.x + 10, t.y + 10);
  await expect(editor).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Changed');
  await page.mouse.click(900, 600); // clicking the canvas finishes editing
  s = await board(page);
  expect(s.elements[0].text).toBe('Changed');
});

test('change the stroke color of the selection', async ({ page }) => {
  await drawRect(page, [400, 300], [600, 400]);
  await page.getByRole('button', { name: 'Stroke Red' }).click();
  expect((await board(page)).elements[0].strokeColor).toBe('#e03131');
  await page.getByRole('button', { name: 'Background Light blue' }).click();
  expect((await board(page)).elements[0]).toMatchObject({ fillColor: '#a5d8ff' });
});

test('pan and zoom', async ({ page }) => {
  await page.mouse.move(640, 400);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  let s = await board(page);
  expect(s.viewport.zoom).toBeGreaterThan(1);

  await page.getByRole('button', { name: 'Reset zoom' }).click();
  s = await board(page);
  expect(s.viewport.zoom).toBe(1);

  await page.mouse.move(640, 400); // back over the canvas (the click left it on the button)
  await page.mouse.wheel(0, 100);
  s = await board(page);
  expect(s.viewport.offsetY).toBeLessThan(0);

  // Hand tool drag pans too.
  await page.keyboard.press('h');
  const before = (await board(page)).viewport;
  await drag(page, [600, 400], [700, 450]);
  const after = (await board(page)).viewport;
  expect(after.offsetX - before.offsetX).toBeCloseTo(100);
  expect(after.offsetY - before.offsetY).toBeCloseTo(50);
});

test('autosave restores the board after reload', async ({ page }) => {
  await drawRect(page, [400, 300], [600, 400]);
  await page.waitForTimeout(600); // autosave is debounced
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  expect((await board(page)).elements).toHaveLength(1);
});

test.describe('files', () => {
  // Force the download / <input type=file> fallback so no native dialog opens.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
      Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
    });
    await page.reload();
    await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  });

  test('save to a file, clear, then open it again', async ({ page }) => {
    await drawRect(page, [400, 300], [600, 400]);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('board.whiteboard.json');
    const path = await download.path();
    const content = await readFile(path, 'utf8');
    expect(JSON.parse(content).type).toBe('local-whiteboard');

    await page.getByRole('button', { name: 'Clear board' }).click();
    expect((await board(page)).elements).toHaveLength(0);

    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open', exact: true }).click(),
    ]);
    await chooser.setFiles(path);
    await expect.poll(async () => (await board(page)).elements.length).toBe(1);
  });

  test('export PNG and SVG', async ({ page }) => {
    await drawRect(page, [400, 300], [600, 400]);
    await page.keyboard.press('Escape');

    const [png] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export PNG' }).click(),
    ]);
    expect(png.suggestedFilename()).toBe('board.png');
    const pngBytes = await readFile(await png.path());
    expect(pngBytes.subarray(1, 4).toString()).toBe('PNG');

    const [svg] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export SVG' }).click(),
    ]);
    expect(svg.suggestedFilename()).toBe('board.svg');
    expect(await readFile(await svg.path(), 'utf8')).toContain('<svg');
  });
});

test('screenshot of a sample board', async ({ page }) => {
  await drawRect(page, [380, 220], [580, 340]);
  await page.getByRole('button', { name: 'Background Light blue' }).click();
  await page.keyboard.press('o');
  await drag(page, [700, 220], [880, 340]);
  await page.getByRole('button', { name: 'Background Light yellow' }).click();
  await page.keyboard.press('a');
  await drag(page, [590, 280], [690, 280]);
  await page.keyboard.press('t');
  await page.mouse.click(420, 270);
  await page.keyboard.type('Idea');
  await page.keyboard.press('Escape');
  await page.keyboard.press('p');
  await drag(page, [400, 450], [600, 520]);
  await page.keyboard.press('l');
  await drag(page, [700, 450], [880, 520]);
  await page.keyboard.press('v');
  await page.mouse.click(880, 520); // select the line so selection UI shows
  await page.screenshot({ path: 'test-results/sample-board.png' });
});
