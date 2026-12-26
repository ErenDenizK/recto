/**
 * The text view on the phone (PRD-48, DSN-180), against the built app, with a finger: in from the
 * page number at the page that was read, out by its control, Back and Escape at the same page; the
 * number and the ruler go with the text; what works on the pages leaves it; a picture shows its
 * page; nothing is stored. No test waits on pixels, only on words and places.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  broken,
  button,
  form,
  keyboard,
  noPicker,
  ON_PHONE,
  onPage,
  openFixture,
  reader,
  still,
} from './pocket-kit';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

/** The bar's way back to the pages; a picture's own name ends in the same words. */
const shows = (page: Page) => page.getByRole('button', { name: 'Show the page', exact: true });
const text = (page: Page) => page.locator('[data-text-view][data-ready]');

async function open(page: Page, name = 'demo/demo-report-v1.pdf'): Promise<void> {
  await page.goto('./');
  await openFixture(page, name);
  await form(page, 'reading').waitFor();
  await still(page);
}

/** Turns to page `number` with the ruler, and leaves the ruler open. */
async function turnTo(page: Page, number: number): Promise<void> {
  await button(page, /^Page \d+ of \d+, go to a page$/).tap();
  const ruler = form(page, 'ruler').getByRole('slider');
  await ruler.focus();
  await page.keyboard.press('Home');
  for (let i = 1; i < number; i++) await page.keyboard.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(number));
  await onPage(page, number - 1);
}

async function openText(page: Page, number: number): Promise<void> {
  await turnTo(page, number);
  await button(page, 'Text view').tap();
  await expect(text(page)).toBeVisible();
  await form(page, 'reading').waitFor();
}

/** The pages are what is read again. */
async function onPages(page: Page, index: number): Promise<void> {
  await expect(page.locator('[data-text-view]')).toHaveCount(0);
  await expect(reader(page)).toBeVisible();
  await onPage(page, index);
}

/** How far the top of page `index` stands from the top of the text view, px. */
const topOf = (page: Page, index: number) =>
  page
    .locator(`[data-text-page="${index}"]`)
    .evaluate((el) =>
      Math.round(
        el.getBoundingClientRect().top -
          (el.closest('[data-text-view]')?.getBoundingClientRect().top ?? 0),
      ),
    );

test('in at the page that was read, one column at every width, and nothing is stored', async ({
  page,
}) => {
  await open(page);
  const stored = () => page.evaluate(() => Object.keys(localStorage).sort());
  await turnTo(page, 3);
  expect(await broken(page)).toEqual([]);
  // The reader's own place is written a moment after it settles; nothing else may come.
  await expect.poll(async () => (await stored()).length).toBeGreaterThan(0);
  const before = await stored();
  await button(page, 'Text view').tap();
  await expect(text(page)).toBeFocused();
  await form(page, 'reading').waitFor();
  await expect(text(page).getByRole('heading', { name: 'Chair’s foreword' })).toBeInViewport();
  expect(await topOf(page, 2)).toBe(14);
  await still(page);
  expect(await broken(page)).toEqual([]);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    const wide = () => text(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    await expect.poll(wide).toBe(0);
    await expect.poll(() => topOf(page, 2)).toBe(14);
  }
  expect(await stored()).toEqual(before);
});

test('the control, Back and Escape lead out to the same page', async ({ page }) => {
  await open(page);
  await openText(page, 3);
  await shows(page).tap();
  await onPages(page, 2);
  await expect(shows(page)).toHaveCount(0);

  await openText(page, 4);
  await page.goBack();
  await onPages(page, 3);
  await expect(form(page, 'reading')).toBeVisible();

  await openText(page, 6);
  await page.keyboard.press('Escape');
  await onPages(page, 5);
});

test('the number goes with the text, and the ruler goes to a page of it', async ({ page }) => {
  await open(page);
  await openText(page, 3);
  // Read on by hand until the next page has come.
  await page.mouse.move(200, 400);
  await expect(async () => {
    await page.mouse.wheel(0, 300);
    await expect(reader(page)).toHaveAttribute('data-current-page', '3', { timeout: 100 });
  }).toPass();
  await page.locator('[data-form="folded"]:not([inert]) button').tap();
  await turnTo(page, 6);
  await expect.poll(() => topOf(page, 5)).toBe(14);
  await expect(button(page, 'Text view')).toHaveAttribute('aria-pressed', 'true');
  await still(page);
  expect(await broken(page)).toEqual([]);
  // Pressed once more it is let go.
  await button(page, 'Text view').tap();
  await onPages(page, 5);
});

test('the line being read stands still while a page over it is set', async ({ page }) => {
  await open(page);
  await openText(page, 6);
  // How far page 4 moves in the frame in which page 3, over it, is set.
  const by = page.evaluate(
    () =>
      new Promise<number>((done, fail) => {
        const sheet = (n: number) =>
          document.querySelector<HTMLElement>(`[data-text-page="${n - 1}"]`);
        const over = sheet(3);
        const line = sheet(4);
        if (!over || !line || over.dataset.set !== undefined) {
          fail(new Error('page 3 is set already'));
          return;
        }
        let was = 0;
        const look = () => {
          was = line.getBoundingClientRect().top;
          frame = requestAnimationFrame(look);
        };
        let frame = requestAnimationFrame(look);
        const high = over.offsetHeight;
        new MutationObserver((_, observer) => {
          observer.disconnect();
          cancelAnimationFrame(frame);
          if (over.offsetHeight === high) fail(new Error('page 3 did not change its height'));
          else done(line.getBoundingClientRect().top - was);
        }).observe(over, { attributeFilter: ['data-set'] });
      }),
  );
  await page.mouse.move(200, 400);
  await expect(async () => {
    await page.mouse.wheel(0, -300);
    await expect(reader(page)).toHaveAttribute('data-current-page', '3', { timeout: 100 });
  }).toPass();
  expect(Math.abs(await by)).toBeLessThan(1);
});

test('find leaves the text and searches the pages', async ({ page }) => {
  await open(page);
  await openText(page, 3);
  await form(page, 'reading').getByRole('button', { name: 'Find' }).tap();
  await expect(page.locator('[data-find-field]')).toBeFocused();
  await onPages(page, 2);
  await keyboard(page, 300);
  await page.locator('[data-find-field]').fill('membership');
  await expect(page.locator('[data-find-count]')).toHaveText(/^\d+ \/ \d+$/);
});

test('a press on a picture shows its page', async ({ page }) => {
  await open(page);
  await openText(page, 4);
  await text(page).getByRole('button', { name: 'Picture on page 4, show the page' }).first().tap();
  await onPages(page, 3);
});

test('a scan is its picture and says once that it is one', async ({ page }) => {
  await open(page, 'scan-text.pdf');
  await button(page, /^Page 1 of \d+, go to a page$/).tap();
  await button(page, 'Text view').tap();
  await expect(text(page).getByRole('button', { name: /^Page 1 as it is/ })).toBeVisible();
  await expect(text(page).getByText('A scan, shown as it is.')).toHaveCount(1);
});
