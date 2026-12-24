/** What somebody meets at the app's address the day it takes the old app's place (PRC-50). */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { addBox, FIXTURES, form, keptChanges, ON_PHONE, openLarge } from './pocket-kit';

const { launchOptions, ...PHONE } = ON_PHONE;
test.use({ launchOptions, deviceScaleFactor: 1, locale: 'en-US' });

/** A document open in the old app, as it leaves it on the device (its `session/storage.ts`). */
async function oldDocument(page: Page): Promise<void> {
  await page.goto('./');
  await page.evaluate(async () => {
    let folder = await navigator.storage.getDirectory();
    for (const name of ['pdf-editor-session-v1', 'sessions']) {
      folder = await folder.getDirectoryHandle(name, { create: true });
    }
    const file = await folder.getFileHandle('tab.json', { create: true });
    const out = await file.createWritable();
    await out.write('{}');
    await out.close();
  });
  await page.reload();
}

test.describe('old documents (DSN-169)', () => {
  test.skip(({ browserName }) => browserName === 'webkit', 'It writes files only from a worker.');

  test('are said in the line, until it is closed', async ({ page }) => {
    await oldDocument(page);
    const line = page.locator('[data-notice="old-documents"]');
    await expect(line).toContainText('Your earlier documents are in the old Recto.');
    await page.reload();
    await line.getByRole('button', { name: 'Close' }).click();
    await expect(line).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('recto2:old-documents-said')))
      .toBe('1');
  });

  test('are said in the phone’s bar, which opens the old app', async ({ browser, baseURL }) => {
    const page = await browser.newPage({ ...PHONE, ...(baseURL ? { baseURL } : {}) });
    await oldDocument(page);
    await form(page, 'notice-old-documents').getByRole('button', { name: 'Open old Recto' }).tap();
    await expect(page).toHaveURL(new URL('old/', baseURL).href);
    await page.close();
  });
});

test('the page says what the app is, has an icon for its tab and may be found', async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /whole PDF/);
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  const icon = await page.locator('link[rel="icon"]').evaluate((el: HTMLLinkElement) => el.href);
  expect((await page.request.get(icon)).headers()['content-type']).toBe('image/png');
});

type Launching = Window & { launch: (names: readonly string[]) => Promise<void> };

/**
 * `launchQueue`, stood in for, as no test can install the app: a launch waits until the page
 * listens. Its files are real ones, from the browser's file store, and so are their handles.
 */
async function putQueue(page: Page, atStart: readonly string[]): Promise<void> {
  await page.addInitScript((atStart) => {
    const waiting: unknown[] = [];
    let heard = (launch: unknown): void => void waiting.push(launch);
    const setConsumer = (consumer: typeof heard) => {
      heard = consumer;
      waiting.splice(0).forEach(consumer);
    };
    Object.defineProperty(window, 'launchQueue', { value: { setConsumer } });
    const launch = async (names: readonly string[]) => {
      const root = await navigator.storage.getDirectory();
      heard({ files: await Promise.all(names.map((name) => root.getFileHandle(name))) });
    };
    Object.assign(window, { launch });
    void launch(atStart);
  }, atStart);
}

/** Puts `names` where `putQueue` finds them. */
async function store(page: Page, names: readonly string[]): Promise<void> {
  const files = names.map((name) => ({
    name,
    data: readFileSync(FIXTURES + name).toString('base64'),
  }));
  await page.evaluate(async (files) => {
    const root = await navigator.storage.getDirectory();
    for (const { name, data } of files) {
      const out = await (await root.getFileHandle(name, { create: true })).createWritable();
      await out.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
      await out.close();
    }
  }, files);
}

test('files the system opens the app with come beside the work there is', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium opens files with an installed app.');
  test.slow();
  const sheet = (name: string) => page.locator('[data-row="recent"]').filter({ hasText: name });
  const title = page.locator('[data-title]');
  await openLarge(page, 'simple-text.pdf');
  await addBox(page, 'not saved');
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);

  // The app starts with two files: the kept work is back first, and they stand beside it.
  await store(page, ['markdown-source.pdf', 'outline-named-dests.pdf', 'rotated-pages.pdf']);
  await putQueue(page, ['markdown-source.pdf', 'outline-named-dests.pdf']);
  await page.reload();
  await expect(title).toHaveText(/markdown-source|outline-named-dests/);
  await page.locator('[data-wordmark]').click();
  await expect(sheet('simple-text')).toContainText('Not saved');
  await expect(sheet('markdown-source')).toContainText('Open');
  await expect(sheet('outline-named-dests')).toContainText('Open');

  // Another one, while the changed document is on screen.
  await sheet('simple-text').click();
  await expect(title).toHaveText('simple-text');
  await page.evaluate(() => (window as unknown as Launching).launch(['rotated-pages.pdf']));
  await expect(title).toHaveText('rotated-pages');
  await page.locator('[data-wordmark]').click();
  await expect(sheet('simple-text')).toContainText('Not saved');
  expect(await keptChanges(page)).toBe(1);
});
