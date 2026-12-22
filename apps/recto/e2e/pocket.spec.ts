/**
 * The Pocket Edition (DSN-141), against the built app, with a finger: the shell a phone gets and
 * the one it never downloads; one set of rules for every state (one piece of glass at most, six
 * controls at most, nothing off the screen, nothing to press under 44 px, no field under 16 px);
 * reading at the screen's width, the double tap, the pinch, the bar's folding, the page number's
 * slide and the ruler; a found word over the keyboard; Back closing one thing at a time; opening
 * said in the bar; and a session that goes from the large shell to this one with its changes.
 *
 * The gestures are real touches sent through Chromium's protocol, so only Chromium runs them. No
 * test waits on a page's pixels, only on where things are.
 */
import { type CDPSession, expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';
import { sampleIsIssueSeven } from './issue-seven';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url).pathname;
const PHONE = { width: 390, height: 844 };

test.skip(({ browserName }) => browserName !== 'chromium', 'touches go through the CDP');
test.use({
  launchOptions: {
    ...chromiumLaunchOptions(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  },
  deviceScaleFactor: 1,
  hasTouch: true,
  locale: 'en-US',
  viewport: PHONE,
});
test.beforeEach(async ({ page }) => {
  // No phone's browser keeps a way back to a file.
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, 'showOpenFilePicker');
  });
});

const reader = (page: Page) => page.locator('[data-reader-viewport]');
const bar = (page: Page) => page.locator('[data-pocket-bar]');
const form = (page: Page, name: string) => page.locator(`[data-form="${name}"]:not([inert])`);
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });
const onPage = (page: Page, index: number) =>
  expect(reader(page)).toHaveAttribute('data-current-page', String(index));

/** The bar and the page have come to rest: the same places for five frames. */
async function still(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        let was = '';
        let same = 0;
        const look = () => {
          const at = [...document.querySelectorAll('[data-pocket-bar], [data-page-index]')]
            .map((el) => {
              const { x, y, width, height } = el.getBoundingClientRect();
              return [x, y, width, height].map(Math.round).join(' ');
            })
            .join();
          same = at === was && document.querySelector('[data-leaving]') === null ? same + 1 : 0;
          was = at;
          if (same >= 5) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
}

async function openSample(page: Page): Promise<void> {
  await sampleIsIssueSeven(page);
  await page.goto('./');
  await page.locator('[data-sheet="sample"]').tap();
  await form(page, 'reading').waitFor();
  await still(page);
}

async function openFixture(page: Page, name: string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles(FIXTURES + name);
}

interface Finger {
  readonly cdp: CDPSession;
  readonly touch: (type: string, points: readonly (readonly [number, number])[]) => Promise<void>;
}

async function finger(page: Page): Promise<Finger> {
  const cdp = await page.context().newCDPSession(page);
  return {
    cdp,
    touch: async (type, points) => {
      await cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      });
    },
  };
}

/** The phone's keyboard, `height` px over the page: the visual viewport loses it. */
async function keyboard(page: Page, height: number): Promise<void> {
  await page.evaluate((height) => {
    const view = window.visualViewport;
    if (!view) return;
    Object.defineProperty(view, 'height', {
      configurable: true,
      get: () => window.innerHeight - height,
    });
    view.dispatchEvent(new Event('resize'));
  }, height);
}

/** When the documents were last written to this device; 0 while nothing is kept. */
function keptAt(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const db = open.result;
    const all = db
      .transaction('recto2:manifests', 'readonly')
      .objectStore('recto2:manifests')
      .getAll() as IDBRequest<{ text: string }[]>;
    await new Promise((resolve) => {
      all.onsuccess = all.onerror = resolve;
    });
    db.close();
    return Math.max(
      0,
      ...all.result.map(({ text }) => (JSON.parse(text) as { savedAt: number }).savedAt),
    );
  });
}

/** What is wrong with what the screen shows now, by the rules every state keeps. */
function broken(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wrong: string[] = [];
    const seen = (el: Element) => {
      const style = getComputedStyle(el);
      return style.visibility !== 'hidden' && el.closest('[inert]') === null;
    };
    const all = [...document.querySelectorAll<HTMLElement>('body *')].filter(seen);
    const glass = all.filter((el) => getComputedStyle(el).backdropFilter !== 'none');
    if (glass.length > 1) wrong.push(`${glass.length} pieces of glass`);
    const controls = all.filter((el) => el.matches('button, input, [role="slider"]'));
    const inBar = controls.filter((el) => el.closest('[data-pocket-bar]'));
    if (inBar.length > 6) wrong.push(`${inBar.length} controls in the bar`);
    if (inBar.length === 0) wrong.push('nothing in the bar');
    for (const el of controls) {
      const name = el.getAttribute('aria-label') ?? el.textContent;
      const box = (el.matches('input') ? (el.closest('label') ?? el) : el).getBoundingClientRect();
      if (box.width < 44 || box.height < 44) {
        wrong.push(`${name}: ${box.width} × ${box.height}`);
      }
      const below = el.closest('[data-pocket-home]') ? Infinity : window.innerHeight;
      if (box.left < 0 || box.right > window.innerWidth || box.top < 0 || box.bottom > below) {
        wrong.push(`${name} is off the screen`);
      }
      if (el.scrollWidth > el.clientWidth + 1 && !el.matches('input')) wrong.push(`${name} is cut`);
      if (el.matches('input') && Number.parseFloat(getComputedStyle(el).fontSize) < 16) {
        wrong.push(`${name}: a field under 16 px`);
      }
    }
    for (const el of all) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
      const small = Number.parseFloat(getComputedStyle(el).fontSize) < 14;
      if (own && small) wrong.push(`"${el.textContent}" under 14 px`);
    }
    if (document.scrollingElement && document.scrollingElement.scrollWidth > window.innerWidth) {
      wrong.push('the page is wider than the screen');
    }
    return wrong;
  });
}

test.describe('the shell', () => {
  const scripts = (page: Page) => {
    const names: string[] = [];
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (/\.(js|css)$/.test(pathname)) names.push(pathname.replace(/^.*\//, ''));
    });
    return names;
  };

  test('a phone never downloads the large one', async ({ page }) => {
    const names = scripts(page);
    await page.goto('./');
    await form(page, 'home').waitFor();
    await expect(page.locator('[data-stage]')).toHaveCount(0);
    expect(names.filter((name) => name.startsWith('Pocket'))).not.toEqual([]);
    expect(names.filter((name) => name.startsWith('App'))).toEqual([]);
    // Nor, through a careless import, its glass and its menus: they would double these.
    const bytes = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.endsWith('.js'))
        .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0),
    );
    expect(bytes).toBeLessThan(700_000);
  });

  test('turned on its side it stays the phone’s', async ({ page }) => {
    await openSample(page);
    await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
    await expect(bar(page)).toBeVisible();
    await page.reload();
    await expect(bar(page)).toBeVisible();
  });

  test.describe('on a large screen', () => {
    test.use({ viewport: { width: 1180, height: 820 } });
    test('never downloads the phone’s', async ({ page }) => {
      const names = scripts(page);
      await page.goto('./');
      await page.locator('[data-stage="app"]').waitFor();
      expect(names.filter((name) => name.startsWith('App'))).not.toEqual([]);
      expect(names.filter((name) => name.startsWith('Pocket'))).toEqual([]);
    });
  });
});

for (const { width, height, colorScheme, locale } of [
  { width: 360, height: 740, colorScheme: 'light', locale: 'tr-TR' },
  { width: 390, height: 844, colorScheme: 'dark', locale: 'en-US' },
  { width: 430, height: 932, colorScheme: 'light', locale: 'en-US' },
  { width: 360, height: 640, colorScheme: 'dark', locale: 'tr-TR' },
] as const) {
  test.describe(`${width} × ${height}, ${colorScheme}, ${locale}`, () => {
    test.use({ viewport: { width, height }, colorScheme, locale });
    test('every state keeps the rules', async ({ page }) => {
      const holds = async (state: string) => {
        await still(page);
        expect(await broken(page), state).toEqual([]);
      };
      const inBar = (n: number) => bar(page).locator('[data-form]:not([inert]) button').nth(n);
      await page.goto('./');
      await form(page, 'home').waitFor();
      await holds('the first start');

      const chooser = page.waitForEvent('filechooser');
      await inBar(0).tap();
      await (await chooser).setFiles(`${FIXTURES}encrypted-aes-256.pdf`);
      const password = page.locator('[data-form^="password"]:not([inert])');
      await password.waitFor();
      await holds('a password');
      await page.keyboard.type('no');
      await page.keyboard.press('Enter');
      await page.locator('#password-error').waitFor();
      await keyboard(page, 290);
      await holds('a wrong password over the keyboard');
      await keyboard(page, 0);
      await password.locator('button').first().tap();
      await form(page, 'home').waitFor();

      const broke = page.waitForEvent('filechooser');
      await inBar(0).tap();
      await (await broke).setFiles({
        name: 'a letter to a friend about nothing in particular.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.7\nnothing'),
      });
      await form(page, 'notice-broken').waitFor();
      await holds('a damaged file');
      await inBar(0).tap();

      await page.locator('[data-sheet="sample"]').tap();
      await form(page, 'reading').waitFor();
      await holds('reading');
      await inBar(2).tap();
      await form(page, 'ruler').waitFor();
      await holds('the ruler');
      await inBar(2).tap();
      await form(page, 'reading').waitFor();
      await still(page);
      await inBar(1).tap();
      await form(page, 'find').waitFor();
      await keyboard(page, 290);
      await page.keyboard.type('a');
      await expect(page.locator('[data-find-count]')).toHaveText(/\d \/ \d/);
      await holds('find over the keyboard');
      await keyboard(page, 0);
      await inBar(2).tap();
      await form(page, 'reading').waitFor();
      await still(page);
      await inBar(0).tap();
      await form(page, 'home').waitFor();
      await holds('home with a file');
      await inBar(1).tap();
      await form(page, 'more').waitFor();
      await holds('the menu');
      await form(page, 'more').locator('button').last().tap();
      await form(page, 'forget').waitFor();
      await holds('the question');
    });
  });
}

test('pages of every size are as wide as the screen', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'mixed-sizes.pdf');
  await form(page, 'reading').waitFor();
  await still(page);
  const widths = await page
    .locator('[data-page-index]')
    .evaluateAll((sheets) => sheets.map((sheet) => sheet.getBoundingClientRect().width));
  for (const width of widths) expect(width).toBeCloseTo(PHONE.width, 0);
});

test('a double tap fills the screen with the column; another goes back', async ({ page }) => {
  await openSample(page);
  const { cdp } = await finger(page);
  await cdp.detach();
  const at = { x: 60, y: 330 };
  const under = () =>
    page.evaluate(({ y }) => {
      const sheet = document.querySelector('[data-page-index="0"]')?.getBoundingClientRect();
      return sheet ? { w: sheet.width, y: (y - sheet.top) / sheet.height } : undefined;
    }, at);
  const twice = async () => {
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
  };
  const before = await under();
  await twice();
  await expect.poll(async () => (await under())?.w).toBeGreaterThan(PHONE.width * 1.1);
  await still(page);
  // What the finger pressed is still at its height.
  expect((await under())?.y).toBeCloseTo(before?.y ?? 0, 2);
  await twice();
  await expect.poll(async () => (await under())?.w).toBeCloseTo(PHONE.width, 0);
});

test('a pinch keeps what is between the fingers there', async ({ page }) => {
  await openSample(page);
  const { touch } = await finger(page);
  const pinch = async (from: number, to: number) => {
    const at = (d: number) =>
      [
        [195 - d / 2, 330],
        [195 + d / 2, 330],
      ] as const;
    await touch('touchStart', at(from));
    for (let i = 1; i <= 10; i += 1) await touch('touchMove', at(from + ((to - from) * i) / 10));
    await touch('touchEnd', []);
    await still(page);
  };
  const where = () =>
    page.evaluate(() => {
      const r = document.querySelector('[data-page-index="0"]')?.getBoundingClientRect();
      return r ? { x: (195 - r.left) / r.width, y: (330 - r.top) / r.height, w: r.width } : null;
    });
  const before = await where();
  await pinch(100, 220);
  const after = await where();
  expect(after?.w).toBeGreaterThan(PHONE.width * 1.6);
  expect(after?.x).toBeCloseTo(before?.x ?? 0, 1);
  expect(after?.y).toBeCloseTo(before?.y ?? 0, 1);
  // There is nothing under the whole width: it springs back to it.
  await pinch(260, 40);
  await expect.poll(async () => (await where())?.w).toBeCloseTo(PHONE.width, 0);
});

test('the bar folds on the way down, unfolds on the way up and at a tap', async ({ page }) => {
  await openSample(page);
  const scroll = (by: number) =>
    reader(page).evaluate(async (el, by) => {
      for (let i = 0; i < 6; i += 1) {
        el.scrollTop += by / 6;
        await new Promise(requestAnimationFrame);
      }
    }, by);
  await scroll(500);
  await expect(form(page, 'folded')).toHaveText(/^[12] \/ 8$/);
  await scroll(-90);
  await expect(form(page, 'reading')).toBeVisible();
  await scroll(200);
  await form(page, 'folded').getByRole('button').tap();
  await expect(form(page, 'reading')).toBeVisible();
  await still(page);
  await page.touchscreen.tap(195, 300);
  await expect(form(page, 'folded')).toBeVisible();
});

test('the page number slides through the document, a page over the thumb', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'many-pages.pdf');
  await form(page, 'reading').waitFor();
  await still(page);
  const { touch } = await finger(page);
  const box = await button(page, /^Page 1 of 400/).boundingBox();
  if (!box) throw new Error('no page number');
  const y = box.y + 24;
  await touch('touchStart', [[box.x + 24, y]]);
  await touch('touchMove', [[box.x + 60, y]]);
  await expect(page.locator('[data-small-page] canvas')).toBeVisible();
  // The last page is within the screen's reach.
  await touch('touchMove', [[PHONE.width - 20, y]]);
  await expect(page.locator('[data-small-page]')).toHaveAttribute('data-small-page', '399');
  await expect(page.locator('[data-small-page]')).toHaveText('400 / 400');
  await touch('touchEnd', []);
  await expect(page.locator('[data-small-page]')).toHaveCount(0);
  await expect(page.locator('[data-page-index="399"]')).toBeInViewport();
});

test('a flicked page number runs on, rests on a page and moves the document once', async ({
  page,
}) => {
  await page.goto('./');
  await openFixture(page, 'many-pages.pdf');
  await form(page, 'reading').waitFor();
  await still(page);
  // The page over the thumb in every frame: its number, and whether there is a picture in it.
  await page.evaluate(() => {
    const seen: { page: number; empty: boolean; top: number }[] = [];
    Object.assign(window, { seen });
    const look = () => {
      const small = document.querySelector<HTMLElement>('[data-small-page]');
      const canvas = small?.querySelector('canvas');
      if (small && canvas) {
        seen.push({
          page: Number(small.dataset.smallPage),
          empty: canvas.dataset.picture === undefined,
          top: document.querySelector('[data-reader-viewport]')?.scrollTop ?? -1,
        });
      }
      requestAnimationFrame(look);
    };
    look();
  });
  const box = await button(page, /^Page 1 of 400/).boundingBox();
  if (!box) throw new Error('no page number');
  // A flick of 60 px in 60 ms, sent by the page itself so that its pace is the pace meant.
  const released = await page.evaluate(
    async ([x, y]) => {
      const el = document.elementFromPoint(x, y)?.closest('button');
      if (!el) throw new Error('no control');
      el.setPointerCapture = () => undefined;
      const send = (type: string, at: number) =>
        el.dispatchEvent(
          new PointerEvent(type, { bubbles: true, isPrimary: true, clientX: at, clientY: y }),
        );
      send('pointerdown', x);
      const t0 = performance.now();
      for (let t = 0; t < 60; t = performance.now() - t0) {
        send('pointermove', x + t);
        await new Promise(requestAnimationFrame);
      }
      send('pointermove', x + performance.now() - t0);
      const shown = document.querySelector<HTMLElement>('[data-small-page]')?.dataset.smallPage;
      send('pointerup', x + performance.now() - t0);
      return Number(shown);
    },
    [box.x + 24, box.y + 24] as const,
  );
  await expect(page.locator('[data-small-page]')).toHaveCount(0);
  const seen = await page.evaluate(
    () => (window as unknown as { seen: { page: number; empty: boolean; top: number }[] }).seen,
  );
  const last = seen.at(-1)?.page ?? 0;
  expect(last).toBeGreaterThan(released + 10);
  expect(seen.filter(({ empty }) => empty)).toHaveLength(0);
  expect(new Set(seen.map(({ top }) => top)).size).toBe(1);
  await onPage(page, last);
});

test('no word is cut by the edge of the bar while it changes its form', async ({ page }) => {
  await openSample(page);
  await page.evaluate(() => {
    const cut = new Set<string>();
    Object.assign(window, { cut });
    const look = () => {
      const bar = document.querySelector('[data-pocket-bar]');
      const edge = bar?.getBoundingClientRect();
      for (const el of edge ? (bar?.querySelectorAll<HTMLElement>('[data-item]') ?? []) : []) {
        if (!edge || getComputedStyle(el).visibility === 'hidden') continue;
        if (Number(getComputedStyle(el).opacity) < 0.02) continue;
        const words = document.createRange();
        words.selectNodeContents(el);
        const box = words.getBoundingClientRect();
        if (box.width === 0) continue;
        if (box.left < edge.left - 2 || box.right > edge.right + 2 || box.top < edge.top - 2) {
          cut.add(`${el.closest<HTMLElement>('[data-form]')?.dataset.form}: ${el.textContent}`);
        }
      }
    };
    // After each paint: the body answers a form that grew between the frame's scripts and its paint.
    const each = () => {
      setTimeout(look, 0);
      requestAnimationFrame(each);
    };
    each();
  });
  await button(page, /^Page 1 of 8/).tap();
  await still(page);
  await button(page, 'Done').tap();
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await button(page, 'Menu').tap();
  await form(page, 'more').waitFor();
  await still(page);
  await button(page, /Forget everything/).tap();
  await form(page, 'forget').waitFor();
  await still(page);
  await page.goBack();
  await still(page);
  await page.goBack();
  await form(page, 'home').waitFor();
  await openFixture(page, 'encrypted-aes-256.pdf');
  await page.getByLabel('Password', { exact: true }).fill('wrong');
  await button(page, 'Open').tap();
  await page.getByRole('alert').waitFor();
  await still(page);
  expect(await page.evaluate(() => [...(window as unknown as { cut: Set<string> }).cut])).toEqual(
    [],
  );
});

test('the ruler goes to a page at a press and turns one page', async ({ page }) => {
  await openSample(page);
  await button(page, /^Page 1 of 8/).tap();
  await still(page);
  const ruler = page.getByRole('slider');
  const box = await ruler.boundingBox();
  if (!box) throw new Error('no ruler');
  await page.touchscreen.tap(box.x + 13 + ((box.width - 26) * 3) / 7, box.y + 24);
  await onPage(page, 3);
  await button(page, 'Next page').tap();
  await onPage(page, 4);
  await expect(ruler).toHaveAttribute('aria-valuetext', 'Page 5 of 8');
});

test('a found word stands over the keyboard, step after step', async ({ page }) => {
  await openSample(page);
  await button(page, 'Find').tap();
  await expect(page.locator('[data-find-field]')).toBeFocused();
  await keyboard(page, 300);
  await page.keyboard.type('letter');
  const count = page.locator('[data-find-count]');
  const inSight = async () => {
    await still(page);
    const word = await page.locator('[data-find-marks] > [data-current]').boundingBox();
    const top = (await bar(page).boundingBox())?.y ?? 0;
    if (!word) throw new Error('no word');
    expect(word.y).toBeGreaterThan(0);
    expect(word.y + word.height).toBeLessThan(top);
    expect(word.x).toBeGreaterThanOrEqual(0);
    expect(word.x + word.width).toBeLessThanOrEqual(PHONE.width);
  };
  await expect(count).toHaveText('1 / 6');
  for (const n of [2, 3, 4, 5, 6, 1]) {
    await inSight();
    await button(page, 'Next match').tap();
    await expect(count).toHaveText(`${n} / 6`);
    // The keyboard stays: the field keeps its focus.
    await expect(page.locator('[data-find-field]')).toBeFocused();
  }
  await inSight();
});

test('Back closes one thing at a time and Forward opens the document again', async ({ page }) => {
  await openSample(page);
  await button(page, 'Find').tap();
  await form(page, 'find').waitFor();
  await page.goBack();
  await expect(form(page, 'reading')).toBeVisible();
  await page.goBack();
  await expect(form(page, 'home')).toBeVisible();
  await expect(reader(page)).toHaveCount(0);
  await button(page, 'Menu').tap();
  await button(page, /Forget everything/).tap();
  await form(page, 'forget').waitFor();
  await page.goBack();
  await expect(form(page, 'more')).toBeVisible();
  await page.goBack();
  await expect(form(page, 'home')).toBeVisible();
  await page.locator('[data-sheet]').first().tap();
  await expect(form(page, 'reading')).toBeVisible();
  // Closed by the bar, it leaves no entry behind: Forward has the document to open again.
  await still(page);
  await button(page, 'Documents').tap();
  await expect(form(page, 'home')).toBeVisible();
  await expect(reader(page)).toHaveCount(0);
  await page.goForward();
  await expect(form(page, 'reading')).toBeVisible();
});

test('every recent file is reachable; one from an earlier visit is chosen again', async ({
  page,
}) => {
  await page.goto('./');
  for (const name of ['simple-text.pdf', 'mixed-sizes.pdf', 'rotated-pages.pdf', 'images.pdf']) {
    await openFixture(page, name);
    await form(page, 'reading').waitFor();
    await still(page);
    await button(page, 'Documents').tap();
    await form(page, 'home').waitFor();
    await expect(reader(page)).toHaveCount(0);
    await still(page);
  }
  const last = page.locator('[data-sheet]').last();
  await expect(page.locator('[data-sheet]')).toHaveCount(4);
  await last.scrollIntoViewIfNeeded();
  const [foot, top] = [await last.boundingBox(), await bar(page).boundingBox()];
  await expect(last).toContainText('simple-text');
  expect((foot?.y ?? 0) + (foot?.height ?? 0)).toBeLessThanOrEqual(top?.y ?? 0);
});

test('a session of the large shell opens here with its changes', async ({ page }) => {
  await sampleIsIssueSeven(page);
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
  // The large shell first, in the same browser profile: one page of the sample is taken out.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).tap();
  await page.locator('[data-stage="app"]').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Pages', exact: true }).tap();
  // A held page is selected.
  const { touch } = await finger(page);
  const cell = page.locator('[role="option"][aria-posinset="2"]');
  await cell.waitFor();
  // The pages have landed in the grid (DSN-119).
  await page.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return (
      stage?.inspect?.settled() === true &&
      document.querySelector('[data-flying], [data-leaving]') === null
    );
  });
  const box = await cell.boundingBox();
  if (!box) throw new Error('no page');
  await touch('touchStart', [[box.x + box.width / 2, box.y + box.height / 2]]);
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(1);
  await touch('touchEnd', []);
  const before = await keptAt(page);
  await page.getByRole('button', { name: 'Delete', exact: true }).tap();
  await expect(page.locator('[role="option"]')).toHaveCount(7);
  // The change is on the device (PF-31 writes it 0.1 s later). Leaving sooner than that is the
  // session's own case and the same in both shells; this test is about the change of shell.
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(before);
  await page.setViewportSize(PHONE);
  await page.reload();
  await expect(form(page, 'reading')).toBeVisible();
  await expect(button(page, /^Page \d of 7/)).toBeVisible();
  // And back: the large shell still has it.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.reload();
  await expect(page.locator('[data-stage="app"]')).toContainText('/ 7');
});
