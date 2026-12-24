/**
 * Links while reading (DSN-113), against the built app: a link inside the document lands the
 * reader on its page, from a press and from the keyboard (Tab in reading order, Enter); a web
 * link opens a new tab at its address with no way back to the app; a `javascript:` link is not
 * a link at all; in the edit mode links are inert.
 *
 * The links are read by the engine, so this spec runs it; nothing waits on its pixels. The
 * document is written here, by hand, so each link is exactly what the test says it is.
 */
import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const WEB = 'https://example.org/recto?from=pdf';

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

/**
 * Two Letter pages and a third twice as tall; on the first, top to bottom: a link to page 3 at
 * 200 pt from its bottom (/XYZ: off screen were the page's top shown), a web link, and a
 * `javascript:` link. `dest` sends the first link elsewhere.
 */
function linksPdf(dest = '5 0 R /XYZ 0 200 null'): string {
  const text = (lines: [number, string][]) =>
    `BT /F1 18 Tf ${lines.map(([y, s]) => `1 0 0 1 72 ${y} Tm (${s}) Tj`).join(' ')} ET`;
  const link = (y: number, action: string) =>
    `<< /Type /Annot /Subtype /Link /Rect [70 ${y - 4} 300 ${y + 18}] /Border [0 0 0] ${action} >>`;
  const page = (contents: number, annots = '', height = 792) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 ${height}] /Contents ${contents} 0 R /Resources << /Font << /F1 12 0 R >> >> ${annots}>>`;
  const stream = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',
    page(9, '/Annots [6 0 R 7 0 R 8 0 R] '),
    page(10),
    page(11, '', 1584),
    link(700, `/Dest [${dest}]`),
    link(660, `/A << /S /URI /URI (${WEB}) >>`),
    link(620, '/A << /S /URI /URI (javascript:alert\\(1\\)) >>'),
    stream(
      text([
        [700, 'To page 3'],
        [660, 'To the web'],
        [620, 'A script'],
      ]),
    ),
    stream(text([[700, 'Page 2']])),
    stream(
      text([
        [1500, 'Page 3 top'],
        [180, 'Page 3 target'],
      ]),
    ),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const links = (page: Page) => page.locator('[data-links="0"] > *');
const toPage3 = (page: Page) => page.getByRole('link', { name: 'Go to page 3' });
const toWeb = (page: Page) => page.getByRole('link', { name: WEB });

/** Opens the hand-made document by a drop and waits for its first page's links. */
async function openLinks(page: Page, dest?: string): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((pdf) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([pdf], 'links.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, linksPdf(dest));
  await expect(links(page)).toHaveCount(2);
}

test('a link inside the document lands on its page, at the point it names', async ({ page }) => {
  await openLinks(page);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '0');
  await expect(toPage3(page)).toHaveCSS('cursor', 'pointer');
  const before = await page.evaluate(() => history.length);
  await toPage3(page).click();
  await expect(viewport(page)).toHaveAttribute('data-current-page', '2');
  // The named point (200 pt from the bottom of page 3) is in view, between the frame's bands.
  const target = page.locator('[data-page-index="2"]');
  await expect
    .poll(async () => {
      const sheet = await target.boundingBox();
      const view = await viewport(page).boundingBox();
      if (!sheet || !view) return false;
      const y = sheet.y + ((1584 - 200) / 1584) * sheet.height;
      return y > view.y + 60 && y < view.y + view.height - 60;
    })
    .toBe(true);
  // The browser's history is not touched.
  expect(await page.evaluate(() => history.length)).toBe(before);
});

/** Where the sheet of page `index` begins below the reader's top edge, CSS px. */
async function sheetTop(page: Page, index: number): Promise<number> {
  const sheet = await page.locator(`[data-page-index="${index}"]`).boundingBox();
  const view = await viewport(page).boundingBox();
  if (!sheet || !view) return Number.NaN;
  return Math.round(sheet.y - view.y);
}

const LANDINGS = [
  // The top edge itself, a line near it (a heading's), no place, and one in the page's middle.
  { name: 'the page’s top', dest: '4 0 R /XYZ null 792 null', page: 1, below: 0 },
  { name: 'near the page’s top', dest: '4 0 R /XYZ 72 720 null', page: 1, below: 0 },
  { name: 'the whole page', dest: '4 0 R /Fit', page: 1, below: 0 },
  // 400 of 1584 pt down at 100 %, 8 px kept above it.
  { name: 'a place on the page', dest: '5 0 R /XYZ 0 1184 null', page: 2, below: 533 - 8 },
];

test.describe('lands just under the top bar (DSN-148)', () => {
  for (const { name, dest, page: index, below } of LANDINGS) {
    test(`a link to ${name}, by mouse`, async ({ page }) => {
      await openLinks(page, dest);
      // Where a page's top stands when one goes to it: the first page's, as the document opens.
      const rest = await sheetTop(page, 0);
      await page.getByRole('link', { name: `Go to page ${index + 1}` }).click();
      await expect.poll(() => sheetTop(page, index)).toBe(rest - below);
    });
  }

  test.describe('on a tablet', () => {
    test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
    for (const { name, dest, page: index, below } of LANDINGS) {
      test(`a link to ${name}, by finger`, async ({ page }) => {
        await openLinks(page, dest);
        const rest = await sheetTop(page, 0);
        await page.getByRole('link', { name: `Go to page ${index + 1}` }).tap();
        await expect.poll(() => sheetTop(page, index)).toBe(rest - below);
      });
    }
  });
});

test('the keyboard reaches the links in reading order and Enter follows one', async ({ page }) => {
  await openLinks(page);
  await viewport(page).focus();
  await page.keyboard.press('Tab');
  await expect(toPage3(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(toWeb(page)).toBeFocused();
  // The app's focus ring.
  await expect(toWeb(page)).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Shift+Tab');
  await expect(toPage3(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(viewport(page)).toHaveAttribute('data-current-page', '2');
});

test('a web link opens a new tab at its address, with no way back to the app', async ({
  page,
  context,
}) => {
  await context.route('https://example.org/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>elsewhere</p>' }),
  );
  await openLinks(page);
  const opened = page.waitForEvent('popup');
  await toWeb(page).click();
  const tab = await opened;
  await tab.waitForURL(WEB);
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  const referrer = await tab.evaluate(() => document.referrer);
  expect(referrer).toBe('');
  // The app stays where it was.
  await expect(viewport(page)).toHaveAttribute('data-current-page', '0');
});

test('a javascript: link does nothing, and in the edit mode links are inert', async ({ page }) => {
  await openLinks(page);
  let dialogs = 0;
  page.on('dialog', (dialog) => {
    dialogs += 1;
    void dialog.dismiss();
  });
  // Its place on the page holds no link: the press reaches the page itself.
  const sheet = await page.locator('[data-page-index="0"]').boundingBox();
  if (!sheet) throw new Error('page 1 is not laid out');
  const scale = sheet.width / 612;
  const at = { x: sheet.x + 120 * scale, y: sheet.y + (792 - 627) * scale };
  const under = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-links] > *') ?? null,
    at,
  );
  expect(under).toBeNull();
  await page.mouse.click(at.x, at.y);
  expect(page.context().pages()).toHaveLength(1);
  expect(dialogs).toBe(0);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '0');

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('[data-links]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(links(page)).toHaveCount(2);
});
