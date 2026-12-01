import { expect, test, type Page } from '@playwright/test';

// Phase 3: grouping, align/distribute, grid snapping, dark mode, installable offline app.

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  groupIds?: string[];
}
interface Snapshot {
  elements: El[];
  selectedIds: string[];
  gridOn: boolean;
  theme: string;
}

async function board(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as unknown as { __whiteboard: { getState(): Snapshot } }).__whiteboard.getState();
    return JSON.parse(
      JSON.stringify({ elements: s.elements, selectedIds: s.selectedIds, gridOn: s.gridOn, theme: s.theme }),
    );
  });
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

async function rect(page: Page, from: [number, number], to: [number, number]) {
  await page.keyboard.press('r');
  await drag(page, from, to);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('group, move together, ungroup', async ({ page }) => {
  await rect(page, [400, 300], [500, 380]);
  await rect(page, [600, 300], [700, 380]);
  await page.keyboard.press('Escape');
  await drag(page, [350, 250], [750, 450]); // box-select both
  await page.keyboard.press('Control+g');
  let s = await board(page);
  expect(s.elements[0].groupIds).toHaveLength(1);
  expect(s.elements[1].groupIds).toEqual(s.elements[0].groupIds);

  // Clicking one member selects the group; dragging moves both.
  await page.keyboard.press('Escape');
  await drag(page, [400, 340], [400, 440]);
  s = await board(page);
  expect(s.selectedIds).toHaveLength(2);
  expect(s.elements.map((e) => e.y)).toEqual([400, 400]);

  await page.getByRole('button', { name: 'Ungroup' }).click();
  await page.keyboard.press('Escape');
  await page.mouse.click(400, 440);
  s = await board(page);
  expect(s.elements[0].groupIds).toBeUndefined();
  expect(s.selectedIds).toEqual([s.elements[0].id]);
});

test('align and distribute', async ({ page }) => {
  await rect(page, [300, 250], [400, 300]);
  await rect(page, [520, 350], [580, 420]);
  await rect(page, [900, 450], [1000, 480]);
  await page.keyboard.press('Control+a');

  await page.getByRole('button', { name: 'Align left' }).click();
  let s = await board(page);
  expect(s.elements.map((e) => e.x)).toEqual([300, 300, 300]);

  await page.keyboard.press('Control+z');
  await page.getByRole('button', { name: 'Distribute horizontally' }).click();
  s = await board(page);
  const [a, b, c] = s.elements;
  const gap1 = b.x - (a.x + a.width!);
  const gap2 = c.x - (b.x + b.width!);
  expect(gap1).toBeCloseTo(gap2);

  await page.keyboard.press('Control+Shift+ArrowUp'); // align top
  s = await board(page);
  expect(s.elements.map((e) => e.y)).toEqual([250, 250, 250]);
});

test('snap to grid', async ({ page }) => {
  await page.getByRole('button', { name: 'Snap to grid' }).click();
  expect((await board(page)).gridOn).toBe(true);
  await rect(page, [403, 307], [517, 389]);
  let s = await board(page);
  const r = s.elements[0];
  for (const v of [r.x, r.y, r.width!, r.height!]) expect(v % 20).toBe(0);

  // Moving snaps the top-left corner to the grid too.
  await drag(page, [r.x, r.y + 20], [r.x + 33, r.y + 20 + 7]);
  s = await board(page);
  expect(s.elements[0].x % 20).toBe(0);
  expect(s.elements[0].y % 20).toBe(0);

  await page.keyboard.press("Control+'");
  expect((await board(page)).gridOn).toBe(false);
});

test('dark mode toggles and is remembered', async ({ page }) => {
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Alt+Shift+D');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('app manifest, icons and service worker are served', async ({ page, request }) => {
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest');
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.file_handlers[0].accept['application/vnd.excalidraw+json']).toEqual(['.excalidraw']);
  for (const path of ['/icon-192.png', '/icon-512.png', '/sw.js']) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

test('screenshot in dark mode with grid', async ({ page }) => {
  await page.getByRole('button', { name: 'Dark mode' }).click();
  await page.getByRole('button', { name: 'Snap to grid' }).click();
  await rect(page, [400, 260], [580, 360]);
  await page.getByRole('button', { name: 'Background Light blue' }).click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Dark mode');
  await page.keyboard.press('Escape');
  await page.keyboard.press('o');
  await drag(page, [700, 260], [880, 360]);
  await page.keyboard.press('a');
  await drag(page, [490, 310], [790, 310]);
  await page.keyboard.press('Escape');
  await page.mouse.move(1100, 700);
  await page.screenshot({ path: 'test-results/dark-grid.png' });
});
