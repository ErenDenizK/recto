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

test('words under a page not set yet stand still when the hand stops on them', async ({ page }) => {
  await open(page);
  await openText(page, 6);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, -60);
  // Up without a rest until the end of an unread page is in view over the page being read.
  const by = await text(page).evaluate(
    (view) =>
      new Promise<number>((done, fail) => {
        const sheets = [...view.querySelectorAll<HTMLElement>('[data-text-page]')];
        const topOf = (el: HTMLElement) => el.getBoundingClientRect().top;
        const up = () => {
          const at = sheets.findLastIndex((el) => topOf(el) <= 14);
          const over = sheets[at];
          const below = sheets[at + 1];
          const isUnread = over !== undefined && over.dataset.set === undefined;
          if (isUnread && below && topOf(below) > 120 && topOf(below) < 500) {
            const words = below.querySelector('h2');
            if (!words) {
              fail(new Error('nothing to read'));
              return;
            }
            const was = words.getBoundingClientRect().top;
            new MutationObserver((_, observer) => {
              observer.disconnect();
              done(Math.abs(words.getBoundingClientRect().top - was));
            }).observe(over, { attributeFilter: ['data-set'] });
          } else if (view.scrollTop === 0) fail(new Error('every page was set'));
          else {
            view.scrollTop -= 60;
            requestAnimationFrame(up);
          }
        };
        requestAnimationFrame(up);
      }),
  );
  expect(by).toBeLessThan(1);
});

test('every page in view is set, however short the pages are', async ({ page }) => {
  await open(page, 'page-labels.pdf');
  await button(page, /^Page 1 of 8, go to a page$/).tap();
  await button(page, 'Text view').tap();
  // Eight pages of one line: the text is no longer than the screen, nothing can be scrolled.
  await expect(text(page).locator('[data-text-page][data-set]')).toHaveCount(8);
  await expect(text(page).getByText('PHYSICAL PAGE 8 LABEL A-2')).toBeInViewport();
});

/** Holds back the text view's code until it is let go. */
async function heldBack(page: Page): Promise<() => void> {
  const held: (() => void)[] = [];
  let holding = true;
  await page.route('**/assets/article-*.js', (route) => {
    if (holding) held.push(() => void route.continue());
    else void route.continue();
  });
  return () => {
    holding = false;
    for (const go of held.splice(0)) go();
  };
}

test('the pages can be read on while the text is on its way: it comes where they are', async ({
  page,
}) => {
  const letGo = await heldBack(page);
  await open(page);
  await turnTo(page, 3);
  await button(page, 'Text view').tap();
  await page.mouse.move(200, 400);
  await expect(async () => {
    await page.mouse.wheel(0, 300);
    await expect(reader(page)).toHaveAttribute('data-current-page', '5', { timeout: 100 });
  }).toPass();
  await still(page);
  letGo();
  await expect(text(page)).toBeVisible();
  // The line at the top may still be the end of the page before the one that fills the screen.
  await expect(reader(page)).toHaveAttribute('data-current-page', /^[45]$/);
  await expect(text(page).getByRole('heading', { name: 'Chair’s foreword' })).not.toBeInViewport();
});

test('Done in the ruler takes back a text that is on its way', async ({ page }) => {
  const letGo = await heldBack(page);
  await open(page);
  await turnTo(page, 3);
  // Both in one task, as the bar shows its sign soon after the first.
  await form(page, 'ruler').evaluate((ruler) => {
    const press = (name: string) =>
      [...ruler.querySelectorAll('button')]
        .find((el) => [el.textContent, el.ariaLabel].includes(name))
        ?.click();
    press('Text view');
    requestAnimationFrame(() => press('Done'));
  });
  await expect(form(page, 'ruler')).toHaveCount(0);
  const came = page.waitForResponse('**/assets/article-*.js');
  letGo();
  await (await came).finished();
  await still(page);
  await onPages(page, 2);
  await expect(form(page, 'reading')).toBeVisible();
});

test('leaving turns no page: the number stays until the pages are moved', async ({ page }) => {
  await open(page);
  await openText(page, 4);
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, 10);
  // The end of page 4 at the top, page 5 over most of the screen.
  await text(page).evaluate((view) => {
    const next = view.querySelector('[data-text-page="4"]')?.getBoundingClientRect().top ?? 0;
    view.scrollTop += next - 0.33 * view.clientHeight;
  });
  await still(page);
  await onPage(page, 3);
  // Read on, the bar may have folded to its number.
  const folded = page.getByRole('button', { name: 'Page 4 of 10, show the controls' });
  if ((await folded.count()) > 0) await folded.tap();
  await shows(page).tap();
  await onPages(page, 3);
  await page.mouse.wheel(0, 40);
  await onPage(page, 4);
});

test('a table wider than the column runs off the edge of the screen, and slides', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page);
  await openText(page, 7);
  const table = text(page).getByRole('button', { name: 'Table on page 7, show the page' });
  const at = () =>
    table.evaluate((el) => {
      const frame = el.parentElement ?? el;
      const { left, right } = frame.getBoundingClientRect();
      return { left, right, start: el.getBoundingClientRect().left };
    });
  expect(await at()).toEqual({ left: 0, right: 360, start: 22 });
  await table.evaluate((el) => (el.parentElement ?? el).scrollBy({ left: 9999 }));
  // At its end it stands where the column ends.
  expect(await table.evaluate((el) => Math.round(el.getBoundingClientRect().right))).toBe(338);
});

test('a picture far from the view gives its memory back', async ({ page }) => {
  await open(page);
  await openText(page, 4);
  const canvas = await text(page).locator('[data-text-page="3"] canvas').first().elementHandle();
  await turnTo(page, 10);
  await expect.poll(() => canvas?.evaluate((el) => (el as HTMLCanvasElement).width)).toBe(0);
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

test('the words of a scan are read off it where it is read, and undo takes them back', async ({
  page,
}) => {
  test.slow();
  await open(page, 'scan-text.pdf');
  await button(page, /^Page 1 of \d+, go to a page$/).tap();
  await button(page, 'Text view').tap();
  await button(page, 'Recognize text').tap();
  await expect(text(page).getByText(/^Read off the picture above/)).toHaveCount(1, {
    timeout: 60_000,
  });
  await expect(text(page).locator('[data-text-page="0"] p[data-piece]').first()).toBeVisible();
  await button(page, 'Undo').tap();
  await expect(text(page).getByText('A scan, shown as it is.')).toHaveCount(1);
  await expect(button(page, 'Recognize text')).toBeVisible();
});
