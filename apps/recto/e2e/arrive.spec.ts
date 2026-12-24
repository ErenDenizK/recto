/** What somebody meets at the app's address the day it takes the old app's place (PRC-50). */
import { expect, type Page, test } from '@playwright/test';

import { form, ON_PHONE } from './pocket-kit';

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
