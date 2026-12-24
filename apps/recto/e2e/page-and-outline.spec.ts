/**
 * Going to a page by its number in the page pill, and the document's outline as a list to jump
 * from (DSN-163), against the built app: by the mouse and by the keyboard alone, what a wrong
 * number does, and that a document without an outline has no control for one.
 */
import { expect, type Page, test } from '@playwright/test';

import { rawPdf } from './raw-pdf';

test.use({ locale: 'en-US', viewport: { width: 1440, height: 900 } });

const PAGES = 40;

/**
 * Forty pages; with `outline`, a part over two chapters (the second on page 30, half way down), or
 * a flat list of the titles given.
 */
function document(outline: boolean | readonly string[]): Buffer {
  const kids = Array.from({ length: PAGES }, (_, i) => 10 + i);
  const goes = (page: number, y: number) => `/Dest [${kids[page - 1]} 0 R /XYZ 0 ${y} null]`;
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${outline ? '/Outlines 3 0 R ' : ''}>>`,
    `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${PAGES} >>`,
    '<< /Type /Outlines /First 4 0 R /Last 5 0 R /Count 2 >>',
    `<< /Title (Preface) /Parent 3 0 R /Next 5 0 R ${goes(1, 700)} >>`,
    '<< /Title (Part one) /Parent 3 0 R /Prev 4 0 R /First 6 0 R /Last 7 0 R /Count 2 >>',
    `<< /Title (Beginnings) /Parent 5 0 R /Next 7 0 R ${goes(12, 700)} >>`,
    `<< /Title (Middles) /Parent 5 0 R /Prev 6 0 R ${goes(30, 300)} >>`,
    '<< >>',
    '<< >>',
    ...kids.map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>'),
  ];
  if (typeof outline === 'object') {
    const first = objects.length + 1;
    const last = first + outline.length - 1;
    objects[2] = `<< /Type /Outlines /First ${first} 0 R /Last ${last} 0 R /Count ${outline.length} >>`;
    outline.forEach((title, i) =>
      objects.push(
        `<< /Title (${title}) /Parent 3 0 R ${i > 0 ? `/Prev ${first + i - 1} 0 R ` : ''}` +
          `${first + i < last ? `/Next ${first + i + 1} 0 R ` : ''}${goes(i + 1, 700)} >>`,
      ),
    );
  }
  return rawPdf(objects);
}

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const readout = (page: Page) => page.locator('[data-piece="pill"] [data-cap]').first();
const pageButton = (page: Page) => page.getByRole('button', { name: /go to a page$/ });
const field = (page: Page) => page.getByRole('textbox', { name: 'Go to a page' });
const toggle = (page: Page) => page.getByRole('button', { name: 'Contents' });
const tree = (page: Page) => page.getByRole('tree', { name: 'Contents' });
const heading = (page: Page, name: string) => tree(page).getByRole('treeitem', { name });

async function open(page: Page, outline: Parameters<typeof document>[0] = true): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((pdf) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([pdf], 'long.pdf', { type: 'application/pdf' }));
    window.document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, document(outline).toString('latin1'));
  await expect(readout(page)).toHaveText(`1 / ${PAGES}`);
}

test('a number typed over the page goes there, and Escape leaves it', async ({ page }) => {
  await open(page);
  const { x, width } = (await readout(page).boundingBox())!;
  await pageButton(page).click();
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('1');
  // The number is chosen: what is typed takes its place, and letters are not taken.
  await page.keyboard.type('1x2');
  await expect(field(page)).toHaveValue('12');
  // Once the pill no longer swells from the press.
  await expect.poll(() => readout(page).boundingBox()).toMatchObject({ x, width });
  await page.keyboard.press('Enter');
  await expect(readout(page)).toHaveText(`12 / ${PAGES}`);
  await expect(pageButton(page)).toBeFocused();
  await expect(pageButton(page)).toHaveAccessibleName(`Page 12 of ${PAGES}, go to a page`);

  // The keyboard alone.
  await page.keyboard.press('Enter');
  await page.keyboard.type('30');
  await page.keyboard.press('Escape');
  await expect(readout(page)).toHaveText(`12 / ${PAGES}`);
  await expect(pageButton(page)).toBeFocused();

  // Past the last page is the last; no number is no page.
  await page.keyboard.press('Enter');
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await expect(readout(page)).toHaveText(`${PAGES} / ${PAGES}`);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  await expect(readout(page)).toHaveText(`${PAGES} / ${PAGES}`);

  // Left for something else, it is a readout again.
  await pageButton(page).click();
  await viewport(page).click({ position: { x: 20, y: 300 } });
  await expect(field(page)).toHaveCount(0);
  await expect(readout(page)).toHaveText(`${PAGES} / ${PAGES}`);
});

test('the outline opens from the page pill and jumps to a heading', async ({ page }) => {
  await open(page);
  await toggle(page).click();
  await expect(tree(page).getByRole('treeitem')).toHaveText([
    'Preface1',
    'Part one',
    'Beginnings12',
    'Middles30',
  ]);
  await expect(heading(page, 'Preface')).toHaveAttribute('aria-current', 'location');
  await expect(heading(page, 'Middles')).toHaveAttribute('aria-level', '2');
  await expect(heading(page, 'Part one')).toHaveAttribute('aria-disabled', 'true');

  await heading(page, 'Middles').click();
  await expect(tree(page)).toHaveCount(0);
  await expect(readout(page)).toHaveText(`30 / ${PAGES}`);
  // Its point is at the top of the view, not its page.
  await expect
    .poll(async () => {
      const sheet = await page.locator('[data-page-index="29"]').boundingBox();
      return sheet ? Math.round(((sheet.y + (492 / 792) * sheet.height) / 900) * 10) : undefined;
    })
    .toBe(1);
});

test('the outline by the keyboard alone', async ({ page }) => {
  await open(page);
  await toggle(page).focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Preface')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(heading(page, 'Beginnings')).toBeFocused();
  await page.keyboard.press('End');
  await expect(heading(page, 'Middles')).toBeFocused();
  await page.keyboard.press('b');
  await expect(heading(page, 'Beginnings')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(readout(page)).toHaveText(`12 / ${PAGES}`);
  await expect(toggle(page)).toBeFocused();

  // Opened again it stands on the section in view; Escape closes it and nothing moves.
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Beginnings')).toBeFocused();
  await expect(heading(page, 'Beginnings')).toHaveAttribute('aria-current', 'location');
  await page.keyboard.press('Escape');
  await expect(tree(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
  await expect(readout(page)).toHaveText(`12 / ${PAGES}`);
});

test('a document without an outline has no control for one', async ({ page }) => {
  await open(page, false);
  await expect(pageButton(page)).toBeVisible();
  await expect(toggle(page)).toHaveCount(0);
});

test('a long outline fades where it has more, and a long heading takes a second line', async ({
  page,
  hasTouch,
}) => {
  // Not all of its rows fit. Lower than 600, a window with touch would be a phone's (DSN-141).
  await page.setViewportSize({ width: 1180, height: hasTouch ? 620 : 320 });
  const long = 'What is told of the harbour before the first boats came down the river to it';
  await open(page, [long, ...Array.from({ length: 24 }, (_, i) => `Chapter ${i + 2}`)]);
  await toggle(page).click();
  const list = tree(page);
  /** How long the fades are, at the top and at the bottom. */
  const fades = () =>
    list.evaluate((el) =>
      ['--above', '--below'].map((name) => parseFloat(getComputedStyle(el).getPropertyValue(name))),
    );
  await expect.poll(fades).toEqual([0, 48]);

  // As laid out: the body still swells as it opens.
  const tall = (name: string) =>
    heading(page, name).evaluate((el) => (el as HTMLElement).offsetHeight);
  expect((await tall(long)) - (await tall('Chapter 9'))).toBe(20);
  expect(
    await heading(page, long)
      .locator('span')
      .first()
      .evaluate((el) => el.scrollHeight - el.clientHeight),
  ).toBe(0);
  // Eight from the bar at the top, as pieces are from each other; in a window no lower than a
  // tablet's it stops before that, at six tenths of the height.
  await expect
    .poll(async () => {
      const body = (await page.locator('[data-piece="outline"]').boundingBox())!;
      const mode = (await page.locator('[data-piece="mode"]').boundingBox())!;
      return Math.round(hasTouch ? body.height : body.y - mode.y - mode.height);
    })
    .toBe(hasTouch ? 372 : 8);

  await page.keyboard.press('End');
  await expect(heading(page, 'Chapter 25')).toBeFocused();
  await expect.poll(fades).toEqual([48, 0]);
});
