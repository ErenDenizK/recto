/**
 * The reader at the root against the built app: the sample and dropped files open and paint
 * with the real engine; a long file mounts only the pages near the viewport; a zoom re-renders
 * at zoom × device pixel ratio about the point under the cursor; the page and zoom come back
 * after a reload; damaged, foreign and locked files show their states.
 *
 * Two tests only measure (frame intervals while scrolling, time to the first sharp page) and
 * report their numbers as annotations: baselines, not gates.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { STYLUS } from './touch';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);

// A desktop's window, on every project; and one device px a CSS px, whose canvas holds a page whole
// (above 4 MP the bitmap stays at that and tiles lie over it, PF-19).
test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const pageCanvas = (page: Page, index: number) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);

/** Drops a file on the window, as a drag from the desktop would. */
async function drop(page: Page, name: string, bytes: Buffer, type = 'application/pdf') {
  await page.evaluate(
    ({ name, data, type }) => {
      const binary = atob(data);
      const array = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([array], name, { type }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64'), type },
  );
}

const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

async function openSample(page: Page, index = 0) {
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(pageCanvas(page, index)).toHaveAttribute('data-state', 'rendered', {
    timeout: 30_000,
  });
}

/** Non-white pixels of a page canvas. */
const inked = (page: Page, index: number) =>
  pageCanvas(page, index).evaluate((canvas: HTMLCanvasElement) => {
    const context = canvas.getContext('2d');
    if (!context || canvas.width === 0) return 0;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! < 240 || data[i + 1]! < 240 || data[i + 2]! < 240) count += 1;
    }
    return count;
  });

/** How many sessions the new app keeps on the device (its session database's manifests). */
const keptSessions = (page: Page) =>
  page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const db = open.result;
    const count = db
      .transaction('recto2:manifests', 'readonly')
      .objectStore('recto2:manifests')
      .count();
    await new Promise((resolve) => {
      count.onsuccess = count.onerror = resolve;
    });
    db.close();
    return count.result;
  });

const zoomOf = async (page: Page) => Number(await viewport(page).getAttribute('data-zoom'));

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await page.evaluate(() => localStorage.clear());
  // The opening screen is up, so a drop has a window listener to land on.
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
});

test('opens the sample and paints its first page with the engine', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await openSample(page);
  expect(await inked(page, 0)).toBeGreaterThan(10_000);
  // Its pages fit the window at 100 %, so it starts there (DSN-105).
  await expect(viewport(page)).toHaveAttribute('data-fit', 'none');
  expect(await zoomOf(page)).toBe(1);
  expect(problems).toEqual([]);
});

test('a long file mounts only the pages near the viewport and paints the last one', async ({
  page,
}) => {
  await drop(page, 'many-pages.pdf', fixture('many-pages.pdf'));
  await expect(pageCanvas(page, 0)).toHaveAttribute('data-state', 'rendered');
  expect(await inked(page, 0)).toBeGreaterThan(100);
  await viewport(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(pageCanvas(page, 399)).toHaveAttribute('data-state', 'rendered');
  expect(await inked(page, 399)).toBeGreaterThan(100);
  // The first page gave its canvas back; only a handful of the 400 hold one.
  await expect(pageCanvas(page, 0)).toHaveCount(0);
  expect(await page.locator('canvas[data-layer="page"]').count()).toBeLessThan(12);
});

test('zooming in re-renders at zoom × device pixel ratio about the cursor', async ({ page }) => {
  await openSample(page);
  const canvas = pageCanvas(page, 0);
  const before = await zoomOf(page);

  // Mod and "+": one step up the ladder, about the viewport's centre.
  await page.keyboard.press('Control+Equal');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(before);
  const zoom = await zoomOf(page);
  const dpr = await page.evaluate(() => window.devicePixelRatio);
  // The sample is A4: 595.28 pt wide, 96/72 CSS px a point at 100%.
  const expected = Math.round(595.28 * (96 / 72) * zoom * dpr);
  await expect(canvas).toHaveAttribute('data-state', 'rendered');
  await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => c.width)).toBe(expected);

  // Mod and the wheel: one notch about the cursor keeps the point under it in place. A page
  // narrower than the window stays centred, so first zoom until it is wider: then both axes hold.
  const wider = () =>
    viewport(page).evaluate((el) => {
      const sheet = el.querySelector('[data-page-index="0"]');
      return (sheet?.getBoundingClientRect().width ?? 0) > el.clientWidth;
    });
  while (!(await wider())) {
    const was = await zoomOf(page);
    await page.keyboard.press('Control+Equal');
    await expect.poll(() => zoomOf(page)).toBeGreaterThan(was);
  }
  const box = await viewport(page).boundingBox();
  if (!box) throw new Error('no viewport');
  const at = { x: box.x + box.width * 0.3, y: box.y + box.height * 0.4 };
  const pointOnPage = () =>
    page.evaluate(({ x, y }) => {
      const sheet = document.querySelector('[data-page-index="0"]');
      const rect = sheet?.getBoundingClientRect();
      return rect ? { x: (x - rect.left) / rect.width, y: (y - rect.top) / rect.height } : null;
    }, at);
  const under = await pointOnPage();
  const stepped = await zoomOf(page);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(stepped);
  await expect(page.locator('[data-reader-viewport] > div > div')).not.toHaveAttribute(
    'style',
    /transform/,
  );
  const after = await pointOnPage();
  expect(after?.x).toBeCloseTo(under?.x ?? 0, 2);
  expect(after?.y).toBeCloseTo(under?.y ?? 0, 2);
});

test('the same page and zoom come back when the file is opened again', async ({ page }) => {
  await openSample(page);
  await page.keyboard.press('Control+Equal');
  await expect(viewport(page)).toHaveAttribute('data-fit', 'none');
  const zoom = await zoomOf(page);
  // The third page (index 2) to the top of the viewport; indices are 0-based.
  await viewport(page).evaluate((el) => {
    const second = el.querySelector<HTMLElement>('[data-page-index="1"]');
    if (second) el.scrollTop = second.offsetTop + second.offsetHeight + 40;
  });
  await expect(viewport(page)).toHaveAttribute('data-current-page', '2');

  // Closed first, and the session's record of it gone: an open document would come back by
  // itself (DSN-110), and the session writes within 2 s of a change.
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect.poll(() => keptSessions(page)).toBe(0);
  await page.reload();
  // Back on index 2: wait for the page in view, not the first one.
  await openSample(page, 2);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '2');
  expect(await zoomOf(page)).toBeCloseTo(zoom, 6);
});

/**
 * How far the end of page `index` stands above the highest piece resting in the bottom half of
 * the stage (where it rests, not where its motion has it), CSS px.
 */
const clearance = (page: Page, index: number) =>
  page.evaluate((index) => {
    const stage = document.querySelector<HTMLElement>('[data-stage]');
    const sheet = stage?.querySelector(`[data-page-index="${index}"]`);
    if (!stage || !sheet) return Number.NaN;
    const end = sheet.getBoundingClientRect().bottom - stage.getBoundingClientRect().top;
    let floor = Number.POSITIVE_INFINITY;
    for (const piece of stage.querySelectorAll<HTMLElement>(
      '[data-piece]:not([data-leaving]):not([data-vertical])',
    )) {
      const at = Number.parseFloat(piece.style.top);
      if (at > stage.offsetHeight / 2) floor = Math.min(floor, at);
    }
    return floor - end;
  }, index);

test.describe('with the rail docked at the bottom', () => {
  test.use({ viewport: { width: 1180, height: 820 } });

  /** Opens `name` in the edit mode with the pen, whose pill stands over the rail. */
  async function penOver(page: Page, name: string) {
    await page.evaluate(() => localStorage.setItem('recto2:rail-dock', 'bottom'));
    await page.reload();
    await page.getByRole('button', { name: 'Open the sample' }).waitFor();
    await drop(page, name, fixture(name));
    await expect(pageCanvas(page, 0)).toHaveAttribute('data-state', 'rendered');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
    // The pen's pill stands over the rail, a row above the page pill's line.
    await expect(page.locator('[data-piece="mark"]')).toBeVisible();
  }

  test('scrolled to its end, the last page clears the pills at the bottom', async ({ page }) => {
    await penOver(page, 'many-pages.pdf');
    await expect
      .poll(async () => {
        await viewport(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
        return clearance(page, 399);
      })
      .toBeGreaterThanOrEqual(16);
  });

  test('at fit page, the whole page lies above the pills at the bottom', async ({ page }) => {
    await penOver(page, 'simple-text.pdf');
    await page.mouse.move(590, 400);
    await page.keyboard.down('Control');
    for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 100);
    await page.keyboard.up('Control');
    await expect(viewport(page)).toHaveAttribute('data-fit', 'page');
    await viewport(page).evaluate((el) => el.scrollTo(0, 0));
    await expect.poll(() => clearance(page, 0)).toBeGreaterThanOrEqual(16);
  });
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('one finger flings the pages under the pen, as the reader’s scroll does', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', STYLUS);
    await drop(page, 'many-pages.pdf', fixture('many-pages.pdf'));
    await expect(pageCanvas(page, 0)).toHaveAttribute('data-state', 'rendered');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
    const cdp = await page.context().newCDPSession(page);
    // A stylus hovers: from now on one finger scrolls and the stylus draws.
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: 900,
      y: 400,
      pointerType: 'pen',
    });
    const sheet = await page.locator('[data-page-index="0"]').first().boundingBox();
    if (!sheet) throw new Error('No page');
    const at = { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height * 0.8 };
    const finger = (y: number) => [{ x: at.x, y, id: 1, radiusX: 5, radiusY: 5 }];
    // Stamped 16 ms apart, whatever the machine's speed: 20 px a frame is 1250 px/s.
    const t0 = Date.now() / 1000;
    const touch = (type: string, i: number, touchPoints: ReturnType<typeof finger>) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints,
        timestamp: t0 + i * 0.016,
      });
    await touch('touchStart', 0, finger(at.y));
    for (let i = 1; i <= 8; i++) await touch('touchMove', i, finger(at.y - i * 20));
    await touch('touchEnd', 9, []);
    // The finger moved the pages 160 px; lifted, they glide on, about 600 px more.
    const lifted = await viewport(page).evaluate((el) => el.scrollTop);
    expect(lifted).toBeGreaterThanOrEqual(150);
    await expect
      .poll(() => viewport(page).evaluate((el) => el.scrollTop))
      .toBeGreaterThan(lifted + 300);
    // Nothing was drawn.
    await expect(page.locator('[data-mark-layer="0"]')).not.toHaveAttribute('data-ink', /./);
  });
});

test('a damaged file and a file that is not a PDF say so', async ({ page }) => {
  await drop(page, 'broken.pdf', Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog'));
  await expect(page.getByRole('alert')).toHaveText(
    'broken.pdf could not be opened: the file is damaged.',
  );
  await drop(page, 'notes.txt', Buffer.from('Just some notes'), 'text/plain');
  await expect(page.getByRole('alert')).toHaveText(
    'notes.txt is not a PDF or a photo. Recto opens only these.',
  );
});

test('a locked file asks for its password, refuses a wrong one and opens', async ({ page }) => {
  await drop(page, 'encrypted-aes-128.pdf', fixture('encrypted-aes-128.pdf'));
  const form = page.getByRole('form', { name: 'Password required' });
  await expect(form).toBeVisible();
  await form.getByLabel('Password').fill('wrong');
  await form.getByRole('button', { name: 'Open' }).click();
  await expect(form.getByRole('alert')).toHaveText(
    'That password did not open the file. Try again.',
  );
  await form.getByLabel('Password').fill('user');
  await form.getByRole('button', { name: 'Open' }).click();
  await expect(pageCanvas(page, 0)).toHaveAttribute('data-state', 'rendered');
  await expect(form).toHaveCount(0);
});

test('baseline: time from opening the sample to its first sharp page', async ({ page }) => {
  await page.evaluate(() => {
    const marks: Record<string, number> = {};
    (window as unknown as { __marks: Record<string, number> }).__marks = marks;
    document.addEventListener(
      'click',
      () => {
        marks.click ??= performance.now();
      },
      true,
    );
    new MutationObserver(() => {
      const canvas = document.querySelector('[data-page-index="0"] canvas[data-layer="page"]');
      if (canvas?.getAttribute('data-state') === 'rendered') marks.sharp ??= performance.now();
    }).observe(document.body, { subtree: true, attributes: true, childList: true });
  });
  await openSample(page);
  const ms = await page.evaluate(() => {
    const { click, sharp } = (window as unknown as { __marks: Record<string, number> }).__marks;
    return (sharp ?? Number.NaN) - (click ?? Number.NaN);
  });
  test.info().annotations.push({ type: 'first sharp page (ms)', description: ms.toFixed(0) });
  console.log(`first sharp page: ${ms.toFixed(0)} ms`);
  expect(ms).toBeGreaterThan(0);
});

test('baseline: frame intervals while scrolling through 30 pages', async ({ page }) => {
  await drop(page, 'many-pages.pdf', fixture('many-pages.pdf'));
  await expect(pageCanvas(page, 0)).toHaveAttribute('data-state', 'rendered');
  const result = await viewport(page).evaluate(async (el) => {
    const pitch =
      (el.querySelector<HTMLElement>('[data-page-index="1"]')?.offsetTop ?? 0) -
      (el.querySelector<HTMLElement>('[data-page-index="0"]')?.offsetTop ?? 0);
    const distance = pitch * 30;
    const step = 40;
    const intervals: number[] = [];
    let blank = 0;
    let last = performance.now();
    for (let moved = 0; moved < distance; moved += step) {
      el.scrollTop += step;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const now = performance.now();
      intervals.push(now - last);
      last = now;
      const top = el.getBoundingClientRect().top;
      const bottom = top + el.clientHeight;
      for (const canvas of el.querySelectorAll('canvas[data-layer="page"]')) {
        const box = canvas.getBoundingClientRect();
        if (
          box.bottom > top &&
          box.top < bottom &&
          canvas.getAttribute('data-state') === 'placeholder'
        ) {
          blank += 1;
          break;
        }
      }
    }
    intervals.sort((a, b) => a - b);
    return {
      frames: intervals.length,
      median: intervals[Math.floor(intervals.length / 2)] ?? 0,
      worst: intervals[intervals.length - 1] ?? 0,
      blank,
    };
  });
  const text = `${result.frames} frames, median ${result.median.toFixed(1)} ms, worst ${result.worst.toFixed(1)} ms, frames with a blank page in view ${result.blank}`;
  test.info().annotations.push({ type: 'scroll through 30 pages', description: text });
  console.log(`scroll: ${text}`);
  expect(result.frames).toBeGreaterThan(30);
});
