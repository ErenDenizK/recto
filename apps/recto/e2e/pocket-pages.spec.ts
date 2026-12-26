/**
 * Arranging the pages on the phone (DSN-179): from the ruler into the grid and back to a page; a
 * page held and dragged, moved by a tap, chosen, turned, deleted and brought back; pages added
 * and handed over; Back closing the innermost; and a long document kept to a few dozen cells.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  broken,
  button,
  finger,
  FIXTURES,
  form,
  given,
  noPicker,
  ON_PHONE,
  onPage,
  openFixture,
  openSample,
  PHONE,
  putSheet,
  still,
} from './pocket-kit';
import { NATIVE_TOUCH } from './touch';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

const grid = (page: Page) => page.locator('[data-pocket-pages]:not([data-leaving])');
const cells = (page: Page) => grid(page).locator('[data-cell]');
const cell = (page: Page, number: number) => grid(page).locator(`[data-cell="${number - 1}"]`);
const inBar = (page: Page, name: string, of: string) =>
  form(page, of).getByRole('button', { name, exact: true });

/** The pages are in their places, and the bar in its shape. */
async function rest(page: Page): Promise<void> {
  await still(page);
  await page.waitForFunction(
    () =>
      document.querySelector('[data-flying], [data-pile], [data-leaving]') === null &&
      [...document.querySelectorAll('[data-pocket-pages]')].every(
        (el) => el.getAnimations({ subtree: true }).length === 0,
      ),
  );
}

async function openGrid(page: Page): Promise<void> {
  await button(page, /^Page \d+ of/).tap();
  await form(page, 'ruler').getByRole('button', { name: 'All pages', exact: true }).tap();
  await form(page, 'pages').waitFor();
  await rest(page);
}

/** The pages in their order, by id, of a document that is there in full. */
const order = (page: Page) =>
  cells(page).evaluateAll((all) =>
    all
      .map((el) => ({ at: Number(el.dataset.cell), id: el.dataset.pageId ?? '' }))
      .sort((a, b) => a.at - b.at)
      .map(({ id }) => id),
  );

async function middle(page: Page, number: number) {
  const box = await cell(page, number).locator('[data-sheet]').boundingBox();
  if (box === null) throw new Error(`no page ${number}`);
  return { ...box, x: box.x + box.width / 2, y: box.y + box.height / 2, right: box.x + box.width };
}

/** A finger comes down on a page and stays until the page is lifted. */
async function hold(page: Page, number: number) {
  const { touch } = await finger(page);
  const at = await middle(page, number);
  await touch('touchStart', [[at.x, at.y]]);
  await expect(cell(page, number)).toHaveAttribute('data-held', 'true');
  return { touch, at };
}
async function choose(page: Page, number: number): Promise<void> {
  const { touch } = await hold(page, number);
  await touch('touchEnd', []);
  await expect(cell(page, number)).toHaveAttribute('aria-selected', 'true');
}
const chosen = (page: Page) => grid(page).locator('[aria-selected="true"]');

test('from the ruler into the pages, and to one of them with a tap', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  await expect(cells(page)).toHaveCount(8);
  await expect(cell(page, 1)).toHaveAttribute('aria-current', 'page');
  await expect(cell(page, 1)).toBeInViewport();
  // One sheet all the way: the page itself is not seen before the paper lies on it.
  await page.evaluate(() => {
    const flight: number[] = [];
    Object.assign(window, { flight });
    const look = () => {
      const paper = document.querySelector('[data-flying]')?.getBoundingClientRect();
      const under = document.querySelector<HTMLElement>('[data-page-index="2"]');
      if (paper && under?.style.visibility === 'hidden') flight.push(paper.width);
      requestAnimationFrame(look);
    };
    look();
  });
  await cell(page, 3).tap();
  await expect(grid(page)).toHaveCount(0);
  await form(page, 'reading').waitFor();
  await onPage(page, 2);
  await rest(page);
  const flight = await page.evaluate(() => (window as unknown as { flight: number[] }).flight);
  expect(Math.max(...flight)).toBeGreaterThan(PHONE.width * 0.97);
  const read = await page.locator('[data-page-index="2"]').boundingBox();
  expect(read?.x).toBe(0);
  expect(read?.width).toBe(PHONE.width);
  await expect(page.locator('[data-page-index="2"]')).toBeVisible();
  // The grid comes with the page that is read now.
  await openGrid(page);
  await expect(cell(page, 3)).toHaveAttribute('aria-current', 'page');
  await inBar(page, 'Done', 'pages').tap();
  await form(page, 'reading').waitFor();
  await onPage(page, 2);
});

test('from a zoomed page it goes to another at full width; turned round it stays there', async ({
  page,
}) => {
  await openSample(page);
  const width = async (index: number) =>
    (await page.locator(`[data-page-index="${index}"]`).boundingBox())?.width ?? 0;
  await page.touchscreen.tap(60, 330);
  await page.touchscreen.tap(60, 330);
  await expect.poll(() => width(0)).toBeGreaterThan(PHONE.width * 1.1);
  await still(page);
  await openGrid(page);
  await cell(page, 7).tap();
  await form(page, 'reading').waitFor();
  await onPage(page, 6);
  await rest(page);
  expect(await width(6)).toBeCloseTo(PHONE.width, 0);

  await openGrid(page);
  await expect(cell(page, 7)).toBeInViewport();
  await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
  await rest(page);
  // Lying down there are more in a row, and what was in the middle still is.
  const [first, sixth] = [await middle(page, 1), await middle(page, 6)];
  expect(sixth.y).toBeCloseTo(first.y, 0);
  await expect(cell(page, 7)).toBeInViewport();
});

test('a page held is dragged to another place, in one step to undo', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  await expect(inBar(page, 'Undo', 'pages')).toBeDisabled();
  const before = await order(page);
  const { touch, at } = await hold(page, 1);
  const third = await middle(page, 3);
  const second = await middle(page, 2);
  const gap = (second.right + third.x - third.width / 2) / 2;
  await touch('touchMove', [[at.x + 20, at.y]]);
  await expect(page.locator('[data-pile]')).toBeVisible();
  await touch('touchMove', [[gap, at.y]]);
  await expect(page.locator('[data-gap]')).toHaveAttribute('data-gap', '2');
  await touch('touchEnd', []);
  await expect.poll(() => order(page)).toEqual([before[1], before[0], ...before.slice(2)]);
  await expect(grid(page).getByRole('status')).toHaveText('Moved to place 2');
  // A drop chooses nothing.
  await form(page, 'pages').waitFor();
  await rest(page);
  // Page 1 is still the one being read, wherever it stands.
  await expect(cell(page, 2)).toHaveAttribute('aria-current', 'page');
  await inBar(page, 'Undo', 'pages').tap();
  await expect.poll(() => order(page)).toEqual(before);
  await expect(inBar(page, 'Undo', 'pages')).toBeDisabled();
});

test('the gap stays in sight beside the page in the hand, which lands solid', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  const { touch, at } = await hold(page, 1);
  await touch('touchMove', [[at.x + 60, at.y]]);
  const pile = page.locator('[data-pile]');
  await expect
    .poll(async () => ((await pile.boundingBox())?.width ?? at.width) / at.width)
    .toBeLessThan(0.75);
  // It is small round the finger: that is still on it.
  const carried = await pile.boundingBox();
  if (carried === null) throw new Error('no page in the hand');
  expect(carried.x + carried.width / 2).toBeCloseTo(at.x + 60, -1);
  expect(carried.y + carried.height / 2).toBeCloseTo(at.y, -1);
  await page.evaluate(() => {
    const seen: number[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const sheet = document.querySelector('[data-landing] [data-sheet]');
      if (sheet) seen.push(Number(getComputedStyle(sheet).opacity));
      requestAnimationFrame(look);
    };
    look();
  });
  await touch('touchEnd', []);
  await rest(page);
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(Math.min(...seen)).toBe(1);
});

test('a second finger puts the page back', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  const before = await order(page);
  const { touch, at } = await hold(page, 1);
  await touch('touchMove', [[at.x + 160, at.y + 40]]);
  await expect(page.locator('[data-pile]')).toBeVisible();
  await touch('touchStart', [
    [at.x + 160, at.y + 40],
    [at.x + 200, at.y + 240],
  ]);
  await expect(page.locator('[data-pile]')).toHaveCount(0);
  await touch('touchEnd', []);
  await rest(page);
  expect(await order(page)).toEqual(before);
  await form(page, 'pages').waitFor();
});

test('chosen pages turn, are deleted and come back; the last page stays', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  const before = await order(page);
  await choose(page, 2);
  await cell(page, 4).tap();
  await expect(chosen(page)).toHaveCount(2);
  await expect(grid(page).getByRole('status')).toHaveText('2 selected');
  await rest(page);
  const upright = await middle(page, 2);
  await inBar(page, 'Rotate', 'pages-chosen').tap();
  await rest(page);
  const lying = await middle(page, 2);
  expect(upright.height).toBeGreaterThan(upright.width);
  expect(lying.width).toBeGreaterThan(lying.height);
  // They stay chosen.
  await expect(chosen(page)).toHaveCount(2);
  await inBar(page, 'Delete', 'pages-chosen').tap();
  await expect(form(page, 'offer')).toContainText('2 pages deleted');
  await expect.poll(() => order(page)).toEqual(before.filter((_, i) => i !== 1 && i !== 3));
  await form(page, 'offer').getByRole('button', { name: 'Undo' }).tap();
  await expect.poll(() => order(page)).toEqual(before);
  await form(page, 'pages').waitFor();

  await inBar(page, 'Choose', 'pages').tap();
  await expect(form(page, 'pages-none')).toContainText('Tap the pages you want.');
  for (let number = 1; number <= 8; number++) await cell(page, number).tap();
  await expect(chosen(page)).toHaveCount(8);
  await inBar(page, 'Delete', 'pages-chosen').tap();
  await expect(form(page, 'failed')).toContainText('A document keeps at least one page.');
  await button(page, 'OK').tap();
  await expect(chosen(page)).toHaveCount(8);
  expect(await order(page)).toEqual(before);
});

test('a blank page and a PDF come in at the end, chosen, and go where one taps', async ({
  page,
}) => {
  await openSample(page);
  await openGrid(page);
  const before = await order(page);
  await inBar(page, 'Insert pages', 'pages').tap();
  await inBar(page, 'Blank page', 'pages-add').tap();
  await form(page, 'pages-chosen').waitFor();
  await expect(cell(page, 9)).toHaveAttribute('aria-selected', 'true');
  await expect(cell(page, 9)).toBeInViewport();
  await rest(page);

  // Moved with a tap: the place stands under the finger before it lifts.
  const [blank] = (await order(page)).slice(8);
  await inBar(page, 'Move', 'pages-chosen').tap();
  await expect(form(page, 'pages-move')).toContainText('Tap the new place.');
  await rest(page);
  await expect(cell(page, 8)).toHaveAttribute('aria-label', 'Before page 8');
  const { touch } = await finger(page);
  const eighth = await middle(page, 8);
  const left = eighth.x - eighth.width / 2;
  await touch('touchStart', [[left + 4, eighth.y]]);
  await expect(page.locator('[data-gap]')).toHaveAttribute('data-gap', '7');
  await touch('touchEnd', []);
  await expect.poll(() => order(page)).toEqual([...before.slice(0, 7), blank, before[7]]);
  await form(page, 'pages-chosen').waitFor();
  await expect(cell(page, 8)).toHaveAttribute('aria-selected', 'true');

  await page.goBack();
  await inBar(page, 'Insert pages', 'pages').tap();
  const chooser = page.waitForEvent('filechooser');
  await inBar(page, 'Pages from a PDF', 'pages-add').tap();
  await (await chooser).setFiles(`${FIXTURES}simple-text.pdf`);
  await form(page, 'pages-chosen').waitFor({ timeout: 30_000 });
  await expect(cells(page)).toHaveCount(12);
  await expect(chosen(page)).toHaveCount(3);
  await expect(cell(page, 10)).toBeInViewport();

  await page.goBack();
  await inBar(page, 'Insert pages', 'pages').tap();
  const broke = page.waitForEvent('filechooser');
  await inBar(page, 'Pages from a PDF', 'pages-add').tap();
  await (await broke).setFiles({
    name: 'letter.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\nnothing'),
  });
  await expect(form(page, 'failed')).toContainText('letter.pdf could not be inserted.');
  await button(page, 'OK').tap();
  await expect(cells(page)).toHaveCount(12);
});

test('two pages go to the share sheet as a file of two', async ({ page }) => {
  await putSheet(page);
  await openSample(page);
  await openGrid(page);
  await choose(page, 2);
  await cell(page, 5).tap();
  await inBar(page, 'Share these pages', 'pages-chosen').tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  const [sent] = await given(page);
  // The document is as it was, and what was chosen still is.
  await expect(chosen(page)).toHaveCount(2);
  await expect(cells(page)).toHaveCount(8);
  await page.goBack();
  await page.goBack();
  await form(page, 'reading').waitFor();
  await rest(page);
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles({
    name: 'sent.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(sent?.bytes ?? '', 'base64'),
  });
  await expect(button(page, /^Page 1 of 2/)).toBeVisible();
});

test('Back closes what is open, then the pages, then the document', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  await choose(page, 1);
  await inBar(page, 'Move', 'pages-chosen').tap();
  await form(page, 'pages-move').waitFor();
  await page.goBack();
  await form(page, 'pages-chosen').waitFor();
  await page.goBack();
  await form(page, 'pages').waitFor();
  await inBar(page, 'Insert pages', 'pages').tap();
  await form(page, 'pages-add').waitFor();
  await page.goBack();
  await form(page, 'pages').waitFor();
  await page.goBack();
  await form(page, 'reading').waitFor();
  await expect(grid(page)).toHaveCount(0);
  await rest(page);
  await page.goBack();
  await form(page, 'home').waitFor();
});

test('the page that was read is gone: the one in its place is read', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  const before = await order(page);
  await choose(page, 1);
  await inBar(page, 'Delete', 'pages-chosen').tap();
  await expect(cells(page)).toHaveCount(7);
  await expect(cell(page, 1)).toHaveAttribute('data-page-id', before[1] ?? '');
  await expect(cell(page, 1)).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await form(page, 'reading').waitFor();
  await onPage(page, 0);
  await expect(button(page, /^Page 1 of 7/)).toBeVisible();
});

test('the keys go through the pages, choose, move and delete', async ({ page }) => {
  await openSample(page);
  await openGrid(page);
  const before = await order(page);
  await cell(page, 1).focus();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 2)).toBeFocused();
  await page.keyboard.press('Alt+ArrowRight');
  await expect
    .poll(() => order(page))
    .toEqual([before[0], before[2], before[1], ...before.slice(3)]);
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(chosen(page)).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(cells(page)).toHaveCount(7);
  // Taken back by the keys, the focus is in the pages again.
  await form(page, 'offer').getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.press('Enter');
  await expect(cells(page)).toHaveCount(8);
  await expect(grid(page).locator('[data-cell]:focus')).toHaveCount(1);
  // Choosing with none chosen, the one in focus goes, and that can be taken back too.
  await inBar(page, 'Choose', 'pages').tap();
  await form(page, 'pages-none').waitFor();
  await cell(page, 3).focus();
  await page.keyboard.press('Delete');
  await expect(cells(page)).toHaveCount(7);
  await expect(form(page, 'offer')).toContainText('1 page deleted');
  await page.keyboard.press('Home');
  await expect(cell(page, 1)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, 4)).toBeFocused();
  await page.keyboard.press('Enter');
  await form(page, 'reading').waitFor();
  await onPage(page, 3);
});

test('a long document is a few dozen cells, and a swipe scrolls it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', NATIVE_TOUCH);
  await page.goto('./');
  await openFixture(page, 'many-pages.pdf');
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await openGrid(page);
  const { touch } = await finger(page);
  await touch('touchStart', [[200, 640]]);
  for (let y = 620; y >= 200; y -= 20) await touch('touchMove', [[200, y]]);
  await touch('touchEnd', []);
  await expect(cell(page, 1)).not.toBeInViewport();
  await form(page, 'pages').waitFor();
  const scroller = grid(page).getByRole('group');
  for (const share of [0.3, 0.6, 1]) {
    await scroller.evaluate((el, share) => {
      el.scrollTop = share * (el.scrollHeight - el.clientHeight);
    }, share);
    await expect
      .poll(() =>
        cells(page).evaluateAll((all) =>
          all.some((el) => {
            const { top, bottom } = el.getBoundingClientRect();
            return top > 0 && bottom < window.innerHeight;
          }),
        ),
      )
      .toBe(true);
    expect(await cells(page).count()).toBeLessThan(60);
  }
});

test('a page dropped beside the bar comes clear of it, number and all', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'many-pages.pdf');
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await openGrid(page);
  const top = async () => (await page.locator('[data-pocket-bar]').boundingBox())?.y ?? 0;
  // A row half under the bar, and the finger over the end where the grid would scroll.
  const y = (await top()) - 56;
  const scroller = grid(page).getByRole('group');
  await scroller.evaluate((el, y) => {
    const box = el.querySelector('[data-cell="12"]')?.getBoundingClientRect();
    if (box) el.scrollTop += box.top - y + 12;
  }, y);
  await rest(page);
  const from = await cells(page).evaluateAll(
    (all) =>
      Number(all.find((el) => el.getBoundingClientRect().top > 60)?.getAttribute('data-cell')) + 1,
  );
  const id = (await cell(page, from).getAttribute('data-page-id')) ?? '';
  const { touch, at } = await hold(page, from);
  await touch('touchMove', [[at.x + 20, at.y + 20]]);
  await expect(page.locator('[data-pile]')).toBeVisible();
  await touch('touchMove', [[PHONE.width - 4, y]]);
  await expect(page.locator('[data-gap]')).toHaveAttribute('data-gap', '15');
  await touch('touchEnd', []);
  await expect(grid(page).getByRole('status')).toHaveText('Moved to place 15');
  const moved = grid(page).locator(`[data-page-id="${id}"]`);
  await expect(moved).toHaveAttribute('data-cell', '14');
  await expect
    .poll(async () => {
      const box = await moved.boundingBox();
      return box === null ? 0 : (await top()) - (box.y + box.height);
    })
    .toBeGreaterThan(0);
});

test('Undo comes in as pale as it stays while there is nothing to undo', async ({ page }) => {
  await openSample(page);
  await button(page, /^Page \d+ of/).tap();
  await form(page, 'ruler').waitFor();
  await still(page);
  await page.evaluate(() => {
    const seen: number[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const undo = document.querySelector('[data-form="pages"]:not([inert]) button:disabled');
      if (undo) seen.push(Number(getComputedStyle(undo).opacity));
      requestAnimationFrame(look);
    };
    look();
  });
  await form(page, 'ruler').getByRole('button', { name: 'All pages', exact: true }).tap();
  await form(page, 'pages').waitFor();
  await rest(page);
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen);
  expect(seen.length).toBeGreaterThan(0);
  expect(Math.max(...seen)).toBeLessThan(0.45);
});

for (const { width, height, colorScheme, locale } of [
  { width: 360, height: 740, colorScheme: 'light', locale: 'tr-TR' },
  { width: 402, height: 874, colorScheme: 'dark', locale: 'en-US' },
  { width: 360, height: 640, colorScheme: 'dark', locale: 'tr-TR' },
] as const) {
  test.describe(`${width} × ${height}, ${colorScheme}, ${locale}`, () => {
    test.use({ viewport: { width, height }, colorScheme, locale });
    test('every form keeps the rules', async ({ page }) => {
      const holds = async (name: string) => {
        await form(page, name).waitFor();
        await rest(page);
        expect(await broken(page), name).toEqual([]);
      };
      const nth = (name: string, n: number) => form(page, name).locator('button').nth(n);
      await openSample(page);
      await nth('reading', 2).tap();
      await holds('ruler');
      await nth('ruler', 3).tap();
      await holds('pages');
      await nth('pages', 2).tap();
      await holds('pages-add');
      await page.keyboard.press('Escape');
      await holds('pages');
      await nth('pages', 1).tap();
      await holds('pages-none');
      await cell(page, 1).tap();
      await cell(page, 2).tap();
      await holds('pages-chosen');
      await nth('pages-chosen', 1).tap();
      await holds('pages-move');
      await page.keyboard.press('Escape');
      await holds('pages-chosen');
      await nth('pages-chosen', 3).tap();
      await holds('offer');
    });
  });
}
