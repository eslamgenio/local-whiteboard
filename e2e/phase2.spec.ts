import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// Phase 2 features: diamond, eraser, tool lock, layers, copy/paste,
// text inside shapes, arrows attached to shapes, Excalidraw import.

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text?: string;
  containerId?: string;
  boundTextId?: string;
  points?: [number, number][];
  startBinding?: { elementId: string };
  endBinding?: { elementId: string };
}
interface Snapshot {
  elements: El[];
  selectedIds: string[];
  tool: string;
}

async function board(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const s = (window as unknown as { __whiteboard: { getState(): Snapshot } }).__whiteboard.getState();
    return JSON.parse(JSON.stringify({ elements: s.elements, selectedIds: s.selectedIds, tool: s.tool }));
  });
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 8 });
  await page.mouse.up();
}

async function draw(page: Page, key: string, from: [number, number], to: [number, number]) {
  await page.keyboard.press(key);
  await drag(page, from, to);
}

const end = (el: El): [number, number] => {
  const last = el.points![el.points!.length - 1];
  return [el.x + last[0], el.y + last[1]];
};

/** Fire a clipboard event the way the browser does, and return what was put on the clipboard. */
async function clipboardEvent(page: Page, type: 'copy' | 'cut' | 'paste', pasteText?: string) {
  return page.evaluate(
    ([t, text]) => {
      const data = new DataTransfer();
      if (text) data.setData('text/plain', text);
      document.body.dispatchEvent(
        new ClipboardEvent(t, { clipboardData: data, bubbles: true, cancelable: true }),
      );
      return data.getData('text/plain');
    },
    [type, pasteText ?? ''] as const,
  );
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('diamond tool, then the eraser removes it', async ({ page }) => {
  await draw(page, 'd', [400, 300], [560, 420]);
  expect((await board(page)).elements[0]).toMatchObject({ type: 'diamond', width: 160, height: 120 });

  await page.getByRole('button', { name: 'Eraser' }).click();
  await drag(page, [380, 360], [500, 360]); // crosses the left corner of the diamond
  expect((await board(page)).elements).toHaveLength(0);
  await page.keyboard.press('Control+z');
  expect((await board(page)).elements).toHaveLength(1);
});

test('tool lock keeps the tool active', async ({ page }) => {
  await page.keyboard.press('q');
  await draw(page, 'r', [300, 300], [400, 380]);
  await drag(page, [500, 300], [600, 380]);
  const s = await board(page);
  expect(s.elements).toHaveLength(2);
  expect(s.tool).toBe('rectangle');
  await expect(page.getByRole('button', { name: 'Keep tool active' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('layer order buttons', async ({ page }) => {
  await draw(page, 'r', [300, 300], [450, 400]);
  await page.getByRole('button', { name: 'Background Light red' }).click();
  await draw(page, 'r', [350, 330], [500, 430]);
  await page.getByRole('button', { name: 'Background Light blue' }).click();
  const [first, second] = (await board(page)).elements.map((e) => e.id);

  await page.mouse.click(310, 310); // the first (bottom) rectangle, outside the overlap
  await page.getByRole('button', { name: 'Bring to front' }).click();
  expect((await board(page)).elements.map((e) => e.id)).toEqual([second, first]);
  await page.keyboard.press('Control+Shift+BracketLeft'); // send to back
  expect((await board(page)).elements.map((e) => e.id)).toEqual([first, second]);
});

test('copy and paste elements, and paste plain text', async ({ page }) => {
  await draw(page, 'r', [300, 300], [400, 380]);
  const copied = await clipboardEvent(page, 'copy');
  expect(JSON.parse(copied).type).toBe('local-whiteboard/clipboard');

  await page.mouse.move(700, 500); // paste goes under the mouse
  await clipboardEvent(page, 'paste', copied);
  let s = await board(page);
  expect(s.elements).toHaveLength(2);
  expect(s.elements[1].id).not.toBe(s.elements[0].id);
  expect(s.elements[1].x + s.elements[1].width! / 2).toBeCloseTo(700);
  expect(s.selectedIds).toEqual([s.elements[1].id]);

  await clipboardEvent(page, 'paste', 'Just some text');
  s = await board(page);
  expect(s.elements[2]).toMatchObject({ type: 'text', text: 'Just some text' });
});

test('paste from Excalidraw', async ({ page }) => {
  const excalidrawClipboard = JSON.stringify({
    type: 'excalidraw/clipboard',
    elements: [
      {
        id: 'x1',
        type: 'ellipse',
        x: 0,
        y: 0,
        width: 80,
        height: 50,
        strokeColor: '#1971c2',
        backgroundColor: 'transparent',
        roughness: 1,
      },
    ],
  });
  await page.mouse.move(600, 400);
  await clipboardEvent(page, 'paste', excalidrawClipboard);
  expect((await board(page)).elements[0]).toMatchObject({ type: 'ellipse', strokeColor: '#1971c2' });
});

test('text inside a shape: create, edit, and it moves with the shape', async ({ page }) => {
  await draw(page, 'r', [400, 300], [600, 400]);
  await page.keyboard.press('Enter'); // edit the label of the selected shape
  const editor = page.getByRole('textbox', { name: 'Text' });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Hello box');
  await page.keyboard.press('Escape');
  await expect(editor).toBeHidden();

  let s = await board(page);
  const rect = s.elements.find((e) => e.type === 'rectangle')!;
  const label = s.elements.find((e) => e.type === 'text')!;
  expect(label).toMatchObject({ text: 'Hello box', containerId: rect.id });
  expect(rect.boundTextId).toBe(label.id);
  expect(label.x + label.width! / 2).toBeCloseTo(500);
  expect(s.selectedIds).toEqual([rect.id]);

  // Clicking the label selects (and drags) the shape.
  await page.keyboard.press('Escape');
  await drag(page, [500, 350], [550, 450]);
  s = await board(page);
  const movedLabel = s.elements.find((e) => e.type === 'text')!;
  expect(movedLabel.x - label.x).toBeCloseTo(50);
  expect(movedLabel.y - label.y).toBeCloseTo(100);

  // Double-click to edit the existing label.
  await page.mouse.dblclick(550, 450);
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue('Hello box');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Renamed');
  await page.mouse.click(1000, 700);
  s = await board(page);
  expect(s.elements.filter((e) => e.type === 'text').map((e) => e.text)).toEqual(['Renamed']);

  // Deleting the shape deletes its label too.
  await page.mouse.click(550, 450);
  await page.keyboard.press('Delete');
  expect((await board(page)).elements).toHaveLength(0);
});

test('arrows attach to shapes and follow them', async ({ page }) => {
  await draw(page, 'r', [300, 300], [400, 400]);
  await draw(page, 'r', [600, 300], [700, 400]);
  await draw(page, 'a', [350, 350], [650, 350]);
  let s = await board(page);
  const [a, b, arrow] = s.elements;
  expect(arrow.startBinding?.elementId).toBe(a.id);
  expect(arrow.endBinding?.elementId).toBe(b.id);
  expect(arrow.x).toBeGreaterThan(400); // starts just outside box A
  expect(end(arrow)[0]).toBeLessThan(600); // ends just outside box B

  // Move box B down: the arrow end follows.
  await page.keyboard.press('Escape');
  await drag(page, [650, 300], [650, 500]); // grab B by its top edge
  s = await board(page);
  const moved = s.elements.find((e) => e.id === arrow.id)!;
  expect(end(moved)[1]).toBeGreaterThan(450);
  expect(moved.endBinding?.elementId).toBe(b.id);

  // Drag the arrow's end handle into empty space: it lets go of box B.
  await page.keyboard.press('Escape');
  const mid: [number, number] = [(moved.x + end(moved)[0]) / 2, (moved.y + end(moved)[1]) / 2];
  await page.mouse.click(...mid); // select the arrow
  expect((await board(page)).selectedIds).toEqual([arrow.id]);
  await drag(page, end(moved), [900, 650]);
  s = await board(page);
  const detached = s.elements.find((e) => e.id === arrow.id)!;
  expect(detached.endBinding).toBeUndefined();
  expect(end(detached)[0]).toBeCloseTo(900);
});

test.describe('Excalidraw files', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
    });
    await page.reload();
    await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  });

  test('open a .excalidraw file', async ({ page }) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'Open', exact: true }).click(),
    ]);
    await chooser.setFiles(fileURLToPath(new URL('./fixtures/sample.excalidraw', import.meta.url)));
    await expect.poll(async () => (await board(page)).elements.length).toBe(4);
    const s = await board(page);
    expect(s.elements.map((e) => e.type)).toEqual(['rectangle', 'text', 'diamond', 'arrow']);
    expect(s.elements[1].text).toBe('Start here');
    // The file's image has no picture data in the file, so it is skipped (and reported).
    await expect(page.getByRole('status')).toContainText('1 image(s) skipped');
  });
});

test('screenshot of a flowchart', async ({ page }) => {
  const box = async (
    key: string,
    from: [number, number],
    to: [number, number],
    label: string,
    fill: string,
  ) => {
    await draw(page, key, from, to);
    await page.getByRole('button', { name: `Background ${fill}` }).click();
    await page.keyboard.press('Enter');
    await page.keyboard.type(label);
    await page.keyboard.press('Escape');
  };
  // Keep clear of the style panel on the left (x < 230).
  await box('r', [280, 200], [460, 290], 'Receive request', 'Light blue');
  await box('d', [560, 175], [780, 315], 'Valid input?', 'Light yellow');
  await box('r', [880, 200], [1060, 290], 'Process and store the result', 'Light green');
  await box('o', [560, 430], [780, 530], 'Return error', 'Light red');
  await draw(page, 'a', [370, 245], [670, 245]);
  await draw(page, 'a', [670, 245], [970, 245]);
  await draw(page, 'a', [670, 245], [670, 480]);
  await page.keyboard.press('Escape');
  // Move the error ellipse: its arrow follows.
  await drag(page, [560, 480], [460, 480]);
  await page.keyboard.press('Escape');
  await page.mouse.move(1100, 700);
  await page.screenshot({ path: 'test-results/flowchart.png' });
});
