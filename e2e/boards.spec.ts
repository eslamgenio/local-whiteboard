import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Boards folder: pick a folder, one file per board, autosave into the open board's file,
// switch / rename boards, remembered across reloads, bulk import of Excalidraw files.
//
// The folder picker can't be driven from a test, so showDirectoryPicker is replaced with a
// folder in the browser's private file system (OPFS). Those handles behave like real
// folder handles: they can be remembered in IndexedDB, listed, written, renamed.

interface El {
  id: string;
  type: string;
  angle?: number;
  fileId?: string;
}

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

async function elements(page: Page): Promise<El[]> {
  return page.evaluate(() => {
    const s = (
      window as unknown as { __whiteboard: { getState(): { elements: El[] } } }
    ).__whiteboard.getState();
    return JSON.parse(JSON.stringify(s.elements));
  });
}

/** Names and contents of the files in the test folder. */
async function folderFiles(page: Page): Promise<Record<string, string>> {
  return page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('boards', { create: true });
    const out: Record<string, string> = {};
    // @ts-expect-error: values() is not in every TS DOM lib version
    for await (const entry of dir.values()) {
      if (entry.kind === 'file') out[entry.name] = await (await entry.getFile()).text();
    }
    return out;
  });
}

async function writeFolderFile(page: Page, name: string, text: string) {
  await page.evaluate(
    async ([n, t]) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('boards', { create: true });
      const w = await (await dir.getFileHandle(n, { create: true })).createWritable();
      await w.write(t);
      await w.close();
    },
    [name, text] as const,
  );
}

async function drawRect(page: Page, from: [number, number], to: [number, number]) {
  await page.keyboard.press('r');
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
}

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Boards' });
const boardList = (page: Page) => page.getByRole('list', { name: 'Boards in folder' });
const openBoardStatus = (page: Page) => page.getByRole('status', { name: 'Open board' });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (
      window as unknown as { showDirectoryPicker: () => Promise<FileSystemDirectoryHandle> }
    ).showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle('boards', { create: true });
  });
  await page.goto('/');
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
});

test('boards folder: new boards, autosave to file, switch, rename, remembered after reload', async ({
  page,
}) => {
  await sidebar(page).getByRole('button', { name: 'Open boards folder' }).click();
  await expect(sidebar(page)).toContainText('No boards yet');

  await sidebar(page).getByRole('button', { name: 'New board' }).click();
  await expect(openBoardStatus(page)).toContainText('Untitled');
  await drawRect(page, [400, 300], [560, 400]);
  await expect(openBoardStatus(page)).toContainText(/Unsaved changes|Saving/);
  await expect(openBoardStatus(page)).toContainText('Saved');
  let files = await folderFiles(page);
  expect(JSON.parse(files['Untitled.json']).elements).toHaveLength(1);

  // A second board starts empty, with its own undo history.
  await sidebar(page).getByRole('button', { name: 'New board' }).click();
  await expect(openBoardStatus(page)).toContainText('Untitled (2)');
  expect(await elements(page)).toHaveLength(0);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  await page.keyboard.press('o');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(500, 380, { steps: 6 });
  await page.mouse.up();
  await expect(openBoardStatus(page)).toContainText('Saved');

  // Switch back: the first board's rectangle, and the second board's file kept its ellipse.
  await boardList(page)
    .getByRole('button', { name: /^Untitled\b/ })
    .first()
    .click();
  await expect(openBoardStatus(page)).toContainText(/^Untitled(?! \()/);
  await expect.poll(async () => (await elements(page)).map((e) => e.type)).toEqual(['rectangle']);
  files = await folderFiles(page);
  expect(JSON.parse(files['Untitled (2).json']).elements.map((e: El) => e.type)).toEqual(['ellipse']);

  // Rename the second board.
  await boardList(page).getByRole('button', { name: 'Rename Untitled (2)' }).click();
  const input = boardList(page).getByRole('textbox', { name: 'New name for Untitled (2)' });
  await input.fill('Roadmap');
  await input.press('Enter');
  await expect(boardList(page)).toContainText('Roadmap');
  files = await folderFiles(page);
  expect(Object.keys(files).sort()).toEqual(['Roadmap.json', 'Untitled.json']);
  expect(JSON.parse(files['Roadmap.json']).elements.map((e: El) => e.type)).toEqual(['ellipse']);

  // Renaming onto an existing name is refused.
  await boardList(page).getByRole('button', { name: 'Rename Roadmap' }).click();
  await boardList(page).getByRole('textbox').fill('untitled');
  await boardList(page).getByRole('textbox').press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'already a board' })).toBeVisible();
  expect(Object.keys(await folderFiles(page)).sort()).toEqual(['Roadmap.json', 'Untitled.json']);

  // Reload: the folder and the open board are remembered.
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  await expect(openBoardStatus(page)).toContainText('Untitled');
  await expect(boardList(page)).toContainText('Roadmap');
  expect((await elements(page)).map((e) => e.type)).toEqual(['rectangle']);
});

test('bulk import of Excalidraw files never overwrites, and keeps fidelity', async ({ page }) => {
  await writeFolderFile(page, 'sample.json', '{"keep":"me"}');
  await sidebar(page).getByRole('button', { name: 'Open boards folder' }).click();
  await expect(boardList(page)).toContainText('sample');

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    sidebar(page).getByRole('button', { name: 'Import Excalidraw files' }).click(),
  ]);
  await chooser.setFiles([fixture('sample.excalidraw'), fixture('fidelity.excalidraw')]);
  const summary = page.getByRole('region', { name: 'Import summary' });
  await expect(summary).toContainText('sample.excalidraw → sample (2).json');
  await expect(summary).toContainText('fidelity.excalidraw → fidelity.json');
  await expect(summary).toContainText('1 frame(s) skipped');

  let files = await folderFiles(page);
  expect(files['sample.json']).toBe('{"keep":"me"}'); // untouched
  expect(JSON.parse(files['sample (2).json']).type).toBe('local-whiteboard');
  const fidelity = JSON.parse(files['fidelity.json']);
  expect(Object.keys(fidelity.files)).toEqual(['file-1']);

  // Dropping several files imports them too.
  const texts = await Promise.all(
    ['sample.excalidraw', 'fidelity.excalidraw'].map((f) => readFile(fixture(f), 'utf8')),
  );
  await page.evaluate(
    ([a, b]) => {
      const data = new DataTransfer();
      data.items.add(new File([a], 'sample.excalidraw', { type: 'application/json' }));
      data.items.add(new File([b], 'fidelity.excalidraw', { type: 'application/json' }));
      const target = document.querySelector('[data-testid="whiteboard-canvas"]')!;
      target.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    },
    texts as [string, string],
  );
  await expect(summary).toContainText('sample.excalidraw → sample (3).json');
  await expect(summary).toContainText('fidelity.excalidraw → fidelity (2).json');
  files = await folderFiles(page);
  expect(Object.keys(files).sort()).toEqual([
    'fidelity (2).json',
    'fidelity.json',
    'sample (2).json',
    'sample (3).json',
    'sample.json',
  ]);

  // Open the imported board: rotation, double heads and the picture came along.
  await boardList(page)
    .getByRole('button', { name: /^fidelity(?! \()/ })
    .click();
  await expect(openBoardStatus(page)).toContainText('fidelity');
  const els = await elements(page);
  expect(els.find((e) => e.id === 'tilted')?.angle).toBeCloseTo(0.4);
  expect(els.find((e) => e.id === 'both')).toMatchObject({
    startArrowhead: 'triangle',
    endArrowhead: 'circle',
    curved: true,
  });
  expect(els.find((e) => e.id === 'pic')).toMatchObject({ type: 'image', fileId: 'file-1' });
  expect(els.find((e) => e.id === 'dashed')).toMatchObject({
    strokeStyle: 'dashed',
    rounded: true,
    fillStyle: 'cross-hatch',
  });

  await summary.getByRole('button', { name: 'Close import summary' }).click();
  await expect(summary).toBeHidden();
});

test('an .excalidraw file in the folder is converted into a new board when opened', async ({ page }) => {
  await writeFolderFile(page, 'Old sketch.excalidraw', await readFile(fixture('sample.excalidraw'), 'utf8'));
  await sidebar(page).getByRole('button', { name: 'Open boards folder' }).click();
  await boardList(page)
    .getByRole('button', { name: /^Old sketch/ })
    .click();
  await expect(openBoardStatus(page)).toContainText('Old sketch');
  const files = await folderFiles(page);
  expect(Object.keys(files).sort()).toEqual(['Old sketch.excalidraw', 'Old sketch.json']);
  expect((await elements(page)).length).toBeGreaterThan(0);
});

test('the drawing from before the folder can be saved into it', async ({ page }) => {
  await drawRect(page, [400, 300], [560, 400]);
  await sidebar(page).getByRole('button', { name: 'Open boards folder' }).click();
  await expect(openBoardStatus(page)).toContainText('not one of the folder');
  await sidebar(page).getByRole('button', { name: 'Save it to the folder' }).click();
  await expect(openBoardStatus(page)).toContainText('Board');
  expect(JSON.parse((await folderFiles(page))['Board.json']).elements).toHaveLength(1);
});

test('the boards panel can be hidden, and is not shown without folder support', async ({ page }) => {
  await sidebar(page).getByRole('button', { name: 'Hide boards' }).click();
  await expect(sidebar(page)).toBeHidden();
  await page.getByRole('button', { name: 'Show boards' }).click();
  await expect(sidebar(page)).toBeVisible();

  await page.addInitScript(() => {
    delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });
  await page.reload();
  await expect(page.getByTestId('whiteboard-canvas')).toBeVisible();
  await expect(sidebar(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Show boards' })).toHaveCount(0);
});
