/**
 * The phone's screen from edge to edge (DSN-161), and the app on a Home Screen (PF-42): what
 * a desktop's browsers can show of it. In Safari's shape the window is shorter than the screen by what the
 * browser's bars take; on an iPhone's Home Screen it is all of the screen below the clock. A Safari
 * whose bars float shows the page behind the status bar too, once it is scrolled there.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  button,
  form,
  keyboard,
  noPicker,
  onPage,
  ON_PHONE,
  openSample,
  reader,
  startEdit,
  still,
} from './pocket-kit';
import { sampleIsIssueSeven } from './issue-seven';

const SCREEN = { width: 393, height: 852 };
const IN_SAFARI = { width: 393, height: 709 };
const CLOCK = 59;
const HOME_BAR = 34;
/** What of the screen the browser's bars take. */
const BARS = SCREEN.height - IN_SAFARI.height;
/** A Safari that ends the page at its bars, and the first whose bars float over it. */
const SAFARI_18 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const SAFARI_26 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

test.use({
  ...ON_PHONE,
  contextOptions: { screen: SCREEN },
  viewport: IN_SAFARI,
  userAgent: SAFARI_18,
});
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

/** The colour over the page passes into the first `width` px of its first row; the sky and the veil
 * have come. */
async function seamless(page: Page, what: string, width = 8): Promise<void> {
  await expect
    .poll(
      async () => {
        const { root, theme } = await told(page);
        const edge = await rows(page, 0, 1, 0, width);
        return Math.max(apart(root, edge), apart(theme, edge));
      },
      { message: what, timeout: 15_000 },
    )
    .toBeLessThanOrEqual(4);
}

/**
 * The boxes from which Safari would take a flat colour for the room behind its bars: at the middle
 * of either edge, a fixed or sticky one at least nine tenths of the window wide
 * (WebKit's `LocalFrameView::fixedContainerEdges`).
 */
const flatBoxes = (page: Page) =>
  page.evaluate(() =>
    [4, window.innerHeight - 4].flatMap((y) =>
      document.elementsFromPoint(window.innerWidth / 2, y).flatMap((el) => {
        for (let at: Element | null = el; at; at = at.parentElement) {
          const { position } = getComputedStyle(at);
          if (
            (position === 'fixed' || position === 'sticky') &&
            at.getBoundingClientRect().width >= window.innerWidth * 0.9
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

/** To a whole px: the bar's spring ends within a hundredth of one. */
const bottomOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().bottom));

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

/** Where the document stands, whatever scrolls it. */
async function standsAt(page: Page, at: number): Promise<void> {
  const stands = (what: string) =>
    expect.poll(() => page.evaluate(() => window.scrollY), { message: what }).toBe(at);
  await openSample(page);
  // It has room to go: what is under the browser's bar.
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
  ).toBe(at + BARS);
  await stands('as it opens');

  await button(page, 'Find').tap();
  await stands('the field');
  await keyboard(page, 300);
  await page.keyboard.type('Saturn');
  await page.keyboard.press('Enter');
  await stands('Find over the keyboard');
  await keyboard(page, 0);
  await page.goBack();
  await form(page, 'reading').waitFor();
  await startEdit(page, 'Sign');
  await form(page, 'pad').waitFor();
  await stands('the signature pad');
  await page.goBack();
  await form(page, 'reading').waitFor();
  // Its sheet is looked for, wherever the home page stands.
  await page.goBack();
  await form(page, 'home').waitFor();
  await stands('the flight home');

  // What Safari does by itself as a field low on the screen takes the focus.
  await page.evaluate((to) => window.scrollTo(0, to), at + 100);
  await stands('a scroll of the browser itself');
}

test('nothing scrolls the document itself', ({ page }) => standsAt(page, 0));

test.describe('in a Safari whose bars float', () => {
  test.use({ userAgent: SAFARI_26 });

  test('nothing scrolls the document from its place', ({ page }) => standsAt(page, BARS));

  test('the page goes on behind the status bar, and what is read stays in the window', async ({
    page,
  }) => {
    const topOf = (selector: string) =>
      page.locator(selector).evaluate((el) => el.getBoundingClientRect().top);
    await page.goto('./');
    await page.locator('[data-sheet="sample"]').waitFor();
    for (const whole of ['[data-pocket]', '[data-pocket-home]', '[data-sky]']) {
      await expect.poll(() => topOf(whole), { message: whole }).toBe(-BARS);
      expect(await bottomOf(page, whole), whole).toBe(SCREEN.height);
    }
    expect(await topOf('[data-pocket-home] h1')).toBe(18);
    // What is told is the sky's own row at the window's edge, not the one above the glass.
    await seamless(page, 'home', IN_SAFARI.width);
    await page.locator('[data-sheet="sample"]').tap();
    await form(page, 'reading').waitFor();
    await still(page);
    expect(await topOf('[data-reader-viewport]')).toBe(-BARS);
    expect((await headline(page))?.y).toBeGreaterThan(0);
    const first = page.locator('[data-page-index="0"]');
    await expect.poll(async () => (await first.boundingBox())?.y).toBe(84);
    expect(await flatBoxes(page)).toEqual([]);

    // The document's name on its way out: no bar of the page's own.
    await reader(page).evaluate((el) => (el.scrollTop = 40));
    expect(await flatBoxes(page)).toEqual([]);
    // A page gone to begins in the window; the one before it lies behind the status bar.
    await button(page, /^Page 1 /).tap();
    // The focus may move the document, which comes back to its place.
    await page.getByRole('slider').focus();
    await still(page);
    await page.keyboard.press('ArrowRight');
    const second = page.locator('[data-page-index="1"]');
    await expect.poll(async () => (await second.boundingBox())?.y).toBeCloseTo(10, 0);
    const gone = await first.boundingBox();
    expect((gone?.y ?? 0) + (gone?.height ?? 0)).toBeCloseTo(0, 0);

    // The bar is as high as Safari's, and ends a little past the window: 12 over that one.
    await page.goBack();
    await form(page, 'reading').waitFor();
    await still(page);
    const box = await page.locator('[data-pocket-bar]').boundingBox();
    expect(box?.height).toBeCloseTo(48, 1);
    expect(await bottomOf(page, '[data-pocket-bar]')).toBe(IN_SAFARI.height + 4);
  });

  test('the colour told is that of what lies behind the clock, not of the next page', async ({
    page,
  }) => {
    await openSample(page);
    const sky = (await told(page)).root;
    /** The cover's upper edge, in window px. */
    const at = () =>
      page.locator('[data-page-index="0"]').evaluate((el) => el.getBoundingClientRect().top);
    const withCoverAt = async (y: number) => {
      const by = (await at()) - y;
      await reader(page).evaluate((el, px) => (el.scrollTop += px), by);
      await expect.poll(async () => Math.round(await at())).toBe(y);
    };
    const fromSky = async () => apart((await told(page)).root, sky);
    // The cover is under the window's edge, and the sky still behind the clock.
    await withCoverAt(-60);
    await expect.poll(fromSky).toBeGreaterThan(20);
    await withCoverAt(-30);
    await expect.poll(fromSky).toBeLessThanOrEqual(4);
  });

  const down = (page: Page) => reader(page).evaluate((el) => Math.round(el.scrollTop));
  const clock = (page: Page) => page.evaluate(() => window.scrollTo(0, 0));
  async function readOn(page: Page): Promise<void> {
    await openSample(page);
    await still(page);
    await reader(page).evaluate((el) => (el.scrollTop = 1200));
    // The reader has noted where it is: that is what it keeps as the window changes.
    await onPage(page, 2);
  }
  async function toTheTop(page: Page, bars: number): Promise<void> {
    await expect(async () => {
      await clock(page);
      expect(await down(page)).toBe(0);
    }).toPass();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(bars);
  }

  test('a tap on the clock goes to the top', async ({ page }) => {
    await readOn(page);
    await toTheTop(page, BARS);
  });

  test('a turned phone does not go to the top, and a tap on its clock does', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'The window changes under a screen that does not through the CDP (Emulation.setDeviceMetricsOverride).',
    );
    await readOn(page);
    // As the window changes the browser moves the page itself.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: IN_SAFARI.width,
      height: IN_SAFARI.height - 40,
      screenWidth: SCREEN.width,
      screenHeight: SCREEN.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await clock(page);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(BARS + 40);
    // It stays so for as long as a tap would take to be heard.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          let left = 30;
          const frame = () => (left-- > 0 ? requestAnimationFrame(frame) : done());
          frame();
        }),
    );
    expect(await down(page)).toBeGreaterThan(1000);
    await toTheTop(page, BARS + 40);
  });
});

const headline = (page: Page) => page.locator('[data-pocket-read] h1').boundingBox();

for (const theme of ['light', 'dark'] as const) {
  test(`from the Home Screen the ${theme} strip behind the clock is what the page begins with`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'The clock and the home indicator take their room through the CDP (Emulation.setSafeAreaInsetsOverride).',
    );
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

test('the app can be put on a Home Screen, as an app of its own address', async ({
  page,
  browserName,
}) => {
  await page.goto('./');
  const base = new URL('./', page.url());
  if (browserName === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    expect((await cdp.send('Page.getAppManifest')).errors).toEqual([]);
  }
  const url = await page
    .locator('link[rel="manifest"]')
    .evaluate((el) => (el as HTMLLinkElement).href);
  expect(url).toContain(`${base.href}assets/`);
  const manifest = (await (await page.request.get(url)).json()) as {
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
