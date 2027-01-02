/**
 * Changing text on the phone (DSN-178): a paragraph tapped is in the bar over the keyboard and
 * changes on its page as one types; Done writes it as one step; another one tapped writes the
 * first; what cannot be written stays, says why, and goes only by Discard.
 *
 * Changing text is the engine's work, so this spec runs it. What the page says is read from the
 * names of its text, which are made from the page anew after every change.
 */
import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  bar,
  broken,
  button,
  finger,
  FIXTURES,
  form,
  keyboard,
  keptChanges,
  noPicker,
  ON_PHONE,
  openFixture,
  reader,
  startEdit,
  still,
} from './pocket-kit';
import { rawPdf } from './raw-pdf';
import { NATIVE_TOUCH } from './touch';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

/** The text of page 1 that can be tapped, in order: a heading, then one paragraph. */
const targets = (page: Page) => page.locator('[data-text-page="0"] [data-text-target]');
const saying = (page: Page, words: string | RegExp) =>
  page.locator('[data-text-page="0"]').getByRole('button', { name: words });
const field = (page: Page) => form(page, 'text-open').getByRole('textbox');
const HEADING = 'PAGE 1 OF simple-text';
const BODY = /^Edit text: This is page 1/;

async function start(page: Page): Promise<void> {
  await page.goto('./');
  await openFixture(page, 'simple-text.pdf');
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
  await startEdit(page, 'Edit text');
  await form(page, 'text').waitFor();
  await targets(page).first().waitFor({ timeout: 30_000 });
  await still(page);
}
/** Taps `text`; the phone's keyboard comes for the field, and the text is open. */
async function open(page: Page, text: Locator): Promise<void> {
  await text.tap();
  await expect(field(page)).toBeFocused();
  await keyboard(page, 290);
  // Its button is gone once its editor is there.
  await expect(text).toHaveCount(0);
  await page.locator('[data-text-open]:not([data-settling])').waitFor();
}
const done = (page: Page) => button(page, 'Done').tap();

test('a tapped paragraph is typed over the keyboard, is written as one step, and undone', async ({
  page,
}) => {
  await start(page);
  await expect(form(page, 'text')).toContainText('Tap the text to change.');
  expect(await broken(page)).toEqual([]);

  await open(page, saying(page, BODY));
  await expect(field(page)).toHaveValue(/^This is page 1 of a .* set in Helvetica\.$/);
  await still(page);
  expect(await broken(page)).toEqual([]);
  // What was tapped stands over the bar, itself over the keyboard.
  const text = await page.locator('[data-text-open]').boundingBox();
  const glass = await bar(page).boundingBox();
  if (text === null || glass === null) throw new Error('nothing open');
  expect(text.y + text.height / 2).toBeLessThan(glass.y);
  expect(text.y).toBeGreaterThan(0);
  expect(glass.y + glass.height).toBeLessThanOrEqual(page.viewportSize()!.height - 290);

  await field(page).press('ControlOrMeta+a');
  await page.keyboard.type('Changed on a phone.');
  await expect(page.locator('canvas[data-edit-preview]')).toBeVisible();
  await done(page);
  await form(page, 'text').waitFor();
  await keyboard(page, 0);
  await expect(saying(page, 'Edit text: Changed on a phone.')).toBeVisible();
  await expect(saying(page, BODY)).toHaveCount(0);
  // The keyboard goes on from the text that was closed.
  await expect(saying(page, 'Edit text: Changed on a phone.')).toBeFocused();
  await expect.poll(() => keptChanges(page)).toBe(1);

  await button(page, 'Undo').tap();
  await expect(saying(page, BODY)).toBeVisible();
  await expect(button(page, 'Undo')).toHaveCount(0);
});

test('another text tapped writes the first, and the keyboard stays', async ({ page }) => {
  await start(page);
  await open(page, saying(page, BODY));
  await field(page).press('ControlOrMeta+a');
  await page.keyboard.type('The first one.');
  await saying(page, HEADING).tap();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue(HEADING);
  await expect(saying(page, 'Edit text: The first one.')).toBeVisible();
  await expect(saying(page, HEADING)).toHaveCount(0);
  // Enter writes; it never makes a line.
  await field(page).press('End');
  await page.keyboard.type(' 2');
  await page.keyboard.press('Enter');
  await form(page, 'text').waitFor();
  await expect(saying(page, `${HEADING} 2`)).toBeVisible();
  await expect.poll(() => keptChanges(page)).toBe(2);
});

test('bold and a colour act on the whole paragraph, and what is typed stays', async ({ page }) => {
  await start(page);
  await open(page, saying(page, BODY));
  await page.keyboard.type('X');
  const typed = await field(page).inputValue();
  const bold = form(page, 'text-open').getByRole('button', { name: 'Bold' });
  await expect(bold).toHaveAttribute('aria-pressed', 'false');
  await bold.tap();
  await expect(bold).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Blue').tap();
  await expect(button(page, 'Blue')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue(typed);
  await done(page);
  await form(page, 'text').waitFor();
  await expect.poll(() => keptChanges(page)).toBe(3);
});

test('a letter no font has keeps the text open and says why, until it is discarded', async ({
  page,
}) => {
  await start(page);
  await open(page, saying(page, BODY));
  await field(page).press('ControlOrMeta+a');
  await page.keyboard.type('\u{1F600}');
  const note = form(page, 'text-open').getByRole('status');
  await expect(note).toHaveText(/^This font cannot write/);
  await still(page);
  expect(await broken(page)).toEqual([]);
  await done(page);
  await page.goBack();
  await expect(note).toHaveText(/^This font cannot write/);
  await expect(field(page)).toHaveValue('\u{1F600}');
  await button(page, 'Discard').tap();
  await form(page, 'text').waitFor();
  await expect(saying(page, BODY)).toBeVisible();
  expect(await keptChanges(page)).toBe(0);
});

test('Back writes the text, ends the tool, and then goes home', async ({ page }) => {
  await start(page);
  await open(page, saying(page, HEADING));
  await field(page).press('End');
  await page.keyboard.type(' 2');
  await page.goBack();
  await form(page, 'text').waitFor();
  await expect(saying(page, `${HEADING} 2`)).toBeVisible();
  await page.goBack();
  await form(page, 'reading').waitFor();
  await expect(targets(page)).toHaveCount(0);
  await page.goBack();
  await form(page, 'home').waitFor();
});

test('a tap beside the text writes it, and the page is back where it was', async ({ page }) => {
  await start(page);
  const before = await reader(page).evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await open(page, saying(page, HEADING));
  await still(page);
  await page.keyboard.type('A');
  const text = await page.locator('[data-text-open]').boundingBox();
  if (text === null) throw new Error('nothing open');
  await page.touchscreen.tap(200, Math.max(20, text.y - 30));
  await form(page, 'text').waitFor();
  await keyboard(page, 0);
  await still(page);
  expect(await reader(page).evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual(before);
});

test('a finger still moves the pages over their text', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', NATIVE_TOUCH);
  await start(page);
  const { touch } = await finger(page);
  await touch('touchStart', [[200, 500]]);
  for (let y = 480; y >= 200; y -= 20) await touch('touchMove', [[200, y]]);
  await touch('touchEnd', []);
  await expect.poll(() => reader(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(150);
  await expect(form(page, 'text')).toBeVisible();
});

test('the last line of the last page comes over the open bar', async ({ page }) => {
  const words = 'BT /F1 14 Tf 60 14 Td (The very last line.) Tj ET';
  await page.goto('./');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    button(page, 'Open a PDF').tap(),
  ]);
  await chooser.setFiles({
    name: 'foot.pdf',
    mimeType: 'application/pdf',
    buffer: rawPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
      `<< /Length ${words.length} >>\nstream\n${words}\nendstream`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ]),
  });
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
  await startEdit(page, 'Edit text');
  await open(page, saying(page, /The very last line/));
  await still(page);
  const [text, glass] = await Promise.all([
    page.locator('[data-text-open]').boundingBox(),
    bar(page).boundingBox(),
  ]);
  if (text === null || glass === null) throw new Error('nothing open');
  expect(text.y + text.height).toBeLessThanOrEqual(glass.y);
});

test('a page without text says so', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'scan-text.pdf');
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
  await startEdit(page, 'Edit text');
  await expect(form(page, 'text')).toContainText('No text on this page.');
  await done(page);
  await form(page, 'reading').waitFor();
});

test.describe('in Turkish on a narrow phone', () => {
  test.use({ locale: 'tr-TR', viewport: { width: 360, height: 740 } });
  test('both forms fit', async ({ page }) => {
    await page.goto('./');
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'PDF aç').tap();
    await (await chooser).setFiles(`${FIXTURES}simple-text.pdf`);
    await form(page, 'reading').getByRole('button', { name: 'Düzenle', exact: true }).tap();
    await form(page, 'edit').getByRole('button', { name: 'Metni düzenle', exact: true }).tap();
    await form(page, 'text').waitFor();
    await targets(page).nth(1).waitFor({ timeout: 30_000 });
    await still(page);
    expect(await broken(page)).toEqual([]);
    await open(page, saying(page, /This is page 1/));
    await still(page);
    expect(await broken(page)).toEqual([]);
  });
});
