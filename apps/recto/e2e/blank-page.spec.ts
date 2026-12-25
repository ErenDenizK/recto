/**
 * A blank page (DSN-166), against the built app: Insert's menu opens upwards with its two rows and
 * the place in the grid stays shown; the page lands after the selected one, as large as that one
 * lies, selected, in one step. It is a page like any other: written on, turned, brought back after a
 * reload, extracted and saved.
 *
 * The second test leaves `saved.pdf` and `extracted.pdf` in its output folder, to open in other
 * readers. Marking is the engine's work, so this spec runs it.
 */
import { copyFileSync, readFileSync } from 'node:fs';

import { type Download, expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** A4 portrait, Letter, A4 turned on its side by /Rotate, A4 landscape, and a square. */
const MIXED = new URL('../../../test/fixtures/mixed-sizes.pdf', import.meta.url);

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, readFileSync(MIXED));
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cells = (page: Page) => page.getByRole('option');
const insert = (page: Page) => button(page, 'Insert pages');
const place = (page: Page) => page.locator('[data-insertion-bar]');
const canvasOf = (page: Page, index: number) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);
const inks = (page: Page, index: number) =>
  page.locator(`[data-mark-layer="${index}"][data-ink]:not([data-ink=""])`);

async function drop(page: Page, bytes: Buffer): Promise<void> {
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'mixed.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await expect(canvasOf(page, 0)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

async function toPages(page: Page): Promise<void> {
  await button(page, 'Pages').click();
  await expect(cells(page).first()).toBeVisible();
}

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not shown');
  return box;
};

/** The size of the page at `position` in the grid, in px. */
const sizeAt = async (page: Page, position: number) => {
  const { width, height } = await boxOf(
    page.locator(`[role="option"][aria-posinset="${position}"] [data-sheet]`),
  );
  return { width: Math.round(width), height: Math.round(height) };
};

const selectedAt = (page: Page) =>
  page
    .locator('[role="option"][aria-selected="true"]')
    .evaluateAll((els) => els.map((el) => Number(el.ariaPosInSet)));

/** Goes from the pages mode to page `index` with the pen, whose layer lists the page's ink. */
async function edit(page: Page, index: number): Promise<void> {
  await cells(page).nth(index).dblclick();
  await expect(cells(page)).toHaveCount(0);
  await button(page, 'Edit').click();
  await expect(canvasOf(page, index)).toHaveAttribute('data-state', 'rendered', {
    timeout: 30_000,
  });
  const pen = page.locator('[data-piece="rail"] [data-tool="pen"]');
  if ((await pen.getAttribute('aria-pressed')) !== 'true') await pen.click();
  await expect(pen).toHaveAttribute('aria-pressed', 'true');
}

async function save(page: Page, path: string): Promise<void> {
  const download: Promise<Download> = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  copyFileSync(await (await download).path(), path);
}

/** The turn of the document's first page as this device keeps it. */
function keptTurn(page: Page): Promise<number | undefined> {
  return page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('no answer'));
      });
    const db = await answer(indexedDB.open('recto2:session:v1'));
    const tab = sessionStorage.getItem('recto2:session:tab:v1') ?? '';
    const store = db.transaction('recto2:manifests').objectStore('recto2:manifests');
    const record = (await answer(store.get(tab))) as { text: string } | undefined;
    db.close();
    if (record === undefined) return undefined;
    const { history } = JSON.parse(record.text) as {
      history: {
        present: number;
        entries: { documents: number[] }[];
        documents: { pages: number[] }[];
        pages: { rotation: number }[];
      };
    };
    const document = history.documents[history.entries[history.present]?.documents[0] ?? -1];
    return history.pages[document?.pages[0] ?? -1]?.rotation;
  });
}

test('it lands after the selected page, as that one lies, selected, in one step', async ({
  page,
}) => {
  await toPages(page);
  await cells(page).nth(2).click();
  await insert(page).hover();
  await expect(place(page)).toHaveAttribute('data-index', '3');
  await insert(page).click();
  const menu = page.getByRole('menu', { name: 'Insert pages' });
  await expect(menu.getByRole('menuitem')).toHaveText(['Blank page', 'Pages from a PDF']);
  // Over its piece, clear of it, and the place still shown.
  const tools = await boxOf(page.locator('[data-piece="pages-tools"]'));
  await expect
    .poll(async () => {
      const open = await boxOf(menu);
      return [open.x + open.width, open.y + open.height].map(Math.round);
    })
    .toEqual([tools.x + tools.width, tools.y - 8]);
  await expect(place(page)).toHaveAttribute('data-index', '3');

  await menu.getByRole('menuitem', { name: 'Blank page' }).click();
  await expect(cells(page)).toHaveCount(6);
  expect(await selectedAt(page)).toEqual([4]);
  await expect(place(page)).toHaveCount(0);
  // Once it has landed, it lies as the page before it.
  const before = await sizeAt(page, 3);
  expect(before.width).toBeGreaterThan(before.height);
  await expect.poll(() => sizeAt(page, 4)).toEqual(before);

  // A menu left without a choice leaves nothing behind.
  await insert(page).click();
  // The place shows under the pointer already: only a menu that has the focus hears a press outside.
  await expect(menu).toBeFocused();
  await expect(place(page)).toHaveAttribute('data-index', '4');
  await page.mouse.click(720, 12);
  await expect(menu).toHaveCount(0);
  await expect(place(page)).toHaveCount(0);
  await expect(cells(page)).toHaveCount(6);

  await page.keyboard.press('Control+z');
  await expect(cells(page)).toHaveCount(5);
  await page.keyboard.press('Control+Shift+z');
  await expect(cells(page)).toHaveCount(6);
  expect(await selectedAt(page)).toEqual([4]);

  // By the keys, after the one just made.
  await insert(page).focus();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('menuitem').first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cells(page)).toHaveCount(7);
  expect(await selectedAt(page)).toEqual([5]);
});

test('it is written on, turned, brought back, extracted and saved as any page is', async ({
  page,
}, info) => {
  test.slow();
  await toPages(page);
  await cells(page).nth(4).click();
  await insert(page).click();
  await page.getByRole('menuitem', { name: 'Blank page' }).click();
  await expect(cells(page)).toHaveCount(6);
  await edit(page, 5);
  const sheet = await boxOf(page.locator('[data-mark-layer="5"]'));
  const at = (x: number, y: number) =>
    [sheet.x + sheet.width * x, sheet.y + sheet.height * y] as const;
  await page.mouse.move(...at(0.2, 0.3));
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await page.mouse.move(...at(0.2 + i * 0.03, 0.3 + (i % 5) * 0.05));
  await page.mouse.up();
  await expect(inks(page, 5)).toHaveCount(1, { timeout: 20_000 });

  // Turned and put before the others, and there again after a reload.
  await toPages(page);
  await cells(page).nth(5).click();
  await button(page, 'Rotate').click();
  // The keys are the grid's while it has the focus.
  await cells(page).nth(5).click();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => selectedAt(page)).toEqual([1]);
  // It is the one page the app has turned: first, and turned, on this device too.
  await expect.poll(() => keptTurn(page), { timeout: 20_000 }).toBe(90);
  await page.reload();
  await toPages(page);
  await edit(page, 0);
  await expect(inks(page, 0)).toHaveCount(1, { timeout: 20_000 });

  await save(page, info.outputPath('saved.pdf'));
  await toPages(page);
  await expect(cells(page)).toHaveCount(6);
  await cells(page).first().click();
  await button(page, 'Extract to a new file').click();
  await expect(cells(page)).toHaveCount(1);
  await save(page, info.outputPath('extracted.pdf'));

  // The saved file, opened by itself; dropped on the pages mode it would be inserted.
  await button(page, 'Read').click();
  await drop(page, readFileSync(info.outputPath('saved.pdf')));
  await toPages(page);
  await expect(cells(page)).toHaveCount(6);
  await edit(page, 0);
  await expect(inks(page, 0)).toHaveCount(1, { timeout: 20_000 });
});
