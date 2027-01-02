/**
 * Save a smaller copy (DSN-194, PF-56), against the built app with the real compressor: photos come
 * out much smaller and open again, a page of text is left as it is, and Cancel leaves nothing.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

interface Dropped {
  readonly name: string;
  readonly type: string;
  readonly data: string;
}

async function start(page: Page): Promise<void> {
  // The copy is handed to the browser as a download.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showSaveFilePicker'));
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
}

async function drop(page: Page, files: readonly Dropped[]): Promise<void> {
  await page.evaluate((files) => {
    const dataTransfer = new DataTransfer();
    for (const { name, type, data } of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      dataTransfer.items.add(new File([bytes], name, { type }));
    }
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }),
    );
  }, files);
  await page.locator('[data-page-index="0"]').waitFor();
}

/** Two photos of a page, with far more pixels than it needs. */
async function dropPhotos(page: Page): Promise<void> {
  const photos = await page.evaluate(() =>
    [1, 2].map((number) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [2400, 3200];
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No canvas');
      for (let i = 0; i < 3000; i += 1) {
        context.fillStyle = `hsl(${(i * 47) % 360} 40% ${60 + ((i * 13) % 30)}%)`;
        context.fillRect((i * 619) % 2400, (i * 811) % 3200, 90, 60);
      }
      const data = canvas.toDataURL('image/jpeg', 0.95).split(',')[1] ?? '';
      return { name: `photo-${number}.jpg`, type: 'image/jpeg', data };
    }),
  );
  await drop(page, photos);
}

async function saveSmaller(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save a smaller copy', exact: true }).click();
}

test('photos come out smaller, and open again', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  const compressor = () => asked.filter((url) => url.includes('compress.worker'));
  await start(page);
  await dropPhotos(page);
  expect(compressor()).toEqual([]);

  const download = page.waitForEvent('download');
  await saveSmaller(page);
  const copy = await download;
  expect(copy.suggestedFilename()).toBe('photo-1 (small).pdf');
  await expect(page.locator('[data-offer]')).toHaveText(
    /^Saved: [\d.]+ (MB|kB) instead of [\d.]+ MB$/,
  );
  await expect(page.locator('[data-smaller-line]')).toHaveCount(0);
  // The document is in no file yet, as before.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();

  const plain = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save a copy', exact: true }).click();
  const whole = readFileSync(await (await plain).path());
  const small = readFileSync(await copy.path());
  expect(small.byteLength).toBeLessThan(whole.byteLength / 2);

  const other = await page.context().newPage();
  await start(other);
  await drop(other, [
    { name: 'small.pdf', type: 'application/pdf', data: small.toString('base64') },
  ]);
  await expect(other.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
  );
  await expect(other.locator('[data-piece="pill"] [data-cap]').first()).toHaveText('1 / 2');
});

test('a page of text is as small as it gets', async ({ page }) => {
  await start(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  const text = readFileSync(new URL('../../../test/fixtures/simple-text.pdf', import.meta.url));
  await drop(page, [{ name: 'a.pdf', type: 'application/pdf', data: text.toString('base64') }]);
  await saveSmaller(page);
  await expect(page.getByRole('alert')).toHaveText(
    'This file is already about as small as it gets.',
  );
  expect(downloads).toBe(0);
});

test('the line says so while it works, and Cancel leaves nothing', async ({ page }) => {
  // The compressor never comes.
  await page.route(/compress\.worker/, () => undefined);
  await start(page);
  await dropPhotos(page);
  let downloads = 0;
  page.on('download', () => (downloads += 1));
  await saveSmaller(page);
  const line = page.locator('[data-smaller-line]');
  await expect(line).toContainText('Making it smaller…');
  await line.getByRole('button', { name: 'Cancel' }).click();
  await expect(line).toHaveCount(0);

  await page.unroute(/compress\.worker/);
  await saveSmaller(page);
  await expect(page.locator('[data-offer]')).toContainText('Saved:');
  expect(downloads).toBe(1);
});
