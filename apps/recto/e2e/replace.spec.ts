/**
 * Replace (DSN-182, TXT-34), against the built app: find's second row, there only in the edit mode;
 * the match in view written and the next one shown; All, with its one line and one undo; a word
 * inside its own replacement left alone; Escape, and the keys that go there.
 *
 * It writes on the page, so this spec runs the engine; nothing waits on its pixels.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1440, height: 900 } });

const field = (page: Page) => page.locator('[data-find-field]');
const word = (page: Page) => page.locator('[data-replace-field]');
const count = (page: Page) => page.locator('[data-find-count]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const one = (page: Page) => page.locator('[data-replace="one"]');
const all = (page: Page) => page.locator('[data-replace="all"]');
const line = (page: Page) => page.locator('[data-offer]');
/** A write opens and closes its page in the engine, for each paragraph: seconds on a busy machine. */
const WRITTEN = { timeout: 30_000 };

/** Opens a fixture by a drop, as a drag from the desktop would. */
async function openFixture(page: Page, name: string): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: readFileSync(new URL(name, FIXTURES)).toString('base64') },
  );
  await expect(page.locator('[data-page-index="0"]')).toBeVisible();
}

/** The edit mode, find open on `query`. */
async function find(page: Page, query: string): Promise<void> {
  await button(page, 'Edit').click();
  await page.keyboard.press('Control+f');
  await page.keyboard.type(query);
}

test('the row is there in the edit mode only, and Ctrl+H goes to it', async ({ page }) => {
  await openFixture(page, 'markdown-source.pdf');
  await button(page, 'Find').click();
  await page.keyboard.type('fixture');
  await expect(count(page)).toHaveText('1 / 6');
  await expect(word(page)).toHaveCount(0);
  await page.keyboard.press('Control+h');
  await expect(word(page)).toBeFocused();
  await expect(count(page)).toHaveText('1 / 6');
  await expect(page.getByRole('toolbar', { name: 'Replace' })).toBeVisible();

  // Back to reading: it goes, find stays.
  await button(page, 'Read').click();
  await expect(word(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue('fixture');
  await button(page, 'Edit').click();
  await expect(word(page)).toBeVisible();
  // Escape in it closes find, and the row with it.
  await word(page).focus();
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect(word(page)).toHaveCount(0);

  // With nothing to look for, the word to find comes first.
  await page.keyboard.press('Control+h');
  await expect(field(page)).toBeFocused();
  await expect(one(page)).toBeDisabled();
  await expect(all(page)).toBeDisabled();
});

test('Replace writes the match in view and shows the next; Ctrl+Z in its field takes it back', async ({
  page,
}) => {
  await openFixture(page, 'markdown-source.pdf');
  await find(page, 'fixture');
  await expect(count(page)).toHaveText('1 / 6');
  await page.keyboard.press('Tab');
  await expect(word(page)).toBeFocused();
  await page.keyboard.type('sample');
  await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText('1 / 5', WRITTEN);
  await expect(line(page)).toHaveCount(0);
  await expect(word(page)).toBeFocused();
  // Taken back: the word is there again, and the ring stays on the match it had gone to.
  await page.keyboard.press('Control+z');
  await expect(count(page)).toHaveText('2 / 6', WRITTEN);
  await expect(word(page)).toHaveValue('sample');

  // Replaced by words that hold it: the ring passes them.
  await word(page).fill('fixture set');
  await one(page).click();
  await expect(count(page)).toHaveText('3 / 6', WRITTEN);
  await button(page, 'Previous match').click();
  await expect(count(page)).toHaveText('2 / 6');
  await one(page).click();
  await expect(line(page)).toContainText('It already says so.', WRITTEN);
  await expect(line(page).getByRole('button', { name: 'Undo' })).toHaveCount(0);
});

test('All replaces every match as one step, and says so once', async ({ page }) => {
  await openFixture(page, 'markdown-source.pdf');
  await find(page, 'fixture');
  await expect(count(page)).toHaveText('1 / 6');
  await word(page).fill('sample');
  await expect(all(page)).toHaveAccessibleName('Replace all 6');
  await all(page).click();
  await expect(line(page)).toContainText('6 replaced.', WRITTEN);
  await expect(count(page)).toHaveText('No matches');
  await line(page).getByRole('button', { name: 'Undo' }).click();
  await expect(count(page)).toHaveText('1 / 6', WRITTEN);
  await expect(line(page)).toHaveCount(0);

  // Never twice: the words it wrote hold the word it looks for.
  await word(page).fill('fixture set');
  await all(page).click();
  await expect(line(page)).toContainText('6 replaced.', WRITTEN);
  await expect(count(page)).toHaveText('1 / 6');
  await all(page).click();
  await expect(line(page)).toContainText('It already says so.', WRITTEN);
  await expect(count(page)).toHaveText('1 / 6');
});

test('a word spelled otherwise on the page is found but not written over', async ({ page }) => {
  await openFixture(page, 'text-edit-corpus/cid-turkish.pdf');
  await find(page, 'cocuk');
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
  await word(page).fill('Kedi');
  await one(page).click();
  await expect(line(page)).toContainText(
    'Spelled differently here. Type it as on the page.',
    WRITTEN,
  );
  await expect(count(page)).toHaveText(/^1 \/ \d+$/);
});
