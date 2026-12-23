/**
 * The edge of a page has the page's own colour on every side (DSN-161). WebKit rounds a page's box
 * and the canvas in it each for itself, and where a CSS px is three device px they can part by one:
 * white paper under the canvas was then a line along a dark page. Chromium rounds them alike, so
 * the canvas is put one device px off here, and what it leaves bare is looked at.
 */
import { expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';
import { ON_PHONE } from './pocket-kit';

test.use({ launchOptions: ON_PHONE.launchOptions, locale: 'en-US', colorScheme: 'dark' });
test.skip(({ browserName }) => browserName !== 'chromium', 'One browser is enough.');

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
type Side = (typeof SIDES)[number];

/** Brings the middle of `side` of the first page into the window; where it is there. */
function edge(page: Page, side: Side) {
  return page.locator('[data-page-index="0"]').evaluate((sheet, side) => {
    const view = sheet.closest('[data-reader-viewport]');
    if (!view) throw new Error('no reader');
    const at = () => {
      const { left, right, top, bottom } = sheet.getBoundingClientRect();
      return {
        x: side === 'left' ? left : side === 'right' ? right : (left + right) / 2,
        y: side === 'top' ? top : side === 'bottom' ? bottom : (top + bottom) / 2,
      };
    };
    const { x, y } = at();
    view.scrollBy(x - window.innerWidth / 2, y - window.innerHeight / 2);
    return at();
  }, side);
}

/** The palest px along that edge: the least of its three channels. */
async function palest(page: Page, side: Side): Promise<number> {
  const { x, y } = await edge(page, side);
  const across = side === 'top' || side === 'bottom';
  const [w, h] = across ? [40, 4] : [4, 40];
  const { width = 0, height = 0 } = page.viewportSize() ?? {};
  const left = Math.min(width - w, Math.max(0, Math.round(x - w / 2)));
  const top = Math.min(height - h, Math.max(0, Math.round(y - h / 2)));
  const png = await page.screenshot({ clip: { x: left, y: top, width: w, height: h } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    g.drawImage(image, 0, 0);
    const px = g.getImageData(0, 0, image.width, image.height).data;
    let most = 0;
    for (let i = 0; i < px.length; i += 4) {
      most = Math.max(most, Math.min(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0));
    }
    return most;
  }, png.toString('base64'));
}

for (const [device, use] of [
  ['a phone', { viewport: { width: 402, height: 714 }, deviceScaleFactor: 3, hasTouch: true }],
  ['a tablet', { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, hasTouch: true }],
] as const) {
  test.describe(device, () => {
    test.use(use);
    test('no paper shows along a page', async ({ page }) => {
      await sampleIsIssueSeven(page);
      await page.goto('./');
      await page
        .locator('[data-sheet="sample"]')
        .or(page.getByRole('button', { name: 'Open the sample' }))
        .click();
      const canvas = page.locator('[data-page-index="0"] canvas[data-layer="page"]');
      const px = 1 / use.deviceScaleFactor;
      for (const zoomed of [0, 1, 2]) {
        if (zoomed > 0) await page.keyboard.press('+');
        for (const off of [0, px, -px]) {
          for (const side of SIDES) {
            await edge(page, side);
            await expect(canvas).toHaveAttribute('data-state', 'rendered');
            await canvas.evaluate((el, by) => (el.style.translate = `${by}px ${by}px`), off);
            // The sample's cover has one dark ground to its edges; the ground is a night sky.
            await expect
              .poll(() => palest(page, side), { message: `${side}, ${zoomed}, ${off}` })
              .toBeLessThan(130);
          }
        }
      }
    });
  });
}
