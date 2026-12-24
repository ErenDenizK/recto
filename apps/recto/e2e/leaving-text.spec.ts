/**
 * Leaving the words being typed, and what Save says of them (DSN-157), against the built app with
 * the engine: every way out takes them, over what is below too, as one step with the way back in
 * a line; only what cannot be written stays, and goes with Discard alone; Save is never "Saved"
 * meanwhile, and takes them first. The keyboard stays with the paragraph. What a written file
 * loses, its password or its signature, is said before; and a file without a page is no document.
 */
import { readFileSync } from 'node:fs';

import { type Download, expect, type Page, test } from '@playwright/test';

import { rawPdf } from './raw-pdf';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  // As in a browser without a save picker: Save downloads, and the file can be read back.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: /^Sav(e|ed|ing)$/ });
const field = (page: Page) => page.locator('[data-edit-field]');
const editor = (page: Page) => page.locator('[data-edit-editor]');
const note = (page: Page) => page.locator('[data-edit-note]');
const offer = (page: Page) => page.locator('[data-offer]');
const target = (page: Page, start: string) =>
  page.getByRole('button', { name: new RegExp(`^Edit text: ${start}`) }).first();

async function drop(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([raw], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64') },
  );
}

const rendered = (page: Page) =>
  expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );

async function open(page: Page, name: string, bytes: Buffer = fixture(name)): Promise<void> {
  await drop(page, name, bytes);
  await rendered(page);
}

/** Opens the paragraph that starts with `start` by a press at its end, and types `words` there. */
async function typeAfter(page: Page, start: string, words: string): Promise<void> {
  await expect(target(page, start)).toBeVisible({ timeout: 30_000 });
  // Back from the pages mode, the page is in the air over its text until it lands.
  await expect(page.locator('[data-flying]')).toHaveCount(0);
  const box = await target(page, start).boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 6);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(words);
  await expect(field(page)).toHaveValue(new RegExp(`${words}$`));
}

/** The words that do not fit: the line under the paragraph is another one. */
const OVER = ' One more word';
const FIRST = 'This is page 1';
const SAID = 'The text runs into what is below.';

test('every way out takes the words, says where they run, and gives them back as one step', async ({
  page,
}) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  const ways: readonly (readonly [string, () => Promise<void>, () => Promise<void>])[] = [
    [
      'another tool',
      () => button(page, 'Pen').click(),
      () => expect(button(page, 'Pen')).toHaveAttribute('aria-pressed', 'true'),
    ],
    [
      'reading',
      () => button(page, 'Read').click(),
      () => expect(page.locator('[data-piece="rail"]')).toHaveCount(0),
    ],
    [
      'the pages',
      () => button(page, 'Pages').click(),
      () => expect(page.locator('[role="option"]').first()).toBeVisible(),
    ],
    [
      'another paragraph',
      () => target(page, 'PAGE 1 OF').click(),
      () => expect(field(page)).toHaveValue('PAGE 1 OF simple-text'),
    ],
    [
      'Escape',
      () => page.keyboard.press('Escape'),
      () => expect(editor(page)).toHaveCount(0, { timeout: 20_000 }),
    ],
  ];
  for (const [name, leave, left] of ways) {
    await test.step(name, async () => {
      await typeAfter(page, FIRST, OVER);
      await leave();
      await left();
      await expect(offer(page)).toContainText(SAID);
      await expect(saveButton(page)).toHaveText('Save');
      await offer(page).getByRole('button', { name: 'Undo' }).click();
      await expect(offer(page)).toHaveCount(0);
      await expect(saveButton(page)).toHaveText('Saved');
      await button(page, 'Edit').click();
      if ((await button(page, 'Edit text').getAttribute('aria-pressed')) !== 'true') {
        await button(page, 'Edit text').click();
      }
      await expect(target(page, FIRST)).toHaveAccessibleName(/(?<!word)$/, { timeout: 20_000 });
    });
  }

  // Home: the document lies on its sheet with its words, and is brought back with them.
  await typeAfter(page, FIRST, OVER);
  await button(page, 'recto: Home').click();
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await page
    .getByRole('button', { name: /simple-text/ })
    .first()
    .click();
  await rendered(page);
  await expect(saveButton(page)).toHaveText('Save');
});

test('a press on the paragraph the words have grown over opens that one', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  const fox = await target(page, 'The quick brown fox')
    .boundingBox({ timeout: 30_000 })
    .then((box) => box ?? Promise.reject(new Error('no box')));
  await typeAfter(page, FIRST, OVER);
  await expect
    .poll(async () => {
      const box = await editor(page).boundingBox();
      return box === null ? 0 : box.y + box.height;
    })
    .toBeGreaterThan(fox.y + fox.height / 2);
  // Beside the last of the words typed, on the other paragraph's.
  await page.mouse.click(fox.x + fox.width - 4, fox.y + fox.height / 2);
  await expect(field(page)).toHaveValue(/^The quick brown fox/, { timeout: 20_000 });
  await page.keyboard.press('End');
  await page.keyboard.type(' Ran');
  await expect(field(page)).toHaveValue(/dog\. Ran$/);
});

test('typed words are never called saved, and Save takes them into the file', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await expect(saveButton(page)).toHaveText('Saved');
  await button(page, 'Edit').click();
  await typeAfter(page, FIRST, OVER);
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  // Taken back by hand: nothing to save.
  for (const _ of OVER) await page.keyboard.press('Backspace');
  await expect(saveButton(page)).toHaveText('Saved');
  await page.keyboard.type(OVER);

  let download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const first = await download;
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(offer(page)).toContainText(SAID);

  // A text box open with words in it is the same.
  await page.locator('[data-tool="textbox"]').click();
  const sheet = await page.locator('[data-page-index="0"]').boundingBox();
  if (!sheet) throw new Error('no page');
  await page.mouse.click(sheet.x + 200, sheet.y + 500);
  await expect(page.locator('[data-textbox-editor]')).toBeFocused();
  await page.keyboard.type('Box');
  await expect(saveButton(page)).toHaveText('Save');
  download = page.waitForEvent('download');
  await saveButton(page).click();
  await download;
  await expect(saveButton(page)).toHaveText('Saved');

  // The first file, opened alone, holds the words.
  await button(page, 'recto: Home').click();
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await open(page, 'saved.pdf', readFileSync(await first.path()));
  await button(page, 'Edit').click();
  await button(page, 'Edit text').click();
  await expect(
    page.getByRole('button', { name: /^Edit text: This is page 1/ }).first(),
  ).toBeVisible({ timeout: 30_000 });
  await target(page, FIRST).focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toHaveValue(/One more word/);
});

/** Two pages; the first ends with a paragraph right at its foot. */
function footPdf() {
  const content = 'BT /F1 18 Tf 72 40 Td (The last line of the page) Tj ET';
  const page = (contents: string) =>
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
    `${contents}/Resources << /Font << /F1 5 0 R >> >> >>`;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    page('/Contents 4 0 R '),
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    page(''),
  ]);
}

test('words that would run off the page stay until they are shortened or discarded', async ({
  page,
}) => {
  await open(page, 'foot.pdf', footPdf());
  await button(page, 'Edit').click();
  const last = target(page, 'The last line');
  await expect(last).toBeAttached({ timeout: 30_000 });
  await last.focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  const words = ' and more words of it'.repeat(12);
  await page.keyboard.insertText(words);
  const said = 'The text would run off the page. Shorten it.';
  // Said in the pause, with nothing to press: the person is still writing.
  await expect(note(page)).toHaveText(said);
  await expect(button(page, 'Discard')).toHaveCount(0);

  // The first try to leave offers the way out, wherever the page stands; Save is no way round it.
  await page.locator('[data-reader-viewport]').evaluate((el) => el.scrollTo(0, 1100));
  await button(page, 'Read').click();
  await expect(button(page, 'Discard')).toBeVisible();
  await expect(note(page)).toHaveText(said);
  await page.keyboard.press('Control+s');
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  await expect(field(page)).toHaveValue(`The last line of the page${words}`);

  // Writing on takes the button away again.
  await field(page).focus();
  await page.keyboard.press('Backspace');
  await expect(button(page, 'Discard')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await button(page, 'Discard').click();
  await expect(editor(page)).toHaveCount(0);
  await expect(last).toBeFocused();
  await expect(last).toHaveAccessibleName('Edit text: The last line of the page');
  await expect(saveButton(page)).toHaveText('Saved');
  await button(page, 'Read').click();
  await expect(page.locator('[data-piece="rail"]')).toHaveCount(0);
});

test('the keyboard stays with the paragraph it edited', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  const heading = target(page, 'PAGE 1 OF');
  await expect(heading).toBeVisible({ timeout: 30_000 });
  await heading.focus();
  for (const [i, end] of [' a', ' ab'].entries()) {
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(i === 0 ? ' a' : 'b');
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(heading).toHaveAccessibleName(`Edit text: PAGE 1 OF simple-text${end}`);
    await expect(heading).toBeFocused();
  }
  // The next block, over what is below, and unchanged (a page's blocks are one Tab stop, TXT-30).
  await page.keyboard.press('ArrowDown');
  await expect(target(page, FIRST)).toBeFocused();
  for (const words of [OVER, '']) {
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    if (words !== '') await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(target(page, FIRST)).toBeFocused();
  }
});

/** Turns the first page, a change that needs no text. */
async function turn(page: Page): Promise<void> {
  await button(page, 'Pages').click();
  await page.locator('[role="option"][aria-posinset="1"]').click();
  await button(page, 'Rotate').click();
  await expect(saveButton(page)).toHaveText('Save');
}

test('a file that would lose its password or its signature says so before it is written, once', async ({
  page,
}) => {
  const written: Download[] = [];
  page.on('download', (download) => written.push(download));
  await drop(page, 'locked.pdf', fixture('encrypted-aes-256.pdf'));
  await page.getByRole('textbox', { name: 'Password' }).fill('user');
  await page.keyboard.press('Enter');
  await rendered(page);
  await turn(page);
  const card = page.locator('[data-notice="losses"]');
  await saveButton(page).click();
  await expect(card).toContainText('Save locked anyway?');
  await expect(card).toContainText('The copy with your changes will open without a password.');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');
  expect(written).toHaveLength(0);

  await page.keyboard.press('Control+s');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(1);
  // Said and agreed to: not again for this document.
  await button(page, 'Rotate').click();
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(2);
  await expect(card).toHaveCount(0);

  await button(page, 'recto: Home').click();
  await open(page, 'signed-approval.pdf');
  await turn(page);
  await saveButton(page).click();
  await expect(card).toContainText(
    'Its digital signature will not be valid in the copy with your changes.',
  );
  await expect(card).not.toContainText('password');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(saveButton(page)).toHaveText('Saved');
});

test('a file without a page is said to have none, and opens nothing', async ({ page }) => {
  const empty = rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [] /Count 0 >>',
  ]);
  await drop(page, 'empty.pdf', empty);
  await expect(page.locator('[data-notice="empty"]')).toContainText(
    'empty.pdf could not be opened: it has no pages.',
  );
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
});

test('Print takes the words being typed first', async ({ page }) => {
  await page.evaluate(() => {
    window.print = () => {
      const open = document.querySelector('[data-edit-field]') !== null;
      document.documentElement.dataset.printed = open ? 'typing' : 'taken';
    };
  });
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  await typeAfter(page, FIRST, OVER);
  await page.keyboard.press('Control+p');
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'taken', { timeout: 30_000 });
  await expect(offer(page)).toContainText(SAID);
});
