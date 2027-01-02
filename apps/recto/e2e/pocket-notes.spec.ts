/**
 * The notes of a page on the phone (DSN-196), against the built app with the engine: a tap on one
 * opens its words in the bar with the name of who wrote it, another can be pressed meanwhile, a tap
 * on the page and Back close it, a long one scrolls in the bar, and one without words is no button.
 */
import { expect, type Page, test } from '@playwright/test';

import { button, form, noPicker, ON_PHONE, reader } from './pocket-kit';
import { rawPdf } from './raw-pdf';

test.use(ON_PHONE);

const LONG = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long note.`).join('\\n');
const note = (id: string, x: number, more: string) =>
  `<< /Type /Annot /Subtype /Text /Rect [${x} 500 ${x + 20} 520] /NM (${id}) /F 28 ` +
  `/Name /Comment /C [1 0.6 0.2] ${more} >>`;

async function open(page: Page): Promise<void> {
  const text = 'BT /F1 12 Tf 72 640 Td (A page with notes on it) Tj ET';
  const buffer = rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R ' +
      '/Resources << /Font << /F1 3 0 R >> >> /Annots [6 0 R 7 0 R 8 0 R] >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    note('short', 100, '/T (Selin Kaya) /Contents (Please check this sum)'),
    note('long', 300, `/Contents (${LONG})`),
    note('empty', 500, ''),
  ]);
  await noPicker(page);
  await page.goto('./');
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer });
  await form(page, 'reading').waitFor();
}

const noteButton = (page: Page, id: string) => page.locator(`[data-note="${id}"]`);

test('a tap on a note opens its words in the bar', async ({ page }) => {
  await open(page);
  const short = noteButton(page, 'short');
  await expect(short).toHaveAccessibleName('Note: Please check this sum');
  await expect(noteButton(page, 'empty')).toHaveCount(0);

  // Beside the icon, within what a finger needs.
  const box = await short.boundingBox();
  if (!box) throw new Error('no note');
  await page.touchscreen.tap(box.x + box.width / 2, box.y - 8);
  const tray = form(page, 'note');
  await expect(tray).toContainText('Selin Kaya');
  await expect(tray).toContainText('Please check this sum');

  await noteButton(page, 'long').tap();
  await expect(tray).toContainText('Line 1 of a long note.');
  await expect(tray).not.toContainText('Selin Kaya');
  const words = tray.locator('p');
  expect(await words.evaluate((el) => el.scrollHeight > el.clientHeight + 100)).toBe(true);
  // The note is not under the bar that says it.
  const top = (await page.locator('[data-pocket-bar]').boundingBox())?.y ?? 0;
  const icon = await noteButton(page, 'long').boundingBox();
  expect((icon?.y ?? 0) + (icon?.height ?? 0)).toBeLessThan(top);

  await page.touchscreen.tap(200, 420);
  await form(page, 'reading').waitFor();

  await short.tap();
  await tray.waitFor();
  await page.goBack();
  await form(page, 'reading').waitFor();
  await expect(reader(page)).toBeVisible();
});
