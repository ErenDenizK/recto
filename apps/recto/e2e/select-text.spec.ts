/**
 * Selecting and copying a document's text while reading (DSN-162), against the built app: by a
 * drag, two and three presses, Shift and Mod+A, over lines, columns, pages and a turned page, and
 * what of it a page scrolled away, a zoom and the other modes keep.
 *
 * The document is written here in Courier at 10 pt, so every letter is 6 pt wide and a test can
 * press on the one it means. What is copied is read from the copy event itself: a browser's
 * clipboard is not every browser's to read.
 */
import { expect, type Page, test } from '@playwright/test';

import { button, form, noPicker, PHONE, still } from './pocket-kit';
import { rawPdf } from './raw-pdf';

test.use({ locale: 'en-US', viewport: { width: 1440, height: 900 } });

test.beforeEach(({ page }) =>
  // On the window: after the app's own, on the document.
  page.addInitScript(() => {
    window.addEventListener('copy', (event) => {
      Object.assign(window, { copied: event.clipboardData?.getData('text/plain') });
    });
  }),
);

const PAGES = 8;
type Line = readonly [x: number, y: number, text: string];

/** Two columns, a word broken at a line's end, a row in two pieces, Turkish letters. */
const FIRST: readonly Line[] = [
  [72, 700, 'It is hard to com-'],
  [72, 688, 'pile what is left,'],
  [72, 676, 'then it ends.'],
  [320, 700, 'The right column'],
  [320, 688, 'reads on its own.'],
  [72, 600, 'Rent'],
  [320, 600, '320 a month'],
  // \001 to \004 are g breve, dotless i, s cedilla and dotted capital I (`font`).
  [72, 560, 'ya\\001mur \\002\\003\\002k \\004zmir'],
  [72, 500, 'To the last page'],
];
/** The lines the engine reads on it: a row's pieces are one. */
const READ = FIRST.length - 1;
const TURNED: readonly Line[] = [[72, 700, 'turned a quarter']];

function document(): Buffer {
  const text = (lines: readonly Line[]) =>
    `BT /F1 10 Tf ${lines.map(([x, y, s]) => `1 0 0 1 ${x} ${y} Tm (${s}) Tj`).join(' ')} ET`;
  const kids = Array.from({ length: PAGES }, (_, i) => 5 + i * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${PAGES} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding << /Type /Encoding ' +
      '/Differences [1 /gbreve /dotlessi /scedilla /Idotaccent] >> >>',
    `<< /Type /Annot /Subtype /Link /Rect [70 496 172 512] /Border [0 0 0] /Dest [${kids.at(-1)} 0 R /Fit] >>`,
  ];
  kids.forEach((id, i) => {
    const lines =
      i === 0 ? FIRST : i === 1 ? TURNED : [[72, 700, `Page ${i + 1} says so`] as const];
    const body = text(lines);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${id + 1} 0 R ` +
        `/Resources << /Font << /F1 3 0 R >> >> ${i === 0 ? '/Annots [4 0 R] ' : ''}` +
        `${i === 1 ? '/Rotate 90 ' : ''}>>`,
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    );
  });
  return rawPdf(objects);
}

/** A page with a line on a layer that is off. */
function layered(): Buffer {
  const body =
    'BT /F1 10 Tf 1 0 0 1 72 700 Tm (In plain sight) Tj ET ' +
    '/OC /P0 BDC BT /F1 10 Tf 1 0 0 1 72 680 Tm (internal price 480) Tj ET EMC';
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [6 0 R] /D << /OFF [6 0 R] >> >> >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R >> /Properties << /P0 6 0 R >> >> >>',
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    '<< /Type /OCG /Name (Prices) >>',
  ]);
}

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const sheet = (page: Page, index: number) => page.locator(`[data-page-index="${index}"]`);
const lines = (page: Page, index: number) => sheet(page, index).locator('[data-line]');

async function open(page: Page, pdf = document(), count = READ): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((pdf) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([pdf], 'text.pdf', { type: 'application/pdf' }));
    window.document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, pdf.toString('latin1'));
  await expect(lines(page, 0)).toHaveCount(count);
}

/** Presses Mod+C, and the text the app gave the clipboard. */
async function copy(page: Page): Promise<string> {
  await page.evaluate(() => Object.assign(window, { copied: undefined }));
  await page.keyboard.press('ControlOrMeta+c');
  return page.evaluate(() => (window as unknown as { copied?: string }).copied ?? '');
}

/** Where letter `n` of a line that begins at `x`, `y` is in the window: just after its left edge. */
async function letter(
  page: Page,
  index: number,
  [x, y]: readonly [number, number, ...unknown[]],
  n: number,
) {
  const box = await sheet(page, index).boundingBox();
  if (!box) throw new Error(`page ${index} is not there`);
  const turned = index === 1;
  const scale = box.width / (turned ? 792 : 612);
  const at = { x: x + n * 6 + 1, y: y + 3 };
  return turned
    ? { x: box.x + at.y * scale, y: box.y + at.x * scale }
    : { x: box.x + at.x * scale, y: box.y + (792 - at.y) * scale };
}
interface At {
  x: number;
  y: number;
}
async function drag(page: Page, from: At, to: At): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}
const line = (n: number): Line => FIRST[n] ?? [0, 0, ''];

test('a drag copies whole words over lines, and stays in its column', async ({ page }) => {
  await open(page);
  await drag(page, await letter(page, 0, line(0), 6), await letter(page, 0, line(2), 7));
  expect(await copy(page)).toBe('hard to compile what is left,\nthen it');
  // Past the end of a short line, in the room between the columns.
  await drag(page, await letter(page, 0, line(0), 0), await letter(page, 0, line(2), 25));
  expect(await copy(page)).toBe('It is hard to compile what is left,\nthen it ends.');
  await drag(page, await letter(page, 0, line(3), 4), await letter(page, 0, line(4), 40));
  expect(await copy(page)).toBe('right column\nreads on its own.');
  // Upwards is the same text.
  await drag(page, await letter(page, 0, line(2), 4), await letter(page, 0, line(1), 5));
  expect(await copy(page)).toBe('what is left,\nthen');
});

test('two presses take a word, three the line, and Shift goes on', async ({ page }) => {
  await open(page);
  const broken = await letter(page, 0, line(1), 1);
  await page.mouse.dblclick(broken.x, broken.y);
  expect(await copy(page)).toBe('compile');
  const turkish = await letter(page, 0, line(7), 2);
  await page.mouse.dblclick(turkish.x, turkish.y);
  expect(await copy(page)).toBe('yağmur');
  await page.mouse.click(turkish.x, turkish.y, { clickCount: 3 });
  expect(await copy(page)).toBe('yağmur ışık İzmir');
  // The whole printed row, in the order it is read.
  const rent = await letter(page, 0, line(5), 1);
  await page.mouse.click(rent.x, rent.y, { clickCount: 3 });
  expect(await copy(page)).toBe('Rent 320 a month');
  // One press lets go, and is where Shift goes on from.
  const start = await letter(page, 0, line(0), 0);
  await page.mouse.click(start.x, start.y);
  expect(await copy(page)).toBe('');
  const end = await letter(page, 0, line(0), 5);
  await page.keyboard.down('Shift');
  await page.mouse.click(end.x, end.y);
  await page.keyboard.up('Shift');
  expect(await copy(page)).toBe('It is');
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(() => copy(page)).toBe('It is ');
});

test('a selection goes on over pages and a turned one, and stays as they scroll away', async ({
  page,
}) => {
  await open(page);
  const start = await letter(page, 0, line(8), 7);
  await page.mouse.click(start.x, start.y - 30);
  const from = await letter(page, 0, line(7), 7);
  await page.mouse.click(from.x, from.y);
  await viewport(page).evaluate((el) => (el.scrollTop += 900));
  await expect(lines(page, 1)).toHaveCount(1);
  await page.keyboard.down('Shift');
  const to = await letter(page, 1, [72, 700], 6);
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up('Shift');
  const text = 'ışık İzmir\nTo the last page\nturned';
  expect(await copy(page)).toBe(text);
  // Zoomed, the same words, and the layer still lies on them.
  await page.keyboard.press('ControlOrMeta+=');
  expect(await copy(page)).toBe(text);
  await expect
    .poll(async () => {
      const word = await lines(page, 1).boundingBox();
      const at = await letter(page, 1, [72, 700], 0);
      return word ? Math.abs(word.y - at.y) < 5 : false;
    })
    .toBe(true);
  // Both pages out of sight, and back.
  await viewport(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(sheet(page, 1)).toHaveCount(0);
  expect(await copy(page)).toBe(text);
  await viewport(page).evaluate((el) => (el.scrollTop = 0));
  await expect(lines(page, 0)).toHaveCount(READ);
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString().includes('zmir')))
    .toBe(true);
});

test('Mod+A is the whole document, its unread pages too', async ({ page, browserName }) => {
  // The pages not read yet are read as they are copied: that goes through the clipboard itself.
  test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  const read = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(read).toMatch(/Page 8 says so$/);
  const text = await read();
  expect(text.startsWith('It is hard to compile what is left,\nthen it ends.\nThe right')).toBe(
    true,
  );
  expect(text.split('\n').slice(-7)).toEqual([
    'turned a quarter',
    ...[3, 4, 5, 6, 7, 8].map((n) => `Page ${n} says so`),
  ]);
});

test('a page is read with its text, and a link on it is still pressed', async ({ page }) => {
  await open(page);
  const first = page.getByRole('group', { name: `Page 1 of ${PAGES}` });
  await expect(first).toContainText('then it ends.');
  const link = await letter(page, 0, line(8), 4);
  await page.mouse.click(link.x, link.y);
  await expect(viewport(page)).toHaveAttribute('data-current-page', String(PAGES - 1));
  expect(await copy(page)).toBe('');
});

test('only reading has the text: arranging pages lets it go', async ({ page }) => {
  await open(page);
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await expect(page.locator('[data-line]')).toHaveCount(0);
  expect(await page.evaluate(() => window.getSelection()?.type)).not.toBe('Range');
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('a tap that lets the text go is only that', async ({ page }) => {
    await noPicker(page);
    await page.goto('./');
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Open a PDF').tap();
    await (await chooser).setFiles({
      name: 'text.pdf',
      mimeType: 'application/pdf',
      buffer: document(),
    });
    await form(page, 'reading').waitFor();
    await expect(lines(page, 0)).toHaveCount(READ);
    await still(page);
    // The system's own selection, as a long press and its handles leave it.
    await lines(page, 0)
      .first()
      .evaluate((el) => window.getSelection()?.selectAllChildren(el));
    expect(await copy(page)).toBe('It is hard to com');
    const box = await sheet(page, 0).boundingBox();
    const at = { x: (box?.x ?? 0) + 200, y: (box?.y ?? 0) + 40 };
    await page.touchscreen.tap(at.x, at.y);
    await expect
      .poll(() => page.evaluate(() => window.getSelection()?.type === 'Range'))
      .toBe(false);
    await expect(form(page, 'reading')).toBeVisible();
    // The next one folds the bar, as ever (elsewhere: two on one spot are a double tap).
    await page.touchscreen.tap(at.x, at.y + 200);
    await expect(form(page, 'folded')).toBeVisible();
  });
});

test('text on a layer that is off is not on the page', async ({ page }) => {
  await open(page, layered(), 1);
  await page.keyboard.press('ControlOrMeta+a');
  expect(await copy(page)).toBe('In plain sight');
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('plain');
  const count = page.locator('[data-find-count]');
  await expect(count).toHaveText('1 / 1');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('price');
  await expect(count).toHaveText('No matches');
});
