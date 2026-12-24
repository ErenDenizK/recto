/**
 * What opens over the sheets of the opening screen lies over them (DSN-104), against the built
 * app: the more menu, at a tablet's and a desktop's size, by day and by night, over the sample and
 * over many files, and the field to find a file where a narrow window puts it over the first row.
 * Read from the screen: nothing under a piece's glass keeps a sharp edge, and the glass takes the
 * colour of the cover under it.
 */
import { expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
});

/** Everything on the stage has come to rest, and is drawn as glass. */
const still = (page: Page) =>
  page.waitForFunction(() => {
    const stage: (Element & { inspect?: { settled(): boolean; mode(): string } }) | null =
      document.querySelector('[data-stage]');
    return (
      stage?.inspect?.settled() === true &&
      stage.inspect.mode() === 'glass' &&
      stage.getAnimations({ subtree: true }).every((a) => a.playState !== 'running') &&
      [...document.images].every((image) => image.complete)
    );
  });

const home = async (page: Page) => {
  await page.goto('/');
  await expect(page.locator('[data-shelf]')).toBeVisible();
};

/** Lists `count` files as opened before, the newest first, without covers. */
async function listFiles(page: Page, count: number): Promise<void> {
  await home(page);
  await page.evaluate(async (count) => {
    const open = indexedDB.open('recto2:recents:v1');
    await new Promise((resolve) => (open.onsuccess = resolve));
    const tx = open.result.transaction('entries', 'readwrite');
    for (let i = 0; i < count; i++) {
      const at = { size: 1000 + i, pages: i + 1, openedAt: Date.now() - i * 3_600_000 };
      tx.objectStore('entries').put({ id: `e${i}`, name: `Document ${i + 1}.pdf`, ...at });
    }
    await new Promise((resolve) => (tx.oncomplete = resolve));
    open.result.close();
  }, count);
  await page.reload();
  await expect(page.locator('[data-row="recent"]')).toHaveCount(count);
}

/** The screen's pixels along `y`, `x` to `x + w`, as [r, g, b]. */
async function line(page: Page, x: number, y: number, w: number): Promise<number[][]> {
  const png = await page.screenshot({ clip: { x, y, width: w, height: 1 }, caret: 'hide' });
  return page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const g = new OffscreenCanvas(bitmap.width, 1).getContext('2d');
      if (!g) throw new Error('no 2d context');
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, bitmap.width, 1);
      return Array.from({ length: bitmap.width }, (_, i) => [...data.slice(i * 4, i * 4 + 3)]);
    },
    [...png],
  );
}

/** The largest step from one pixel to the next. */
const sharpest = (pixels: readonly number[][]) =>
  Math.max(
    ...pixels
      .slice(1)
      .map((p, i) => Math.max(...p.map((v, c) => Math.abs(v - (pixels[i]?.[c] ?? v))))),
  );

const boxOf = async (at: Locator) => {
  const box = await at.boundingBox();
  if (!box) throw new Error('not on the screen');
  return box;
};

/** The x of the papers' left and right edges that cross `y`, between `from` and `to`. */
const edgesAt = (page: Page, y: number, from: number, to: number) =>
  page.locator('[data-paper]').evaluateAll(
    (papers, { y, from, to }) =>
      papers
        .map((paper) => paper.getBoundingClientRect())
        .filter((r) => r.top < y && r.bottom > y)
        .flatMap((r) => [r.left, r.right])
        .filter((x) => x > from && x < to),
    { y, from, to },
  );

/** Opens the more menu; a line through it under the words of a row that lies over the sheets. */
async function throughMenu(page: Page) {
  await page.getByRole('button', { name: 'More' }).click();
  await still(page);
  const row = await boxOf(page.getByRole('menuitem', { name: 'Forget everything' }));
  const x = Math.ceil(row.x) + 12;
  const w = Math.floor(row.width) - 24;
  const y = Math.floor(row.y + row.height) - 5;
  // A sheet's edge is under it, or the test would say nothing.
  const [edge] = await edgesAt(page, y, x + 16, x + w - 16);
  expect(edge).toBeDefined();
  return { pixels: await line(page, x, y, w), edge: Math.round((edge ?? 0) - x) };
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme === 'dark' ? 'by night' : 'by day', () => {
    test.use({ colorScheme });

    test('the menu lies over the sample, its glass takes the cover’s colour', async ({
      browser,
      baseURL,
    }) => {
      // On a tablet the menu's rows are tall enough to reach it.
      const context = await browser.newContext({
        viewport: { width: 1180, height: 820 },
        hasTouch: true,
        colorScheme,
        locale: 'en-US',
        ...(baseURL === undefined ? {} : { baseURL }),
      });
      const page = await context.newPage();
      await home(page);
      await still(page);
      const { pixels, edge } = await throughMenu(page);
      expect(sharpest(pixels)).toBeLessThan(12);
      // Left of the edge is the cover, yellow; right of it the sky.
      const yellow = (list: number[][]) =>
        list.reduce((sum, [r = 0, , b = 0]) => sum + r - b, 0) / list.length;
      const over = yellow(pixels.slice(0, edge - 10));
      const beside = yellow(pixels.slice(edge + 30));
      expect(over).toBeGreaterThan(beside + 12);
      await context.close();
    });

    test('the menu lies over many files, scrolled too', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await listFiles(page, 60);
      await still(page);
      const { pixels } = await throughMenu(page);
      expect(sharpest(pixels)).toBeLessThan(12);
      await page.keyboard.press('Escape');
      await page.locator('[data-shelf]').evaluate((el) => el.scrollBy(0, 40));
      await still(page);
      expect(sharpest((await throughMenu(page)).pixels)).toBeLessThan(12);
    });

    test('the field to find a file lies over the first row in a narrow window', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 600, height: 820 });
      await listFiles(page, 9);
      await page.keyboard.type('doc');
      await still(page);
      const field = await boxOf(page.locator('[data-piece="names"]'));
      const x = Math.ceil(field.x) + 30;
      const w = Math.floor(field.width) - 60;
      const y = Math.floor(field.y + field.height) - 8;
      expect((await edgesAt(page, y, x + 16, x + w - 16)).length).toBeGreaterThan(0);
      expect(sharpest(await line(page, x, y, w))).toBeLessThan(12);
    });
  });
}
