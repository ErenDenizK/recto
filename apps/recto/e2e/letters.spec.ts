/**
 * Letters of fonts a file does not carry (PF-45), against the built app: Turkish is drawn, in the
 * app's own face, fetched for that file alone and there without a connection too; what no face
 * here has is said once, on the desk and in the phone's bar.
 */
import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';
import { bar, button, form, ON_PHONE, still } from './pocket-kit';
import { rawPdf } from './raw-pdf';

const { launchOptions: _, ...PHONE } = ON_PHONE;

test.use({
  launchOptions: {
    ...chromiumLaunchOptions(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

/** Three pages of `shown` in `font`. */
function pdf(font: string, shown: string): Buffer {
  const text = `BT /F 40 Tf 60 700 Td <${shown}> Tj ET`;
  const leaf =
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F 3 0 R >> >> >>';
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [5 0 R 6 0 R 7 0 R] /Count 3 >>',
    font,
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    leaf,
    leaf,
    leaf,
  ]);
}
const TURKISH = pdf(
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [240 /gbreve 254 /scedilla] >> >>',
  'f0fef0fe',
);
const GREEK = pdf(
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /BaseEncoding /WinAnsiEncoding /Differences [225 /alpha /Omega] >> >>',
  'e1e2',
);
const kana = (shown: string) =>
  pdf(
    '<< /Type /Font /Subtype /Type0 /BaseFont /MS-Gothic /Encoding /90ms-RKSJ-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType2 /BaseFont /MS-Gothic ' +
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /DW 1000 /FontDescriptor << /Type /FontDescriptor /FontName /MS-Gothic ' +
      '/Flags 4 /FontBBox [0 -136 1000 859] /ItalicAngle 0 /Ascent 859 /Descent -140 /CapHeight 679 /StemV 80 >> >>] >>',
    shown,
  );
const KANA = kana('82a082a2');
const KANA_TWO = kana('82a482a6');

async function open(page: Page, name: string, buffer: Buffer): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open a PDF' }).click();
  await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer });
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showOpenFilePicker');
  });
});

const notice = (page: Page) => page.locator('[data-notice="letters"]');

test('Turkish in a Helvetica the file does not carry fetches one face and says nothing', async ({
  page,
}) => {
  const faces: string[] = [];
  page.on('request', (request) => {
    const file = /(Arimo|Tinos|JetBrainsMono)[^/]*\.ttf$/.exec(request.url());
    if (file) faces.push(file[0]);
  });
  await page.goto('./');
  await open(page, 'dilekce.pdf', TURKISH);
  expect(faces).toEqual([expect.stringMatching(/^Arimo-Regular/)]);
  await expect(page.locator('[data-notice]')).toHaveCount(0);
});

test.describe('without a connection', () => {
  test.use({ serviceWorkers: 'allow' });
  test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'Only Chromium lets a test go offline.',
  );

  test('the face comes from what is kept here', async ({ page, context }) => {
    await page.goto('./');
    await expect
      .poll(
        () =>
          page.evaluate(async () => {
            const kept = await Promise.all(
              (await caches.keys()).map(async (name) => (await caches.open(name)).keys()),
            );
            return kept.flat().some(({ url }) => url.includes('Arimo-Regular'));
          }),
        { timeout: 40_000 },
      )
      .toBe(true);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    const face = page.waitForResponse(/Arimo-Regular/);
    await open(page, 'dilekce.pdf', TURKISH);
    expect((await face).fromServiceWorker()).toBe(true);
    // A face that did not come would be said.
    await expect(page.locator('[data-notice]')).toHaveCount(0);
  });
});

test('letters that cannot be shown are said once for the file', async ({ page }) => {
  await page.goto('./');
  await open(page, 'kana.pdf', KANA);
  await expect(notice(page)).toContainText(
    'Some letters in kana cannot be shown: their font is not in the file.',
  );
  await page.keyboard.press('Escape');
  await expect(notice(page)).toHaveCount(0);

  // Not for its other pages, nor for the small ones of the pages mode.
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await expect(page.locator('canvas[data-state="rendered"]').nth(2)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  // Nor when it is shown again.
  await page.goBack();
  await page.getByRole('button', { name: 'Open a PDF' }).waitFor();
  await page.goForward();
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
  );
  await expect(notice(page)).toHaveCount(0);
});

/** Lets files fall on the window, as a person drops them on what is open. */
async function drop(page: Page, files: Readonly<Record<string, Buffer>>): Promise<void> {
  await page.evaluate(
    (dropped) => {
      const transfer = new DataTransfer();
      for (const [name, base64] of dropped) {
        const bytes = Uint8Array.from(atob(base64), (sign) => sign.charCodeAt(0));
        transfer.items.add(new File([bytes], name, { type: 'application/pdf' }));
      }
      document.body.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }),
      );
    },
    Object.entries(files).map(([name, bytes]) => [name, bytes.toString('base64')] as const),
  );
}

test('they are said for a file opened after others, whatever those were', async ({ page }) => {
  await page.goto('./');
  await open(page, 'dilekce.pdf', TURKISH);
  const files = { 'kana.pdf': KANA, 'yunan.pdf': GREEK, 'kana two.pdf': KANA_TWO };
  for (const [name, bytes] of Object.entries(files)) {
    await drop(page, { [name]: bytes });
    const title = name.replace('.pdf', '');
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const line = `Some letters in ${title} cannot be shown`;
    if (bytes !== GREEK) await expect(notice(page)).toContainText(line);
    // The end of the opening does not take it away: by the pages mode that has long come.
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await expect(page.locator('canvas[data-state="rendered"]').nth(2)).toBeVisible();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toBeVisible();
    if (bytes === GREEK) await expect(notice(page)).toHaveCount(0);
    else await expect(notice(page)).toContainText(line);
  }
});

test('they are said after the line about a file that did not open with it', async ({ page }) => {
  await page.goto('./');
  await open(page, 'dilekce.pdf', TURKISH);
  await drop(page, { 'kana.pdf': KANA, 'damaged.pdf': Buffer.from('%PDF-1.7 nothing') });
  await expect(page.locator('[data-notice="broken"]')).toBeVisible();
  const close = page.getByRole('button', { name: 'Close', exact: true });
  await close.click();
  await expect(notice(page)).toContainText('Some letters in kana cannot be shown');
  await close.click();
  await expect(page.locator('[data-notice]')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ ...PHONE, viewport: { width: 402, height: 874 } });

  test('the bar says it, whole', async ({ page }) => {
    await page.goto('./');
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Open a PDF').tap();
    await (await chooser).setFiles({ name: 'kana.pdf', mimeType: 'application/pdf', buffer: KANA });
    const said = form(page, 'notice-letters');
    await expect(said).toContainText('Some letters in kana cannot be shown', { timeout: 30_000 });
    await still(page);
    const [inner, outer] = [await said.boundingBox(), await bar(page).boundingBox()];
    if (inner === null || outer === null) throw new Error('No bar');
    expect(inner.x).toBeGreaterThanOrEqual(outer.x);
    expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 0.5);
    await said.getByRole('button').tap();
    await form(page, 'reading').waitFor();
  });

  test('it says it for a file opened after another', async ({ page }) => {
    await page.goto('./');
    for (const [name, buffer] of [
      ['dilekce.pdf', TURKISH],
      ['kana.pdf', KANA],
    ] as const) {
      const chooser = page.waitForEvent('filechooser');
      await button(page, 'Open a PDF').tap();
      await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer });
      if (buffer === KANA) continue;
      await form(page, 'reading').waitFor();
      await page.goBack();
      await form(page, 'home').waitFor();
    }
    await expect(form(page, 'notice-letters')).toContainText(
      'Some letters in kana cannot be shown',
    );
  });
});
