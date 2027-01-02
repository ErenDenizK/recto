/**
 * Recognising text (PRD-49, PF-55), against the built app with the real recogniser: a scan gets
 * words that are found and that are in the saved file, the offer takes them back, a page with text
 * is left alone, and photos open as one document whose words are recognised too.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1440, height: 900 } });
// The recogniser starts, and reads a page in some seconds.
test.setTimeout(120_000);

interface Dropped {
  readonly name: string;
  readonly type: string;
  readonly data: string;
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

const pdf = (name: string, data: Buffer): Dropped => ({
  name,
  type: 'application/pdf',
  data: data.toString('base64'),
});

async function start(page: Page): Promise<void> {
  // Save hands the file to the browser as a download.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showSaveFilePicker'));
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
}

async function recognize(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Recognize text', exact: true }).click();
}

const offer = (page: Page) => page.locator('[data-offer]');
const matches = (page: Page) => page.locator('[data-find-marks] > span');

async function find(page: Page, words: string): Promise<void> {
  await page.keyboard.press('Control+f');
  await page.locator('[data-find-field]').fill(words);
}

test('the words of a scan are found, saved in the file and taken back', async ({ page }) => {
  await start(page);
  await drop(page, [pdf('scan.pdf', readFileSync(new URL('scan-turkish.pdf', FIXTURES)))]);
  await recognize(page);
  await expect(offer(page)).toContainText('can now be selected', { timeout: 90_000 });

  const words = await page.evaluate(
    () => document.querySelector('[data-reader-viewport]')?.textContent,
  );
  expect(words).toMatch(/\p{L}{4}/u);
  const word = /\p{L}{6,}/u.exec(words ?? '')?.[0] ?? '';
  await find(page, word);
  await expect(matches(page).first()).toBeVisible();
  await page.keyboard.press('Escape');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = readFileSync(await (await download).path());
  await page.keyboard.press('Control+z');

  const other = await page.context().newPage();
  await start(other);
  await drop(other, [pdf('again.pdf', saved)]);
  await find(other, word);
  await expect(matches(other).first()).toBeVisible();
  await other.keyboard.press('Escape');
  await recognize(other);
  await expect(other.getByRole('alert')).toHaveText(
    'The text of these pages can be selected already.',
  );
});

test('the offer takes the words back', async ({ page }) => {
  await start(page);
  await drop(page, [pdf('scan.pdf', readFileSync(new URL('scan-text.pdf', FIXTURES)))]);
  await recognize(page);
  await expect(offer(page)).toBeVisible({ timeout: 90_000 });
  const text = page.locator('[data-page-index="0"]');
  await expect(text).toHaveText(/\p{L}{4}/u);
  await offer(page).getByRole('button', { name: 'Undo' }).click();
  await expect(text).not.toHaveText(/\p{L}{4}/u);
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible();
});

test('photos open as one document, and their words are recognised', async ({ page }) => {
  await start(page);
  const photos = await page.evaluate(() =>
    ['Invoice number seven', 'Second page of paper'].map((words, i) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [1200, 1600];
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No canvas');
      context.fillStyle = '#f4f1ea';
      context.fillRect(0, 0, 1200, 1600);
      context.fillStyle = '#222';
      context.font = '64px sans-serif';
      context.fillText(words, 120, 300);
      const type = i === 0 ? 'image/jpeg' : 'image/png';
      const data = canvas.toDataURL(type).split(',')[1] ?? '';
      return { name: `photo-${i + 1}.${i === 0 ? 'jpg' : 'png'}`, type, data };
    }),
  );
  await drop(page, photos);
  await expect(page.locator('[data-title]')).toHaveText('photo-1');
  // It is in no file yet.
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  await recognize(page);
  await expect(offer(page)).toContainText('2 pages', { timeout: 90_000 });
  await find(page, 'Invoice number seven');
  await expect(matches(page)).toHaveCount(1);
  await page.locator('[data-find-field]').fill('Second page');
  await expect(matches(page)).toHaveCount(1);
});

test('a sheet photographed on a table, on its head, is read column by column (PF-60)', async ({
  page,
}) => {
  const columns = [
    ['The harbour opens', 'early in the morning', 'and boats leave', 'before the sun is up.'],
    ['Nobody waits there', 'after seven because', 'the market begins', 'on the other side.'],
  ];
  await start(page);
  const photo = await page.evaluate((columns) => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1500, 2000];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No canvas');
    // The table and its grain.
    for (let x = 0; x < 1500; x += 6) {
      context.fillStyle = `rgb(${[90, 66, 46].map((v) => v + 18 * Math.sin(x / 11)).join()})`;
      context.fillRect(x, 0, 6, 2000);
    }
    context.translate(750, 1000);
    context.rotate(Math.PI + 0.06);
    context.fillStyle = '#f2efe8';
    context.fillRect(-600, -850, 1200, 1700);
    context.fillStyle = '#26242a';
    context.font = '46px serif';
    columns.forEach((lines, c) => {
      for (let n = 0; n < 3; n += 1) {
        lines.forEach((words, i) => {
          context.fillText(words, -540 + c * 580, -740 + (n * 4 + i) * 72);
        });
      }
    });
    const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
    return { name: 'table.jpg', type: 'image/jpeg', data };
  }, columns);
  await drop(page, [photo]);
  await recognize(page);
  await expect(offer(page)).toContainText('can now be selected', { timeout: 90_000 });
  await expect(page.locator('[data-page-index="0"]')).toHaveText(/morning/);
  const lines = await page.locator('[data-page-index="0"] [data-line]').allTextContents();
  const read = lines.join(' ').replace(/\s+/gu, ' ');
  const whole = columns.map((column) => Array(3).fill(column.join(' ')).join(' ')).join(' ');
  expect(read).toContain(whole.slice(0, 120));
  expect(read).toContain(whole.slice(-120));
});
