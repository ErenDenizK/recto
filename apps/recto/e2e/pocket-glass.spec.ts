/**
 * The bar is glass (DSN-141): the page's colour comes through it, and its words keep 4.5:1. The
 * pages under it are stood in for by flat colours, the lightest and the darkest there can be among
 * them, so neither the blur nor the engine's pixels count.
 */
import { expect, type Page, test } from '@playwright/test';

import { button, form, noPicker, ON_PHONE, openSample, still } from './pocket-kit';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

type Rgb = readonly number[];
const WHITE = 'rgb(255, 255, 255)';
const GOLD = 'rgb(221, 165, 60)';
const BLACK = 'rgb(0, 0, 0)';

/** What is drawn in the middle of `selector` with `paper` behind the bar, its words left out. */
async function drawn(page: Page, selector: string, paper: string): Promise<Rgb> {
  await page.evaluate((colour) => {
    const paper = document.querySelector<HTMLElement>('#paper') ?? document.createElement('div');
    paper.id = 'paper';
    paper.style.cssText = `position:absolute;inset:0;background:${colour}`;
    document.querySelector('[data-pocket-bar]')?.parentElement?.before(paper);
  }, paper);
  const words = await page.addStyleTag({
    content:
      '[data-form] *, [data-form] ::placeholder { color: transparent !important; transition: none !important }',
  });
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no ${selector}`);
  const png = await page.screenshot({
    clip: { x: box.x + box.width / 2, y: box.y + box.height / 2, width: 1, height: 1 },
  });
  await words.evaluate((el) => el.parentNode?.removeChild(el));
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const g = new OffscreenCanvas(1, 1).getContext('2d');
    if (!g) throw new Error('no canvas');
    g.drawImage(image, 0, 0);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, png.toString('base64'));
}

function light(rgb: Rgb): number {
  const [r = 0, g = 0, b = 0] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: Rgb, b: Rgb): number {
  const [dark = 0, bright = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
}

for (const theme of ['light', 'dark'] as const) {
  test(`by ${theme} the bar takes the page's colour and its words stay clear`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      theme === 'dark' && browserName !== 'chromium',
      'Playwright’s pictures of a part (page.screenshot, clip) leave backdrop-filter out here.',
    );
    await page.emulateMedia({ colorScheme: theme });
    await openSample(page);
    const ink = (selector: string, pseudo?: string) =>
      page.locator(selector).evaluate((el, pseudo) => {
        const { color } = getComputedStyle(el, pseudo);
        return (color.match(/\d+/g) ?? []).map(Number);
      }, pseudo);
    const clear = async (selector: string, words: Rgb) => {
      for (const paper of [WHITE, GOLD, BLACK]) {
        const under = await drawn(page, selector, paper);
        expect(contrast(words, under), `${selector} over ${paper}`).toBeGreaterThanOrEqual(4.5);
      }
    };

    await clear('[data-pocket-bar]', await ink('[data-pocket-bar]'));
    const [r = 0, , b = 0] = await drawn(page, '[data-pocket-bar]', GOLD);
    expect(r - b, 'gold is seen through it').toBeGreaterThan(20);
    const [red = 0, , blue = 0] = await drawn(page, '[data-pocket-bar]', WHITE);
    expect(blue - red, 'over paper it keeps its own hue').toBeGreaterThan(5);

    await button(page, 'Find').tap();
    await form(page, 'find').waitFor();
    await still(page);
    // Its quietest words are the field's.
    await clear('[data-find-field]', await ink('[data-find-field]', '::placeholder'));
  });
}
