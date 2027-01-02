/**
 * Draw and highlight on the phone (DSN-176), with a finger on the built app: strokes in the pens'
 * inks, whole words in a tint, colour where there is no word, and all of it in the file sent.
 *
 * The document is written here in Courier at 10 pt: every letter is 6 pt wide. Its first page has
 * three lines and a picture far under them; its second has no text at all.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  broken,
  button,
  finger,
  form,
  given,
  keptChanges,
  noPicker,
  ON_PHONE,
  PHONE,
  putSheet,
  reader,
  startEdit,
  still,
} from './pocket-kit';
import { rawPdf } from './raw-pdf';

test.use({ ...ON_PHONE, acceptDownloads: true });

const WIDE = 400;
const HIGH = 500;
const LINES = ['The first line of the page', 'and the second one below it', 'a third to end with'];
const stream = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
const leaf = (content: number) =>
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDE} ${HIGH}] /Contents ${content} 0 R /Resources << /Font << /F1 5 0 R >> >> >>`;
const paper = () =>
  rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    leaf(6),
    leaf(7),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    stream(
      `BT /F1 10 Tf 14 TL 60 400 Td ${LINES.map((line) => `(${line}) Tj T*`).join(' ')} ET ` +
        '0.8 g 60 180 200 100 re f',
    ),
    stream('0.8 g 60 180 200 100 re f'),
  ]);

type Dot = readonly [x: number, y: number];

async function open(page: Page, name = 'paper.pdf', buffer = paper()): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer });
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
}
/** Draw or Highlight is on, and the page's text is there. */
async function begin(page: Page, tool: 'Draw' | 'Highlight'): Promise<void> {
  await expect(page.locator('[data-text-layer="0"]')).toBeAttached();
  await startEdit(page, tool);
  await form(page, tool.toLowerCase()).waitFor();
  await page.locator('[data-mark-layer="0"]').waitFor();
  await still(page);
}
async function sheetOf(page: Page, index = 0) {
  const box = await page.locator(`[data-page-index="${index}"]`).boundingBox();
  if (box === null) throw new Error('no page');
  return { ...box, k: box.width / WIDE };
}
/** A point of a page (points from its top left), in the window. */
async function at(page: Page, [x, y]: Dot, index = 0): Promise<Dot> {
  const sheet = await sheetOf(page, index);
  return [sheet.x + x * sheet.k, sheet.y + y * sheet.k];
}
/** The middle of the letter at `char` of a line. */
const letter = (line: number, char: number): Dot => [60 + char * 6 + 3, HIGH - 400 + line * 14 - 3];
const drag = async (page: Page, dots: readonly Dot[], up = true) => {
  const { touch } = await finger(page);
  const [first, ...rest] = dots;
  if (first === undefined) return touch;
  await touch('touchStart', [first]);
  let [x0, y0] = first;
  for (const [x, y] of rest) {
    for (let i = 1; i <= 5; i++) {
      await touch('touchMove', [[x0 + ((x - x0) * i) / 5, y0 + ((y - y0) * i) / 5]]);
    }
    [x0, y0] = [x, y];
  }
  if (up) await touch('touchEnd', []);
  return touch;
};

const split = (list: string | null) => (list ?? '').split('; ').filter((one) => one !== '');
/** The ink strokes of a page: colour, box, and `multiply` for a highlighter's. */
const inks = async (page: Page, index = 0) =>
  split(await page.locator(`[data-mark-layer="${index}"]`).getAttribute('data-ink'));
/** The words marked on a page: colour, then left, top, width and height of each row, points. */
const marks = async (page: Page) =>
  split(await page.locator('[data-word-marks][data-page="0"]').getAttribute('data-word-marks'));
const washes = (page: Page) => page.locator('[data-word-wash]');
/** The rows of a mark: which letters of the line each reaches from and to. */
const rows = (mark: string | undefined) => {
  const [, ...n] = (mark ?? '').split(' ').map(Number);
  return Array.from({ length: n.length / 4 }, (_, i) => {
    const [left = 0, , width = 0] = n.slice(i * 4);
    return [Math.round((left - 60) / 6), Math.round((left + width - 60) / 6)];
  });
};

test.beforeEach(async ({ page }) => {
  await noPicker(page);
  await putSheet(page);
  await page.goto('./');
});

test('a finger draws in the ink taken, two move the page, undo takes the stroke back', async ({
  page,
}) => {
  await open(page);
  await begin(page, 'Draw');
  expect(await broken(page)).toEqual([]);
  await expect(page.getByRole('status').filter({ hasText: 'Draw with one finger' })).toBeAttached();
  await expect(button(page, 'Undo')).toBeDisabled();
  await expect(button(page, 'Black')).toHaveAttribute('aria-pressed', 'true');

  await drag(page, [await at(page, [60, 250]), await at(page, [160, 280])]);
  await expect.poll(async () => (await inks(page)).length).toBe(1);

  const black = (await inks(page))[0]?.split(' ')[0];

  await button(page, 'Red').tap();
  await expect(button(page, 'Red')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Black')).toHaveAttribute('aria-pressed', 'false');
  await drag(page, [await at(page, [60, 300]), await at(page, [160, 330])]);
  await expect.poll(async () => (await inks(page)).length).toBe(2);
  expect((await inks(page))[1]?.split(' ')[0]).not.toBe(black);

  // Two fingers bring the page nearer, and leave no stroke.
  const zoom = async () => Number(await reader(page).getAttribute('data-zoom'));
  const was = await zoom();
  const { touch } = await finger(page);
  const pair = (d: number): Dot[] => [
    [200 - d, 300],
    [200 + d, 300],
  ];
  await touch('touchStart', [[170, 300]]);
  await touch('touchStart', pair(30));
  for (let d = 36; d <= 66; d += 6) await touch('touchMove', pair(d));
  await touch('touchEnd', []);
  await expect.poll(zoom).toBeGreaterThan(was * 1.3);
  await still(page);
  expect(await inks(page)).toHaveLength(2);

  await button(page, 'Undo').tap();
  await expect.poll(async () => (await inks(page)).length).toBe(1);
  await button(page, 'Undo').tap();
  await expect.poll(async () => (await inks(page)).length).toBe(0);
  await expect(button(page, 'Undo')).toBeDisabled();

  await button(page, 'Done').tap();
  await expect(button(page, 'Share')).toBeVisible();
  await expect(page.locator('[data-mark-layer]')).toHaveCount(0);
});

test('a finger over words marks them whole, once, in one step', async ({ page }) => {
  await open(page);
  await begin(page, 'Highlight');
  expect(await broken(page)).toEqual([]);

  // From the middle of "first" to the middle of "line": live while the finger is down.
  const touch = await drag(
    page,
    [await at(page, letter(0, 6)), await at(page, letter(0, 11))],
    false,
  );
  await expect(washes(page)).toHaveCount(1);
  expect(await marks(page)).toEqual([]);
  await touch('touchEnd', []);
  await expect.poll(async () => (await marks(page)).map(rows)).toEqual([[[4, 14]]]);
  await expect(washes(page)).toHaveCount(0);
  expect(await inks(page)).toEqual([]);

  // Again over them and one word more: only that one is added, and nothing by a tap.
  await drag(page, [await at(page, letter(0, 17)), await at(page, letter(0, 6))]);
  await expect.poll(async () => (await marks(page)).map(rows)).toEqual([[[4, 14]], [[15, 17]]]);
  const { touch: tap } = await finger(page);
  await tap('touchStart', [await at(page, letter(0, 6))]);
  await tap('touchEnd', []);
  // A tap on a bare word marks it alone; it comes after the one that adds nothing.
  await tap('touchStart', [await at(page, letter(2, 3))]);
  await tap('touchEnd', []);
  await expect
    .poll(async () => (await marks(page)).map(rows))
    .toEqual([[[4, 14]], [[15, 17]], [[2, 7]]]);
  await expect(washes(page)).toHaveCount(0);

  // Another colour lies over it.
  await button(page, 'Pink').tap();
  await tap('touchStart', [await at(page, letter(0, 6))]);
  await tap('touchEnd', []);
  await expect.poll(async () => (await marks(page)).length).toBe(4);
  expect(rows((await marks(page))[3])).toEqual([[4, 9]]);

  await button(page, 'Undo').tap();
  await expect.poll(async () => (await marks(page)).length).toBe(3);

  // The eraser takes a mark whole; a second press on it gives the colour back.
  await button(page, 'Eraser').tap();
  await expect(button(page, 'Eraser')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Pink')).toHaveAttribute('aria-pressed', 'false');
  await drag(page, [await at(page, letter(0, 6)), await at(page, letter(0, 7))]);
  await expect.poll(async () => (await marks(page)).map(rows)).toEqual([[[15, 17]], [[2, 7]]]);
  await button(page, 'Eraser').tap();
  await expect(button(page, 'Pink')).toHaveAttribute('aria-pressed', 'true');
});

test('it goes over lines, backwards too, and a second finger drops it', async ({ page }) => {
  await open(page);
  await begin(page, 'Highlight');
  const [second, first] = [await at(page, letter(1, 9)), await at(page, letter(0, 11))];
  const touch = await drag(page, [second, first], false);
  await expect(washes(page).locator('> div')).toHaveCount(2);
  await touch('touchStart', [first, [first[0] + 60, first[1] + 200]]);
  await expect(washes(page)).toHaveCount(0);
  await touch('touchEnd', []);
  await still(page);

  await drag(page, [await at(page, letter(1, 9)), await at(page, letter(0, 11))]);
  await expect
    .poll(async () => (await marks(page)).map(rows))
    .toEqual([
      [
        [10, 26],
        [0, 14],
      ],
    ]);
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
});

test('where there is no word the finger leaves colour too, and all of it is sent', async ({
  page,
}) => {
  await open(page);
  await begin(page, 'Highlight');
  // Over the picture, up to the words: it began on the picture, and stays the finger's own line.
  await drag(page, [await at(page, [80, 250]), await at(page, letter(1, 9))]);
  await expect.poll(async () => (await inks(page)).length).toBe(1);
  expect((await inks(page))[0]).toContain('multiply');
  expect(await marks(page)).toEqual([]);
  await drag(page, [await at(page, letter(1, 1)), await at(page, letter(1, 5))]);
  await expect.poll(async () => (await marks(page)).map(rows)).toEqual([[[0, 7]]]);

  // A page without any text.
  await reader(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await still(page);
  await drag(page, [await at(page, [80, 200], 1), await at(page, [180, 200], 1)]);
  await expect.poll(async () => (await inks(page, 1)).length).toBe(1);

  await button(page, 'Done').tap();
  await form(page, 'reading').waitFor();
  await expect(page.locator('[data-mark-layer]')).toHaveCount(0);
  await still(page);
  await button(page, 'Share, not saved yet').tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  const [sent] = await given(page);
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await open(page, 'sent.pdf', Buffer.from(sent?.bytes ?? '', 'base64'));
  await begin(page, 'Highlight');
  await expect.poll(async () => (await marks(page)).map(rows)).toEqual([[[0, 7]]]);
  expect(await inks(page)).toHaveLength(1);
});

test('the bar makes room for a stroke that comes near it, and is back after', async ({ page }) => {
  await open(page);
  await begin(page, 'Draw');
  const glass = page.locator('[data-pocket-bar="draw"]');
  const low = PHONE.height - 110;
  const touch = await drag(
    page,
    [
      [100, 500],
      [200, low],
    ],
    false,
  );
  await expect(glass).toHaveAttribute('inert', '');
  await expect.poll(async () => (await glass.boundingBox())?.y).toBeGreaterThan(PHONE.height);
  await touch('touchEnd', []);
  await expect(glass).not.toHaveAttribute('inert', '');
  await still(page);
  expect(await broken(page)).toEqual([]);
  // One that begins well above it brings it back at once.
  await drag(page, [
    [100, low],
    [140, low],
  ]);
  await expect(glass).toHaveAttribute('inert', '');
  const up = await drag(page, [[100, 300]], false);
  await expect(glass).not.toHaveAttribute('inert', '');
  await up('touchEnd', []);
});

test('Back and Escape end it; what was made stays, and leaving waits for it', async ({ page }) => {
  await open(page);
  await begin(page, 'Draw');
  await drag(page, [await at(page, [60, 250]), await at(page, [160, 280])]);
  await page.goBack();
  await form(page, 'reading').waitFor();
  await expect(button(page, 'Share, not saved yet')).toBeVisible();
  await expect(page.locator('[data-mark-layer]')).toHaveCount(0);
  await begin(page, 'Highlight');
  await page.keyboard.press('Escape');
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
});

for (const [width, height, locale] of [
  [360, 740, 'tr-TR'],
  [320, 568, 'tr-TR'],
  [844, 390, 'en-US'],
] as const) {
  test.describe(`${width}×${height} ${locale}`, () => {
    test.use({ locale, viewport: { width, height } });
    test('both bars keep the rules', async ({ page }) => {
      const [draw, highlight, done, edit, pdf] =
        locale === 'tr-TR'
          ? ['Çiz', 'Vurgula', 'Bitti', 'Düzenle', 'PDF aç']
          : ['Draw', 'Highlight', 'Done', 'Edit', 'Open a PDF'];
      const chooser = page.waitForEvent('filechooser');
      await button(page, pdf).tap();
      await (await chooser).setFiles({
        name: 'paper.pdf',
        mimeType: 'application/pdf',
        buffer: paper(),
      });
      for (const [name, label] of [
        ['draw', draw],
        ['highlight', highlight],
      ] as const) {
        await form(page, 'reading').waitFor({ timeout: 30_000 });
        await still(page);
        await form(page, 'reading').getByRole('button', { name: edit, exact: true }).tap();
        await form(page, 'edit').getByRole('button', { name: label, exact: true }).tap();
        await form(page, name).waitFor();
        await still(page);
        expect(await broken(page), name).toEqual([]);
        await form(page, name).getByRole('button', { name: done, exact: true }).tap();
      }
    });
  });
}
