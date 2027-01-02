/**
 * Filling a form on the phone (DSN-177), against the built app with the engine: every kind of
 * field from the page and the bar, the keyboard over it, where the page goes and comes back to,
 * undo, what the shared file holds, and words that cannot be written. The form is written here
 * (`raw-form.ts`).
 */
import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  bar,
  broken,
  button,
  finger,
  form,
  given,
  keyboard,
  noPicker,
  ON_PHONE,
  putSheet,
  reader,
  still,
} from './pocket-kit';
import { rawForm } from './raw-form';

test.use(ON_PHONE);

/** The iPhone's keyboard over a phone of this height, near enough. */
const KEYS = 290;

/** A field on the page, by the name the file gives it, and which of its boxes. */
const field = (page: Page, name: string, box = 0) =>
  page.locator(`[data-fields] [data-stop$=" ${box} ${name}"]`);
/** What is typed in, in the bar. */
const input = (page: Page) => form(page, 'field').locator('input, textarea');
const row = (page: Page, name: string) =>
  form(page, 'field-choice').getByRole('option', { name, exact: true });
const done = (page: Page) => button(page, /^(Done|Bitti)$/).tap();

async function choose(page: Page, bytes: Buffer, name = 'form.pdf'): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, /^(Open a PDF|PDF aç)$/).tap();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer: bytes });
  await form(page, 'reading').waitFor();
  await field(page, 'name').waitFor({ timeout: 30_000 });
  await still(page);
}
/** The page's own picture shows every value. */
const settled = (page: Page) => expect(page.locator('[data-field-words]')).toHaveCount(0);

async function type(page: Page, name: string, text: string): Promise<void> {
  await field(page, name).tap();
  await expect(input(page)).toBeFocused();
  await input(page).fill(text);
}

test.beforeEach(async ({ page }) => {
  await noPicker(page);
  await putSheet(page);
  await page.goto('./');
});

test('from a tap on a field to Done, over the pages, and back again a field at a time', async ({
  page,
}) => {
  await choose(page, rawForm());
  // Read only: nothing lies over it.
  await expect(field(page, 'total')).toHaveCount(0);
  await expect(field(page, 'name')).toHaveAccessibleName('Your name');
  const at = () => reader(page).evaluate((el) => [el.scrollLeft, el.scrollTop, el.scrollHeight]);
  const before = await at();

  await field(page, 'name').tap();
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAttribute('placeholder', 'Your name');
  await expect(input(page)).toHaveAttribute('enterkeyhint', 'next');
  await page.keyboard.type('Şükrü Iğdırlı');
  await expect(page.locator('[data-field-words]')).toHaveText('Şükrü Iğdırlı');
  await button(page, 'Next field').tap();
  // The same control: the keyboard never went.
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAccessibleName('iban');
  await page.keyboard.type('TR12ĞİŞ9012 and no more');
  await page.keyboard.press('Enter');
  await expect(input(page)).toHaveAccessibleName('secret');
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveAttribute('type', 'password');
  await page.keyboard.type('gizli');
  await button(page, 'Next field').tap();
  await expect(input(page)).toHaveAccessibleName('notes');
  await page.keyboard.type('İlk satır');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ikinci');
  await expect(input(page)).toHaveValue('İlk satır\nikinci');
  await button(page, 'Next field').tap();
  // Past choices and boxes, on the page after: the last.
  await expect(input(page)).toHaveAccessibleName('place');
  await expect(field(page, 'place')).toBeInViewport({ ratio: 1 });
  await expect(button(page, 'Next field')).toBeDisabled();
  await expect(input(page)).toHaveAttribute('enterkeyhint', 'done');
  await page.keyboard.type('Iğdır');
  await page.keyboard.press('Enter');

  await expect(form(page, 'reading')).toBeVisible();
  // What the app moved it puts back.
  await expect(field(page, 'name')).toBeInViewport({ ratio: 1 });
  await settled(page);
  await still(page);
  expect(await at()).toEqual(before);
  await expect(field(page, 'name')).toHaveAccessibleName('Your name: Şükrü Iğdırlı');
  await expect(field(page, 'iban')).toHaveAccessibleName('iban: TR12ĞİŞ901');
  await expect(field(page, 'secret')).toHaveAccessibleName('secret');

  await button(page, 'Undo').tap();
  await expect(field(page, 'place')).toHaveAccessibleName('place');
  await button(page, 'Undo').tap();
  await expect(field(page, 'notes')).toHaveAccessibleName('notes');
  await expect(field(page, 'iban')).toHaveAccessibleName('iban: TR12ĞİŞ901');
});

test('a box is ticked, a choice is picked from rows, and the shared file has the answers', async ({
  page,
}) => {
  await choose(page, rawForm());
  const agree = field(page, 'agree');
  await agree.tap();
  await expect(agree).toBeChecked();
  await expect(form(page, 'reading')).toBeVisible();
  const two = field(page, 'way', 1);
  await two.tap();
  await expect(two).toBeChecked();
  await agree.tap();
  await expect(agree).not.toBeChecked();
  await two.tap();
  await expect(two).toBeChecked();
  // A finger that misses it by 9 px has it all the same.
  const box = await agree.boundingBox();
  if (!box) throw new Error('no box');
  await page.touchscreen.tap(box.x - 9, box.y + box.height / 2);
  await expect(agree).toBeChecked();
  await expect(two).toBeChecked();

  await field(page, 'city').tap();
  await expect(form(page, 'field-choice')).toHaveAttribute('role', 'toolbar');
  await still(page);
  expect(await broken(page)).toEqual([]);
  // Opened by mistake: a tap on the page, and Back.
  await page.touchscreen.tap(20, 60);
  await expect(form(page, 'reading')).toBeVisible();
  await still(page);
  await field(page, 'city').tap();
  await row(page, 'Berlin').waitFor();
  await page.goBack();
  await expect(form(page, 'reading')).toBeVisible();
  await expect(field(page, 'city')).toHaveAccessibleName('city');
  await field(page, 'city').tap();
  await row(page, 'Istanbul').tap();
  await expect(form(page, 'reading')).toBeVisible();
  await expect(field(page, 'city')).toHaveAccessibleName('city: Istanbul');
  await field(page, 'city').tap();
  await expect(row(page, 'Istanbul')).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, 'Istanbul')).toBeFocused();
  await page.keyboard.press('Escape');

  await field(page, 'days').tap();
  await row(page, 'Thu').tap();
  await row(page, 'Mon').tap();
  await row(page, 'Tue').tap();
  await row(page, 'Mon').tap();
  await done(page);
  await expect(field(page, 'days')).toHaveAccessibleName('days: Tue, Thu');

  await field(page, 'job').tap();
  await row(page, 'Another answer').tap();
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('Öğretmen');
  await done(page);
  await type(page, 'name', 'Ayşe');
  // Beside the fields: it is left.
  await still(page);
  await page.touchscreen.tap(20, 60);
  await expect(form(page, 'reading')).toBeVisible();
  await settled(page);

  await button(page, /^Share/).tap();
  await expect.poll(async () => (await given(page)).length, { timeout: 30_000 }).toBe(1);
  const [file] = await given(page);
  await still(page);
  await button(page, 'Documents').tap();
  await form(page, 'home').waitFor();
  await still(page);
  await choose(page, Buffer.from(file?.bytes ?? '', 'base64'), 'filled.pdf');
  await expect(field(page, 'name')).toHaveAccessibleName('Your name: Ayşe');
  await expect(field(page, 'city')).toHaveAccessibleName('city: Istanbul');
  await expect(field(page, 'days')).toHaveAccessibleName('days: Tue, Thu');
  await expect(field(page, 'job')).toHaveAccessibleName('job: Öğretmen');
  await expect(agree).toBeChecked();
  await expect(two).toBeChecked();
});

test('the open field stands whole over the bar and the keyboard, near enough to read', async ({
  page,
  browserName,
}) => {
  await choose(page, rawForm());
  const above = async (name: string) => {
    await still(page);
    const [own, top] = await Promise.all([
      field(page, name).boundingBox(),
      bar(page)
        .boundingBox()
        .then((box) => box?.y ?? 0),
    ]);
    if (!own) throw new Error('no field');
    expect(own.y).toBeGreaterThan(0);
    expect(own.y + own.height).toBeLessThan(top);
    return own;
  };
  await field(page, 'job').tap();
  await above('job');
  await row(page, 'Another answer').tap();
  await keyboard(page, KEYS);
  await above('job');
  await done(page);
  await field(page, 'notes').tap();
  const own = await above('notes');
  // 12 pt letters that were 8 px high are 11 now.
  expect(own.height / 60).toBeCloseTo(11 / 12, 1);
  await input(page).fill('1\n2\n3\n4\n5\n6');
  await above('notes');
  expect((await input(page).boundingBox())?.height).toBe(116);
  // Four whole lines, the last of them the sixth: 24 px each, and room round them that stays.
  const lines = await input(page).evaluate((el) => [el.clientHeight, el.scrollTop]);
  expect(lines).toEqual([96, 48]);
  // Only Chromium's fingers are the browser's own, and move the page.
  if (browserName !== 'chromium') return;
  // A finger has moved the page since: it stays where the finger left it.
  const { touch } = await finger(page);
  await touch('touchStart', [[200, 300]]);
  for (const y of [280, 260, 240, 220]) await touch('touchMove', [[200, y]]);
  await touch('touchEnd', []);
  // A tap on a page that runs only stops it.
  await still(page);
  await done(page);
  await keyboard(page, 0);
  await settled(page);
  await still(page);
  const after = await field(page, 'notes').boundingBox();
  expect(after?.height).toBeCloseTo(own.height, 0);
});

test('two quick taps on boxes are two answers, and the page stays where it is', async ({
  page,
}) => {
  await choose(page, rawForm());
  const size = () => reader(page).evaluate((el) => [el.scrollHeight, el.scrollTop]);
  const before = await size();
  const agree = field(page, 'agree');
  const at = async (box: Locator) => {
    const own = await box.boundingBox();
    if (!own) throw new Error('no box');
    return [own.x + own.width / 2, own.y + own.height / 2] as const;
  };
  const [first, second] = [await at(agree), await at(field(page, 'way', 0))];
  await page.touchscreen.tap(...first);
  await page.touchscreen.tap(...first);
  await expect(agree).not.toBeChecked();
  await page.touchscreen.tap(...first);
  await page.touchscreen.tap(...second);
  await expect(agree).toBeChecked();
  await expect(field(page, 'way', 0)).toBeChecked();
  // Beside the fields it is still the reader's: the page comes nearer, and by then an earlier
  // pair would have been answered too.
  await still(page);
  expect(await size()).toEqual(before);
  await page.touchscreen.tap(300, 120);
  await page.touchscreen.tap(300, 120);
  await expect.poll(async () => (await size())[0]).toBeGreaterThan(before[0] ?? Infinity);
});

test('two fields that cannot be written are said one after the other', async ({ page }) => {
  await choose(page, rawForm());
  await type(page, 'name', '漢');
  await button(page, 'Next field').tap();
  await input(page).fill('漢');
  const said = form(page, 'field-failed');
  const ok = said.getByRole('button', { name: 'OK' });
  await expect(said).toBeVisible();
  // It can be pressed: the bar has come to rest.
  await ok.tap();
  const first = await input(page).getAttribute('aria-label');
  await input(page).fill('A');
  await done(page);
  await ok.tap();
  await expect(input(page)).not.toHaveAccessibleName(first ?? '');
  await expect(input(page)).toHaveValue('漢');
  await input(page).fill('B');
  await done(page);
  await expect(form(page, 'reading')).toBeVisible();
  await settled(page);
  await expect(field(page, 'name')).toHaveAccessibleName(/^Your name: [AB]$/);
  await expect(field(page, 'iban')).toHaveAccessibleName(/^iban: [AB]$/);
});

test('a letter no face here has: the bar says so, and nothing is left without its words', async ({
  page,
}) => {
  await choose(page, rawForm());
  await type(page, 'name', '漢 Ayşe');
  await done(page);
  const said = form(page, 'field-failed');
  await expect(said).toContainText('Your text is still here');
  await said.getByRole('button', { name: 'OK' }).tap();
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveValue('漢 Ayşe');
  await input(page).fill('Ayşe');
  await done(page);
  await expect(form(page, 'reading')).toBeVisible();
  await settled(page);
  await expect(field(page, 'name')).toHaveAccessibleName('Your name: Ayşe');
});

test('words typed and not left are there when the page comes back', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await choose(page, rawForm());
  await type(page, 'name', 'Ayşe Gül');
  await page.reload();
  await expect(field(page, 'name')).toHaveAccessibleName('Your name: Ayşe Gül', {
    timeout: 30_000,
  });
});

test('while something else is on no field can be pressed', async ({ page }) => {
  await choose(page, rawForm());
  const over = () =>
    field(page, 'name').evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return (
        document.elementFromPoint(left + width / 2, top + height / 2)?.closest('button') === el
      );
    });
  expect(await over()).toBe(true);
  await button(page, 'Find').tap();
  await form(page, 'find').waitFor();
  expect(await over()).toBe(false);
});

test.describe('lying down', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('the line typed in stands in the middle of the bar, and a long name begins at its beginning', async ({
    page,
  }) => {
    const long = 'Street, number, floor and district, all of it in one line or in several';
    await choose(page, rawForm({ notes: `/FT /Tx /Ff 4096 /TU (${long})` }));
    await field(page, 'notes').tap();
    await expect(input(page)).toHaveAttribute('placeholder', long);
    const at = () => input(page).evaluate((el) => [el.scrollTop, el.scrollHeight, el.clientHeight]);
    expect(await at()).toEqual([0, 24, 24]);
    await page.keyboard.type('one');
    for (const more of ['two', 'three']) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(more);
    }
    // WebKit stops 2 px short of the end, which nobody sees.
    const [top, ...rest] = await at();
    expect(Math.abs((top ?? 0) - 48)).toBeLessThanOrEqual(2);
    expect(rest).toEqual([72, 24]);
  });
});

for (const { width, height, locale } of [
  { width: 360, height: 740, locale: 'tr-TR' },
  { width: 402, height: 874, locale: 'en-US' },
]) {
  test.describe(`${width} × ${height}, ${locale}`, () => {
    test.use({ viewport: { width, height }, locale });

    test('every form of the bar keeps the rules', async ({ page }) => {
      await choose(page, rawForm());
      expect(await broken(page)).toEqual([]);
      await type(page, 'name', 'Ayşe');
      await keyboard(page, KEYS);
      await still(page);
      // What is typed stands on the page as large as the document says, under 14 px here.
      const wrong = (await broken(page)).filter((one) => one !== '"Ayşe" under 14 px');
      expect(wrong).toEqual([]);
      // What the page calls it, 128 pt to its left, is in sight beside it.
      const own = await field(page, 'name').boundingBox();
      if (!own) throw new Error('no field');
      expect(own.x - (128 / 240) * own.width).toBeGreaterThanOrEqual(0);
      expect(own.x + own.width).toBeLessThanOrEqual(width);
      const room = await input(page).evaluate((el) => el.closest('label')?.offsetWidth);
      expect(room).toBeGreaterThanOrEqual(180);
      await done(page);
      await keyboard(page, 0);
      await settled(page);
      await still(page);
      await field(page, 'city').tap();
      await still(page);
      expect(await broken(page)).toEqual([]);
    });
  });
}
