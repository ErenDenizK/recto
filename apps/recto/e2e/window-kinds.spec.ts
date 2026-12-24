/**
 * Work is kept in a private window as in an ordinary one, against the built app. WebKit stores no
 * `Blob` in a window that leaves nothing behind (Safari's private ones, and every context a test is
 * given), so the store writes a file's bytes there another way (`session/storage.ts`). Which way
 * an engine took is noted on the test.
 */
import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { addBox, boxTexts, keptChanges, openLarge } from './pocket-kit';

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1180, height: 820 } });

/** What the engine does with a `Blob` given to IndexedDB in this window. */
const blobAnswer = (page: Page) =>
  page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('no reason'));
      });
    const open = indexedDB.open('window-kinds');
    open.onupgradeneeded = () => open.result.createObjectStore('one');
    const db = await answer(open);
    const store = () => db.transaction('one', 'readwrite').objectStore('one');
    try {
      await answer(store().put(new Blob(['kept']), 1));
      const back = (await answer(store().get(1))) as Blob;
      return `stored, and reads back as "${await back.text()}"`;
    } catch (error) {
      return `refused: ${String(error)}`;
    } finally {
      db.close();
      indexedDB.deleteDatabase('window-kinds');
    }
  });

/** Leaves a change in a file, and finds it after a reload. */
async function kept(page: Page): Promise<void> {
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
  await openLarge(page, 'simple-text.pdf');
  await addBox(page, 'kept here');
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator('[data-notice]')).toHaveCount(0);
  test.info().annotations.push({ type: 'a Blob is', description: await blobAnswer(page) });
  await page.reload();
  await found(page);
}

async function found(page: Page): Promise<void> {
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
  expect(await boxTexts(page)).toEqual(['kept here']);
}

test('work is kept in a window that leaves nothing behind', async ({ page }) => {
  await kept(page);
});

test('work is kept in an ordinary window, and after the browser was closed', async ({
  playwright,
  browserName,
  launchOptions,
  baseURL,
}, info) => {
  const profile = info.outputPath('profile');
  const start = (): Promise<BrowserContext> =>
    playwright[browserName].launchPersistentContext(profile, {
      ...launchOptions,
      ...(baseURL ? { baseURL } : {}),
      locale: 'en-US',
      viewport: { width: 1180, height: 820 },
    });
  const first = await start();
  await kept(await first.newPage());
  await first.close();

  const again = await start();
  const page = await again.newPage();
  await page.goto('./');
  await found(page);
  await again.close();
});
