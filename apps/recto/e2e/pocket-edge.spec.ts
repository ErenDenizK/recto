/**
 * The phone's screen from edge to edge (DSN-161), and the app on a Home Screen (PF-42): what
 * Chromium can show of it. In Safari's shape the window is shorter than the screen by what the
 * browser's bars take; on an iPhone's Home Screen it is all of the screen below the clock.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  button,
  form,
  keyboard,
  noPicker,
  ON_PHONE,
  openSample,
  reader,
  still,
} from './pocket-kit';
import { sampleIsIssueSeven } from './issue-seven';

const SCREEN = { width: 393, height: 852 };
const IN_SAFARI = { width: 393, height: 709 };
const CLOCK = 59;
const HOME_BAR = 34;

test.use({ ...ON_PHONE, contextOptions: { screen: SCREEN }, viewport: IN_SAFARI });
test.skip(({ browserName }) => browserName !== 'chromium', 'Touches go through Chromium.');
test.beforeEach(({ page }) => noPicker(page));

type Rgb = readonly number[];

/** The mean colour of the screen's rows from `y` on, `height` of them. */
async function rows(page: Page, y: number, height: number, x = 0, width = 393): Promise<Rgb> {
  const png = await page.screenshot({ clip: { x, y, width, height } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no canvas');
    g.drawImage(image, 0, 0);
    const px = g.getImageData(0, 0, image.width, image.height).data;
    const sum = [0, 0, 0];
    px.forEach((v, i) => {
      if (i % 4 < 3) sum[i % 4] = (sum[i % 4] ?? 0) + v;
    });
    return sum.map((v) => (v * 4) / px.length);
  }, png.toString('base64'));
}

/** What the browser is told to show over the page: the root's background and the theme colour. */
const told = (page: Page) =>
  page.evaluate(() => {
    const numbers = (colour: string) => (colour.match(/\d+/g) ?? []).map(Number);
    const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content;
    return {
      root: numbers(getComputedStyle(document.documentElement).backgroundColor),
      theme: numbers(theme ?? ''),
    };
  });

const apart = (a: Rgb, b: Rgb) =>
  Math.max(...[0, 1, 2].map((i) => Math.abs((a[i] ?? 999) - (b[i] ?? 0))));

/** The colour over the page passes into the page's first row; the sky and the veil have come. */
async function seamless(page: Page, what: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const { root, theme } = await told(page);
        const edge = await rows(page, 0, 1, 0, 8);
        return Math.max(apart(root, edge), apart(theme, edge));
      },
      { message: what, timeout: 15_000 },
    )
    .toBeLessThanOrEqual(4);
}

/**
 * The boxes from which Safari would take a flat colour for the room behind its bars: at the middle
 * of either edge, a fixed or sticky one at least nine tenths of the window wide with a background
 * (WebKit's `LocalFrameView::fixedContainerEdges`).
 */
const flatBoxes = (page: Page) =>
  page.evaluate(() =>
    [4, window.innerHeight - 4].flatMap((y) =>
      document.elementsFromPoint(window.innerWidth / 2, y).flatMap((el) => {
        for (let at: Element | null = el; at; at = at.parentElement) {
          const { position, backgroundColor } = getComputedStyle(at);
          if (
            (position === 'fixed' || position === 'sticky') &&
            at.getBoundingClientRect().width >= window.innerWidth * 0.9 &&
            !backgroundColor.endsWith(', 0)')
          ) {
            return [`${y}: ${at.className}`];
          }
        }
        return [];
      }),
    ),
  );

async function safeAreas(page: Page, top: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top, topMax: top, bottom: HOME_BAR, bottomMax: HOME_BAR },
  });
}

const bottomOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => el.getBoundingClientRect().bottom);

for (const theme of ['light', 'dark'] as const) {
  test(`the ${theme} sky and the page have no edge at the browser's bars`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await sampleIsIssueSeven(page);
    await page.goto('./');
    await page.locator('[data-sheet="sample"]').waitFor();
    // Under the bar below: the same sky, and nothing there that Safari paints over.
    expect(await bottomOf(page, '[data-pocket]')).toBe(SCREEN.height);
    expect(await bottomOf(page, '[data-pocket-home]')).toBe(SCREEN.height);
    expect(await flatBoxes(page)).toEqual([]);
    await seamless(page, 'home');

    await page.locator('[data-sheet="sample"]').tap();
    await form(page, 'reading').waitFor();
    expect(await bottomOf(page, '[data-reader-viewport]')).toBe(SCREEN.height);
    expect(await flatBoxes(page)).toEqual([]);
    await seamless(page, 'the veil');
    // What is pressed stands in the window.
    expect(await bottomOf(page, '[data-pocket-bar]')).toBeLessThanOrEqual(IN_SAFARI.height);

    // A page's own ground: the sample's cover is dark blue, and the foot of its second page is white.
    await reader(page).evaluate((el) => (el.scrollTop = 400));
    await seamless(page, 'the first page');
    await expect.poll(async () => Math.max(...(await told(page)).root)).toBeLessThan(80);
    await reader(page).evaluate((el) => (el.scrollTop = 1000));
    await seamless(page, 'the second page');
    await expect.poll(async () => (await told(page)).root).toEqual([255, 255, 255]);
    await reader(page).evaluate((el) => (el.scrollTop = 0));
    await seamless(page, 'back at the top');
  });
}

test('nothing scrolls the document itself', async ({ page }) => {
  const stands = (what: string) =>
    expect.poll(() => page.evaluate(() => window.scrollY), { message: what }).toBe(0);
  await openSample(page);
  // It has room to: what is under the browser's bar.
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBe(SCREEN.height - IN_SAFARI.height);

  await button(page, 'Find').tap();
  await stands('the field');
  await keyboard(page, 300);
  await page.keyboard.type('Saturn');
  await page.keyboard.press('Enter');
  await stands('Find over the keyboard');
  await keyboard(page, 0);
  await page.goBack();
  await form(page, 'reading').waitFor();
  await button(page, 'Sign').tap();
  await form(page, 'pad').waitFor();
  await stands('the signature pad');
  await page.goBack();
  await form(page, 'reading').waitFor();
  // Its sheet is looked for, wherever the home page stands.
  await page.goBack();
  await form(page, 'home').waitFor();
  await stands('the flight home');

  // What Safari does by itself as a field low on the screen takes the focus.
  await page.evaluate(() => window.scrollTo(0, 100));
  await stands('a scroll of the browser itself');
});

const headline = (page: Page) => page.locator('[data-pocket-read] h1').boundingBox();

for (const theme of ['light', 'dark'] as const) {
  test(`from the Home Screen the ${theme} strip behind the clock is what the page begins with`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openSample(page);
    const inSafari = (await headline(page))?.y ?? 0;
    // A phone that lets the page under its clock says so, and nothing read stands there.
    await page.setViewportSize(SCREEN);
    await safeAreas(page, CLOCK);
    await page.reload();
    await form(page, 'reading').waitFor();
    await expect.poll(async () => (await headline(page))?.y).toBe(inSafari + CLOCK);
    // An iPhone keeps the page below its clock, and leaves it the home indicator.
    await page.setViewportSize({ width: SCREEN.width, height: SCREEN.height - CLOCK });
    await safeAreas(page, 0);
    await page.reload();
    await form(page, 'reading').waitFor();
    await seamless(page, 'the veil');
    await still(page);
    // The top line is as far from the strip as in Safari: the clock's room is not left twice.
    expect((await headline(page))?.y).toBe(inSafari);
    expect(inSafari).toBeGreaterThan(0);
    expect(await bottomOf(page, '[data-pocket-bar]')).toBeLessThanOrEqual(
      SCREEN.height - CLOCK - HOME_BAR,
    );
    await reader(page).evaluate((el) => (el.scrollTop = 1080));
    await seamless(page, 'white paper');
    await expect.poll(async () => (await told(page)).root).toEqual([255, 255, 255]);
  });
}

test('the app can be put on a Home Screen, as an app of its own address', async ({ page }) => {
  await page.goto('./');
  const base = new URL('./', page.url());
  const cdp = await page.context().newCDPSession(page);
  const { errors, url, data } = await cdp.send('Page.getAppManifest');
  expect(errors).toEqual([]);
  expect(url).toContain(`${base.href}assets/`);
  const manifest = JSON.parse(data ?? '{}') as {
    id: string;
    start_url: string;
    scope: string;
    display: string;
    icons: { src: string; sizes: string; purpose: string }[];
  };
  expect(manifest).toMatchObject({
    id: base.pathname,
    start_url: base.pathname,
    scope: base.pathname,
    display: 'standalone',
  });
  expect(manifest.icons.map(({ sizes, purpose }) => `${sizes} ${purpose}`)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ]);

  // Every picture is there at the size its place asks for.
  const sizeOf = async (src: string) => {
    const answer = await page.request.get(new URL(src, base).href);
    expect(answer.headers()['content-type'], src).toBe('image/png');
    const png = await answer.body();
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  for (const { src, sizes } of manifest.icons) expect(await sizeOf(src)).toBe(sizes);
  const links = (rel: string) =>
    page
      .locator(`link[rel="${rel}"]`)
      .evaluateAll((all) =>
        all.map((el) => ({ href: el.getAttribute('href') ?? '', media: el.getAttribute('media') })),
      );
  const [touch] = await links('apple-touch-icon');
  expect(await sizeOf(touch?.href ?? '')).toBe('180x180');
  const launch = await links('apple-touch-startup-image');
  expect(launch.length).toBeGreaterThan(0);
  for (const { href, media } of launch) {
    const [w = 0, h = 0, ratio = 0] = (media?.match(/\d+/g) ?? []).map(Number);
    expect(await sizeOf(href), href).toBe(`${w * ratio}x${h * ratio}`);
  }
  // iOS reads these two as the app is added.
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    'content',
    'yes',
  );
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute(
    'content',
    'default',
  );
});

test('the first frame has the sky, before any script', async ({ page }) => {
  await page.route(/\.js$/, (route) => route.abort());
  for (const [colorScheme, colour] of [
    ['light', [169, 203, 239]],
    ['dark', [6, 25, 49]],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.goto('./');
    expect((await told(page)).root).toEqual(colour);
  }
});
