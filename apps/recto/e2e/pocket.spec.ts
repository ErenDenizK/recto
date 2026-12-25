/**
 * The Pocket Edition (DSN-141), against the built app, with a finger: the shell a phone gets and
 * the one it never downloads; one set of rules for every state (one piece of glass at most, six
 * controls at most, nothing off the screen, nothing to press under 44 px, no field under 16 px);
 * reading at the screen's width, the double tap, the pinch, the bar's folding, the page number's
 * slide and the ruler; a found word over the keyboard; Back closing one thing at a time; opening
 * said in the bar; and a session that goes from the large shell to this one with its changes.
 *
 * No test waits on a page's pixels, only on where things are.
 */
import { expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';
import {
  addBox,
  bar,
  boxTexts,
  broken,
  button,
  finger,
  FIXTURES,
  forgetSession,
  form,
  goSmall,
  keptAt,
  keptChanges,
  keptCount,
  keyboard,
  noPicker,
  ON_PHONE,
  onPage,
  openChangedSample,
  openFixture,
  openLarge,
  openSample,
  passwordForm,
  PHONE,
  reader,
  still,
} from './pocket-kit';

test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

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
      await form(page, 'more')
        .getByRole('button', { name: /^(Forget everything|Her şeyi unut)$/ })
        .tap();
      await form(page, 'forget').waitFor();
      await holds('the question');
    });
  });
}

// The smallest phone, upright and lying down, with every row the menu can have (DSN-167).
for (const { width, height, locale, rows } of [
  {
    width: 320,
    height: 568,
    locale: 'tr-TR',
    rows: ['English', 'Uygulamayı yükle', 'Örnek belge', 'Her şeyi unut', 'Lisanslar'],
  },
  {
    width: 568,
    height: 320,
    locale: 'tr-TR',
    rows: ['English', 'Uygulamayı yükle', 'Örnek belge', 'Her şeyi unut', 'Lisanslar'],
  },
  {
    width: 568,
    height: 320,
    locale: 'en-US',
    rows: ['Türkçe', 'Install app', 'Sample', 'Forget everything', 'Licences'],
  },
] as const) {
  test.describe(`${width} × ${height}, ${locale}`, () => {
    test.use({ viewport: { width, height }, locale });
    test('the whole menu fits, and Install asks once', async ({ page }) => {
      await page.goto('./');
      await page.locator('[data-sheet="sample"]').tap();
      await form(page, 'reading').waitFor();
      await page.goBack();
      await form(page, 'home').waitFor();
      // Headless Chromium offers nothing by itself: its event, as it sends it.
      await page.evaluate(() => {
        const event = new Event('beforeinstallprompt', { cancelable: true });
        const prompt = () => {
          document.documentElement.dataset.asked = '';
          return Promise.resolve({ outcome: 'accepted' });
        };
        window.dispatchEvent(Object.assign(event, { prompt }));
      });
      await button(page, /^(Menu|Menü)$/).tap();
      const menu = form(page, 'more');
      await menu.waitFor();
      await still(page);
      // After day and night: the rows.
      await expect(menu.locator('> button')).toHaveText([...rows]);
      expect(await broken(page)).toEqual([]);
      await menu.getByRole('button', { name: rows[1] }).tap();
      await expect(page.locator('html[data-asked]')).toHaveCount(1);
      await expect(menu.locator('> button')).toHaveCount(4);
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
    // A form's height in the last frame. One that differs has grown since, in a task of its own,
    // and has not been painted: the body answers it in the frame to come.
    const framed = new WeakMap<Element, number>();
    const sizes = new ResizeObserver((entries) => {
      for (const { target } of entries) framed.set(target, (target as HTMLElement).offsetHeight);
    });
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
          const own = el.closest<HTMLElement>('[data-form]');
          const last = own ? framed.get(own) : undefined;
          const painted = last === undefined || last === own?.offsetHeight;
          if (painted) cut.add(`${own?.dataset.form}: ${el.textContent}`);
        }
      }
      for (const own of bar?.querySelectorAll('[data-form]') ?? []) {
        if (!framed.has(own)) sizes.observe(own);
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

test('every recent file is reachable', async ({ page }) => {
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
  await openChangedSample(page);
  await expect(button(page, /^Page \d of 7/)).toBeVisible();
  // And back: the large shell still has it.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.reload();
  await expect(page.locator('[data-stage="app"]')).toContainText('/ 7');
});

for (const wait of [80, 140, 200]) {
  test(`the next match pressed ${wait} ms into a glide lands where a slow press does`, async ({
    page,
  }) => {
    await openSample(page);
    await button(page, 'Find').tap();
    const next = button(page, 'Next match');
    const count = page.locator('[data-find-count]');
    const at = async () => {
      await still(page);
      const word = await page.locator('[data-find-marks] > [data-current]').boundingBox();
      if (!word) throw new Error('no word');
      return word;
    };
    // The first word is glided to from the whole page, with a zoom: the press comes into that.
    const pressed = next.evaluate(
      (el: HTMLElement, wait) =>
        new Promise<void>((done) => {
          const look = () => {
            const gliding = document.querySelector('[data-reader-layer][style*="transform:"]');
            if (gliding === null) requestAnimationFrame(look);
            else {
              setTimeout(() => {
                el.click();
                done();
              }, wait);
            }
          };
          look();
        }),
      wait,
    );
    await page.keyboard.type('letter');
    await pressed;
    await expect(count).toHaveText('2 / 6');
    const fast = await at();
    await button(page, 'Previous match').tap();
    await at();
    await next.tap();
    await expect(count).toHaveText('2 / 6');
    const slow = await at();
    expect(Math.abs(fast.y - slow.y)).toBeLessThan(2);
    expect(Math.abs(fast.x - slow.x)).toBeLessThan(2);
  });
}

/**
 * The list of recent files is written after its document is on screen: from here on it never says it
 * is done, and no opening ends.
 */
function neverRecorded(): void {
  const begin = Reflect.get(IDBDatabase.prototype, 'transaction') as (
    ...args: unknown[]
  ) => IDBTransaction;
  Object.assign(IDBDatabase.prototype, {
    transaction(this: IDBDatabase, ...args: unknown[]): IDBTransaction {
      const tx = begin.apply(this, args);
      if (this.name.includes('recents') && args[1] === 'readwrite') {
        tx.addEventListener('complete', (event) => event.stopImmediatePropagation());
      }
      return tx;
    },
  });
}

test('a file opened while another is read takes its place', async ({ page }) => {
  // The engine fails on the second file it is given, once.
  await page.addInitScript(() => {
    let opens = 0;
    const post = Reflect.get(Worker.prototype, 'postMessage') as (...args: unknown[]) => void;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const [message] = args as [{ path?: string[] } | undefined];
      if (message?.path?.at(-1) === 'open') {
        opens += 1;
        if (opens === 2) throw new Error('the engine broke');
      }
      post.apply(this, args);
    };
  });
  await page.goto('./');
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles([FIXTURES + 'simple-text.pdf', FIXTURES + 'many-pages.pdf']);
  await button(page, 'Try again').waitFor();
  // Either may have been the second to reach the engine: the one that did not fail is on screen.
  const first = (await page.locator('header h1').textContent()) ?? '';
  const other = first === 'simple-text' ? 'many-pages' : 'simple-text';
  await page.evaluate(neverRecorded);
  await button(page, 'Try again').tap();
  await expect(page.locator('header h1')).toHaveText(other);
  await form(page, 'reading').waitFor();
  // It is on screen, and its opening has not ended: Back is home, and not the one read before.
  await page.goBack();
  await expect(form(page, 'home')).toBeVisible();
  await expect(page.locator('[data-sheet]')).toHaveCount(2);
});

test('Back and Forward at once leave no dead press', async ({ page }) => {
  await openSample(page);
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        // Forward as Back is answered, before the document has closed. Later it opens it again.
        const forward = () => {
          history.forward();
          done();
        };
        window.addEventListener('popstate', forward, { once: true });
        history.back();
      }),
  );
  await expect(form(page, 'home')).toBeVisible();
  await expect(reader(page)).toHaveCount(0);
  // The tab stands where the home page does: one more Back leaves the app.
  await expect
    .poll(() => page.evaluate(() => (history.state as Record<string, number>)['recto2:depth']))
    .toBe(0);
});

test('an opening that takes long says why and can be given up', async ({ page }) => {
  let release = (): void => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/*.wasm', async (route) => {
    await held;
    await route.continue();
  });
  await sampleIsIssueSeven(page);
  await page.goto('./');
  const sheet = page.locator('[data-sheet="sample"]');
  await sheet.tap();
  await form(page, 'opening').waitFor();
  // Back gives it up at any time.
  await page.goBack();
  await expect(form(page, 'home')).toBeVisible();
  await sheet.tap();
  await form(page, 'opening-long').waitFor();
  await still(page);
  await expect(bar(page)).toContainText('downloads its PDF reader');
  await button(page, 'Cancel').tap();
  await expect(form(page, 'home')).toBeVisible();
  await expect(sheet).not.toHaveAttribute('aria-busy');
  release();
  // Neither of the two given up comes on screen by itself; the next press opens one document.
  await sheet.tap();
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
});

test('the engine is fetched while home is looked at, and not started', async ({ page }) => {
  const asked: string[] = [];
  page.on('requestfinished', (request) => asked.push(request.url()));
  await page.goto('./');
  await form(page, 'home').waitFor();
  await expect
    .poll(() => asked.filter((url) => /pdfium.*\.(wasm|js)$/.test(url)).length, { timeout: 15_000 })
    .toBe(2);
  expect(page.workers()).toHaveLength(0);
});

for (const [name, size, chunk] of [
  ['phone', PHONE, 'Pocket'],
  ['desktop', { width: 1180, height: 820 }, 'App'],
] as const) {
  const lose = async (page: Page, loads: number) => {
    await page.setViewportSize(size);
    // How many more page loads go without the shell. Each test is a first visit: WebKit keeps a
    // shell that came once and does not ask for it again, so after that none can be lost.
    let without = loads;
    page.on('request', (request) => {
      if (request.isNavigationRequest()) without -= 1;
    });
    await page.route(`**/assets/${chunk}-*.js`, async (route) => {
      if (without >= 0) await route.abort();
      else await route.continue();
    });
    await page.goto('./');
    return page
      .locator(name === 'phone' ? '[data-pocket-bar]' : '[data-stage], main button')
      .first();
  };

  test(`a shell that did not arrive is asked for again (${name})`, async ({ page }) => {
    await expect(await lose(page, 1)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test(`a shell that did not arrive twice is said, and Reload brings it (${name})`, async ({
    page,
  }) => {
    const shell = await lose(page, 2);
    await expect(page.getByRole('alert')).toContainText('did not load');
    await button(page, 'Reload').tap();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(shell).toBeVisible();
  });
}

test('a locked file read last waits on the home page: a start asks for nothing', async ({
  page,
}) => {
  await page.goto('./');
  await openFixture(page, 'encrypted-aes-256.pdf');
  await page.getByLabel('Password', { exact: true }).fill('user');
  await button(page, 'Open').tap();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.reload();
  await expect(form(page, 'home')).toBeVisible();
  await expect(page.locator('[data-sheet]')).toContainText('encrypted-aes-256');
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a start asks for no password: changed work behind one waits on its sheet', async ({
  page,
}) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await openLarge(page, 'encrypted-aes-256.pdf', undefined, 'user');
  await addBox(page, 'kept');
  await goSmall(page);
  const password = page.getByLabel('Password', { exact: true });
  const sheet = page.locator('[data-sheet]').filter({ hasText: 'encrypted-aes-256' });
  for (let start = 0; start < 2; start++) {
    await form(page, 'home').waitFor();
    await expect(sheet).toContainText('Not saved');
    await expect(password).toHaveCount(0);
    // Asked as it is pressed; not given, it goes on waiting, also over the next start.
    await sheet.tap();
    await password.waitFor();
    await button(page, 'Cancel').tap();
    await form(page, 'home').waitFor();
    await expect(sheet).toContainText('Not saved');
    await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
    await page.reload();
  }
  await sheet.tap();
  await password.fill('user');
  await passwordForm(page).getByRole('button', { name: 'Open' }).tap();
  await form(page, 'reading').waitFor();
  await expect(page.locator('header')).toContainText('Not saved');
});

test('a start loads only the document read last; another opens with its changes', async ({
  page,
}) => {
  page.on('dialog', (dialog) => void dialog.accept());
  await openLarge(page, 'simple-text.pdf');
  await addBox(page, 'first');
  await page.locator('[data-wordmark]').click();
  await page.locator('[data-row="recent"]').waitFor();
  await openLarge(page, 'markdown-source.pdf');
  await addBox(page, 'second');
  await goSmall(page, 2);
  await expect(page.locator('header')).toContainText('markdown-source');
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  const sheet = page.locator('[data-sheet]').filter({ hasText: 'simple-text' });
  await expect(sheet).toContainText('Not saved');
  await sheet.tap();
  await expect(page.locator('header')).toContainText('simple-text');
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(2);
  // What was kept is what is there: read in the large shell.
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.reload();
  expect(await boxTexts(page)).toEqual(['first']);
});

test('work left in another tab is offered at a start until it is opened', async ({ page }) => {
  await openLarge(page, 'simple-text.pdf');
  await addBox(page, 'left behind');
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
  const other = await page.context().newPage();
  await openLarge(other, 'markdown-source.pdf');
  await addBox(other, 'read last');
  await expect.poll(() => keptChanges(other), { timeout: 10_000 }).toBe(2);
  const phone = await page.context().newPage();
  await page.close();
  await other.close();
  await phone.setViewportSize(PHONE);
  await phone.goto('./');
  await form(phone, 'waiting').waitFor();
  await still(phone);
  expect(await broken(phone)).toEqual([]);
  await expect(bar(phone)).toContainText('simple-text is not saved yet.');
  // Asked before it goes for good; a press beside the question, and closing the tray, delete
  // nothing.
  await button(phone, 'Discard').tap();
  await form(phone, 'discard').waitFor();
  await still(phone);
  expect(await broken(phone)).toEqual([]);
  await phone.touchscreen.tap(200, 120);
  await form(phone, 'waiting').waitFor();
  await button(phone, 'Close').tap();
  await form(phone, 'reading').waitFor();
  expect(await keptChanges(phone)).toBe(2);
  await phone.reload();
  await form(phone, 'waiting').waitFor();
  await still(phone);
  await button(phone, 'Open').tap();
  await expect(phone.locator('header')).toContainText('simple-text');
  await form(phone, 'reading').waitFor();
  // Both are there, in one session from here on; its sheet says the rest.
  await phone.goBack();
  await form(phone, 'home').waitFor();
  await expect(phone.locator('[data-sheet]')).toHaveCount(2);
  await expect.poll(() => keptCount(phone), { timeout: 10_000 }).toBe(1);
});

test('an opening given up as its document comes leaves what was there', async ({ page }) => {
  await page.addInitScript(neverRecorded);
  await page.goto('./');
  await openFixture(page, 'simple-text.pdf');
  // The document is there, and its opening has not ended.
  await expect.poll(() => keptCount(page), { timeout: 10_000 }).toBe(1);
  await page.goBack();
  await form(page, 'home').waitFor();
  await still(page);
  await expect(page.locator('[data-pocket]')).toHaveAttribute('data-pocket', 'home');
  await expect(reader(page)).toHaveCount(0);
});

test('a file chosen again whose opening is given up keeps its place', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'encrypted-aes-256.pdf');
  await page.getByLabel('Password', { exact: true }).fill('user');
  await button(page, 'Open').tap();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await forgetSession(page);
  await page.goto('./');
  await page.locator('[data-sheet]').first().tap();
  await form(page, 'again').waitFor();
  await still(page);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choose file').tap();
  // The file has changed since, and its password is not given.
  const { readFileSync } = await import('node:fs');
  const bytes = readFileSync(`${FIXTURES}encrypted-aes-256.pdf`);
  await (await chooser).setFiles({
    name: 'encrypted-aes-256.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.concat([bytes, Buffer.from('\n')]),
  });
  await page.getByLabel('Password', { exact: true }).waitFor();
  await button(page, 'Cancel').tap();
  await form(page, 'home').waitFor();
  await still(page);
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
  await expect(page.locator('[data-sheet]')).toContainText('encrypted-aes-256');
});

test('a file from an earlier visit is chosen again', async ({ page }) => {
  await page.goto('./');
  await openFixture(page, 'simple-text.pdf');
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  // The kept session is gone (the phone cleared it) and the list of files is not.
  await forgetSession(page);
  await page.goto('./');
  await page.locator('[data-sheet]').first().tap();
  await form(page, 'again').waitFor();
  await still(page);
  await expect(bar(page)).toContainText('simple-text');
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Choose file').tap();
  await (await chooser).setFiles(FIXTURES + 'simple-text.pdf');
  await form(page, 'reading').waitFor();
  await page.goBack();
  await form(page, 'home').waitFor();
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
});
