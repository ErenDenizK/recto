/**
 * The pen, the highlighter and the eraser (DSN-115), against the built app with the engine:
 * a stroke lands where it was drawn, within a pixel, at 100 % and 200 %; each stroke is one
 * undo step, comes back after a reload and is an ink annotation of its colour in the saved
 * file; the highlighter draws a straight Multiply line along text; a drag of the eraser takes
 * whole strokes, the file's own ink too, as one step. On a tablet a finger draws until a stylus
 * is seen, then scrolls; two fingers never mark. The sample's cover, whose text keeps a clip
 * (PF-29), takes ink. The first stroke on a long file reaches the screen about as soon as the
 * second, and a stroke pressed while a pill turns, or over the pen's open flyout, leaves nothing
 * running.
 *
 * The layer says what the page holds in `data-ink` (colour and rect in points of each ink) and
 * the last committed centre line in `data-last-stroke` (CSS px of the page).
 */
import { readFileSync } from 'node:fs';

import { type CDPSession, expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';
import { STYLUS } from './touch';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

interface Point {
  x: number;
  y: number;
}

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const markPill = (page: Page) => page.locator('[data-piece="mark"]');
const layer = (page: Page, index = 0) => page.locator(`[data-mark-layer="${index}"]`);
const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const canvasOf = (page: Page, index = 0) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);
const undo = (page: Page) => rail(page).getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => rail(page).getByRole('button', { name: 'Redo', exact: true });

/** Drops `bytes` on the window as `name`, as a drag from the desktop would. */
async function drop(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([raw], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64') },
  );
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

async function open(page: Page, name = 'markdown-source.pdf'): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, name, fixture(name));
}

/** Turns `tool` on in the edit mode. */
async function useTool(page: Page, tool: 'pen' | 'highlighter' | 'eraser'): Promise<void> {
  if ((await rail(page).count()) === 0) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  const button = rail(page).locator(`[data-tool="${tool}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  await expect(layer(page)).toBeVisible({ timeout: 30_000 });
}

/** The page's inks, as the layer lists them: colour, x, y, width, height (pt), and blend. */
async function inks(page: Page, index = 0): Promise<string[][]> {
  const value = (await layer(page, index).getAttribute('data-ink')) ?? '';
  return value === '' ? [] : value.split('; ').map((ink) => ink.split(' '));
}

async function expectInks(page: Page, count: number, index = 0): Promise<void> {
  await expect.poll(async () => (await inks(page, index)).length, { timeout: 20_000 }).toBe(count);
}

/** The last committed centre line, CSS px of the page. */
async function lastStroke(page: Page, index = 0): Promise<Point[]> {
  const value = (await layer(page, index).getAttribute('data-last-stroke')) ?? '';
  return value
    .split(' ')
    .filter((p) => p !== '')
    .map((p) => {
      const [x, y] = p.split(',').map(Number);
      return { x: x ?? Number.NaN, y: y ?? Number.NaN };
    });
}

/** A loop and a wave across a page area from `at`, `n` points, client px. */
function curve(at: Point, n = 60, size = 160): Point[] {
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return {
      x: at.x + size * t + 20 * Math.cos(t * 4 * Math.PI) - 20,
      y: at.y + 40 * Math.sin(t * 3 * Math.PI) + 15 * Math.sin(t * 4 * Math.PI),
    };
  });
}

/** Draws through `points` with the mouse. */
async function mouseStroke(page: Page, points: readonly Point[]): Promise<void> {
  const [first, ...rest] = points;
  if (!first) return;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of rest) await page.mouse.move(p.x, p.y);
  await page.mouse.up();
}

/** Draws through `points` with a stylus (`pointerType: 'pen'`). */
async function penStroke(cdp: CDPSession, points: readonly Point[]): Promise<void> {
  const [first, ...rest] = points;
  if (!first) return;
  const event = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', p: Point, force: number) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: p.x,
      y: p.y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
      force,
    });
  await event('mousePressed', first, 0.4);
  for (const p of rest) await event('mouseMoved', p, 0.6);
  await event('mouseReleased', rest.at(-1) ?? first, 0);
}

/** One finger through `points`; `second`, a finger that lands at the middle and stays. */
async function fingerStroke(cdp: CDPSession, points: readonly Point[], second?: Point) {
  const [first, ...rest] = points;
  if (!first) return;
  const one = (p: Point) => ({ x: p.x, y: p.y, id: 1, radiusX: 5, radiusY: 5 });
  const two = second ? [{ x: second.x, y: second.y, id: 2, radiusX: 5, radiusY: 5 }] : [];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [one(first)] });
  for (const [i, p] of rest.entries()) {
    const others = i >= rest.length / 2 ? two : [];
    const type = others.length > 0 && i === Math.ceil(rest.length / 2) ? 'touchStart' : 'touchMove';
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [one(p), ...others] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Two fingers moving together by (dx, dy) from `at`. */
async function twoFingers(cdp: CDPSession, at: Point, dx: number, dy: number) {
  const points = (k: number) => [
    { x: at.x + dx * k, y: at.y + dy * k, id: 1 },
    { x: at.x + 80 + dx * k, y: at.y + dy * k, id: 2 },
  ];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i / 8) });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** The layer's client origin. */
async function originOf(page: Page, index = 0): Promise<Point> {
  const box = await layer(page, index).boundingBox();
  if (!box) throw new Error('No layer');
  return { x: box.x, y: box.y };
}

/** A point on the page `fx`, `fy` of the way across the part of it in view. */
async function onPage(page: Page, fx: number, fy: number, index = 0): Promise<Point> {
  const box = await layer(page, index).boundingBox();
  const view = await viewport(page).boundingBox();
  if (!box || !view) throw new Error('No layer');
  const top = Math.max(box.y, view.y);
  const bottom = Math.min(box.y + box.height, view.y + view.height);
  return { x: box.x + box.width * fx, y: top + (bottom - top) * fy };
}

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** How far the committed line strays from the drawn one, page CSS px, and its ends. */
function strays(drawn: readonly Point[], kept: readonly Point[]) {
  const toLine = (p: Point) =>
    Math.min(...drawn.slice(1).map((b, i) => toSegment(p, drawn[i] as Point, b)));
  const first = drawn[0] as Point;
  const last = drawn.at(-1) as Point;
  const a = kept[0] as Point;
  const b = kept.at(-1) as Point;
  return {
    most: Math.max(...kept.map(toLine)),
    start: Math.hypot(a.x - first.x, a.y - first.y),
    end: Math.hypot(b.x - last.x, b.y - last.y),
  };
}

/**
 * Draws `points` with the mouse and checks the committed line against them, within a pixel. On
 * whole pixels, as a mouse moves: Playwright cuts the rest off in Firefox and WebKit.
 */
async function drawAndCompare(page: Page, path: readonly Point[]): Promise<void> {
  const points = path.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) }));
  const before = await layer(page).getAttribute('data-last-stroke');
  await mouseStroke(page, points);
  await expect.poll(() => layer(page).getAttribute('data-last-stroke')).not.toBe(before);
  const origin = await originOf(page);
  const drawn = points.map((p) => ({ x: p.x - origin.x, y: p.y - origin.y }));
  const { most, start, end } = strays(drawn, await lastStroke(page));
  expect(most).toBeLessThanOrEqual(1);
  expect(start).toBeLessThanOrEqual(1);
  expect(end).toBeLessThanOrEqual(1);
}

async function zoomTo(page: Page, zoom: number): Promise<void> {
  while (Number(await viewport(page).getAttribute('data-zoom')) < zoom) {
    const was = Number(await viewport(page).getAttribute('data-zoom'));
    await page.keyboard.press('Control+Equal');
    await expect
      .poll(async () => Number(await viewport(page).getAttribute('data-zoom')))
      .toBeGreaterThan(was);
  }
  expect(Number(await viewport(page).getAttribute('data-zoom'))).toBe(zoom);
}

test('the pen’s pill holds four pens and the taken one’s inks and widths over it, the choice marked', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'pen');
  const pens = markPill(page).getByRole('button');
  await expect(pens).toHaveCount(4);
  await expect(pens.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(pens.nth(0)).toHaveAttribute('data-colour', '#1A1A1A');
  await expect(pens.nth(0)).toHaveAttribute('data-width', '2');
  await pens.nth(2).click();
  await expect(pens.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(pens.nth(0)).toHaveAttribute('aria-pressed', 'false');
  // The taken one again: its four inks and three widths (DSN-187).
  await pens.nth(2).click();
  const style = page.locator('[data-piece="flyout"]');
  await expect(style.getByRole('button')).toHaveCount(7);
  await expect(style.getByRole('button', { name: 'Red' })).toHaveAttribute('aria-pressed', 'true');
  await expect(style.getByRole('button', { name: 'Thin' })).toHaveAttribute('aria-pressed', 'true');

  await useTool(page, 'highlighter');
  await expect(markPill(page).getByRole('button')).toHaveCount(4);
  await expect(markPill(page).getByRole('button', { name: 'Yellow' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await useTool(page, 'eraser');
  // What it takes, a divider, its four sizes; the whole stroke, 24 px, first (DSN-131).
  await expect(markPill(page).getByRole('button')).toHaveCount(6);
  await expect(markPill(page).locator('[aria-pressed="true"]')).toHaveCount(2);
  await expect(markPill(page).locator('[data-eraser-mode="stroke"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(markPill(page).locator('[data-eraser-size="24"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('a mouse stroke lands where it was drawn at 100 % and 200 %, one undo step each', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'pen');
  expect(Number(await viewport(page).getAttribute('data-zoom'))).toBe(1);
  await drawAndCompare(page, curve(await onPage(page, 0.3, 0.5)));
  await expectInks(page, 1);
  expect((await inks(page))[0]?.[0]).toBe('#1A1A1A');
  // The stroke waits on its own canvas until the page paints it, then the canvas goes.
  await expect(layer(page).locator('canvas[data-mark-settling]')).toHaveCount(0, {
    timeout: 20_000,
  });

  // A tap makes a dot.
  const dot = await onPage(page, 0.7, 0.3);
  await page.mouse.click(dot.x, dot.y);
  await expectInks(page, 2);

  await undo(page).click();
  await expectInks(page, 1);
  await undo(page).click();
  await expectInks(page, 0);
  await redo(page).click();
  await expectInks(page, 1);

  await zoomTo(page, 2);
  await drawAndCompare(page, curve(await onPage(page, 0.3, 0.5), 60, 240));
  await expectInks(page, 2);
  await undo(page).click();
  await expectInks(page, 1);
});

test('the highlighter draws a straight Multiply line along text', async ({ page }) => {
  await open(page);
  await useTool(page, 'highlighter');
  const from = await onPage(page, 0.2, 0.3);
  // A hand that wavers a little along a line.
  const points = Array.from({ length: 30 }, (_, i) => ({
    x: from.x + i * 8,
    y: from.y + 3 * Math.sin(i / 3) + i * 0.1,
  }));
  await mouseStroke(page, points);
  await expectInks(page, 1);
  const [ink] = await inks(page);
  expect(ink?.[0]).toBe('#FFEA00');
  expect(ink?.[5]).toBe('multiply');
  const line = await lastStroke(page);
  expect(line).toHaveLength(2);
  const origin = await originOf(page);
  expect(line[0]?.y).toBeCloseTo(from.y - origin.y, 0);
  expect(line[1]?.y).toBe(line[0]?.y);
  expect(Math.abs((line[1]?.x ?? 0) - ((points.at(-1)?.x ?? 0) - origin.x))).toBeLessThanOrEqual(1);
});

test('a drag of the eraser takes whole strokes, as one step', async ({ page }) => {
  await open(page);
  await useTool(page, 'pen');
  const a = await onPage(page, 0.2, 0.4);
  const b = await onPage(page, 0.2, 0.6);
  await mouseStroke(page, [a, { x: a.x + 200, y: a.y }]);
  await expectInks(page, 1);
  await mouseStroke(page, [b, { x: b.x + 200, y: b.y }]);
  await expectInks(page, 2);

  await useTool(page, 'eraser');
  // Down across both, past them, and back over where they were.
  await mouseStroke(page, [
    { x: a.x + 100, y: a.y - 40 },
    { x: a.x + 100, y: (a.y + b.y) / 2 },
    { x: a.x + 100, y: b.y + 40 },
    { x: a.x + 60, y: a.y - 40 },
  ]);
  await expectInks(page, 0);
  await undo(page).click();
  await expectInks(page, 2);
  await redo(page).click();
  await expectInks(page, 0);
});

test('the eraser takes only what it passes over, as wide as its size, pen and highlighter alike', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'pen');
  const a = await onPage(page, 0.2, 0.4);
  await mouseStroke(page, [a, { x: a.x + 200, y: a.y }]);
  await expectInks(page, 1);
  await useTool(page, 'highlighter');
  await mouseStroke(page, [
    { x: a.x, y: a.y + 60 },
    { x: a.x + 200, y: a.y + 60 },
  ]);
  await expectInks(page, 2);
  const before = await inks(page);

  await useTool(page, 'eraser');
  await markPill(page).locator('[data-eraser-mode="partial"]').click();
  await markPill(page).locator('[data-eraser-size="48"]').click();
  // Down across the right end of both: what is left ends where the circle met it.
  await mouseStroke(page, [
    { x: a.x + 190, y: a.y - 40 },
    { x: a.x + 190, y: a.y + 100 },
  ]);
  // The circle reaches 24 px to the left of its middle, 10 px short of the end: 34 px of the line
  // go, and half its thickness more, so that its round end meets the circle and does not enter it.
  // The listed rect is the paint and a point on each side.
  const middle = (Number(before[0]?.[3]) - Number(before[0]?.[4])) / 200;
  const expected = before.map((ink) => 34 * middle + (Number(ink[4]) - 2) / 2);
  await expect
    .poll(
      async () =>
        (await inks(page)).map((ink, i) =>
          Math.abs(Number(before[i]?.[3]) - Number(ink[3]) - (expected[i] ?? 0)) < 2
            ? 'there'
            : ink.join(' '),
        ),
      { timeout: 20_000 },
    )
    .toEqual(['there', 'there']);
  // One drag, one step; the choice stays for the next.
  await undo(page).click();
  await expect.poll(() => inks(page), { timeout: 20_000 }).toEqual(before);
  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await useTool(page, 'eraser');
  await expect(markPill(page).locator('[data-eraser-size="48"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the eraser takes the file’s own ink and leaves its other marks', async ({ page }) => {
  await open(page, 'annotations.pdf');
  await useTool(page, 'eraser');
  // Page 2 holds an Ink of two strokes.
  await viewport(page).evaluate((el) => {
    el.querySelector('[data-page-index="1"]')?.scrollIntoView({ block: 'center' });
  });
  await expectInks(page, 1, 1);
  const [ink] = await inks(page, 1);
  const [x, y, w, h] = (ink ?? []).slice(1, 5).map(Number) as [number, number, number, number];
  const box = await layer(page, 1).boundingBox();
  if (!box) throw new Error('No layer');
  // User space to the layer: CSS px a point, y from the top of the page.
  const k = box.width / 612;
  const pageHeight = box.height / k;
  const left = box.x + x * k;
  const right = box.x + (x + w) * k;
  const top = box.y + (pageHeight - (y + h)) * k;
  const bottom = box.y + (pageHeight - y) * k;
  // A zigzag over the ink's whole box.
  const zigzag: Point[] = [];
  for (let i = 0; i <= 12; i++) {
    zigzag.push({ x: left + ((right - left) * i) / 12, y: i % 2 === 0 ? top - 4 : bottom + 4 });
  }
  await mouseStroke(page, zigzag);
  await expectInks(page, 0, 1);
  // The first page's highlight and square are where they were: no ink there to begin with.
  await undo(page).click();
  await expectInks(page, 1, 1);
});

test('strokes come back after a reload and are ink in the saved file', async ({ page }) => {
  await open(page);
  await useTool(page, 'pen');
  await markPill(page).getByRole('button', { name: 'Blue' }).click();
  await markPill(page).getByRole('button', { name: 'Blue' }).click();
  await page.locator('[data-piece="flyout"]').getByRole('button', { name: 'Thick' }).click();
  await mouseStroke(page, curve(await onPage(page, 0.3, 0.4)));
  await expectInks(page, 1);
  await useTool(page, 'highlighter');
  await markPill(page).getByRole('button', { name: 'Pink' }).click();
  const from = await onPage(page, 0.2, 0.7);
  await mouseStroke(page, [from, { x: from.x + 150, y: from.y }]);
  await expectInks(page, 2);
  const drawn = await inks(page);

  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await useTool(page, 'pen');
  await expectInks(page, 2);
  expect(await inks(page)).toEqual(drawn);
  // The choice is this device's.
  await expect(markPill(page).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(markPill(page).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'data-width',
    '4',
  );
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', saved);
  await useTool(page, 'eraser');
  await expectInks(page, 2);
  const reopened = await inks(page);
  expect(reopened.map((ink) => [ink[0], ink[5]])).toEqual([
    ['#1760EE', undefined],
    ['#FF9AD5', 'multiply'],
  ]);
  for (const [i, ink] of reopened.entries()) {
    for (let k = 1; k <= 4; k++) {
      expect(Math.abs(Number(ink[k]) - Number(drawn[i]?.[k]))).toBeLessThanOrEqual(0.5);
    }
  }
});

test('issue 07’s cover, whose text keeps a clip, takes ink (PF-29)', async ({ page }) => {
  await sampleIsIssueSeven(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await useTool(page, 'pen');
  await mouseStroke(page, curve(await onPage(page, 0.3, 0.5)));
  await expectInks(page, 1);
  await undo(page).click();
  await expectInks(page, 0);
});

/** What `strokeLatency` keeps in the page for `strokeEvidence`. */
interface Watch {
  latency: { stamp: number; frame: number }[];
  timing?: boolean;
  press: string;
  pressAt: number;
  /**
   * When the page handled the press: a frame already running (a turn's, on a slow machine) can
   * keep the press waiting after its time stamp, and that frame is not the press's to answer for.
   */
  pressSeen: number;
  /** When the stroke's pointer lifted (0 until it does). */
  liftAt: number;
  animations: string;
  frames: LongFrame[];
  /** The glass's calls, each with the number of the frame it was made in. */
  gl: { name: string; at: number; ms: number; frame: number }[];
  frame: number;
}

/** A long-animation-frame entry, as far as the evidence reads it. */
interface LongFrame {
  startTime: number;
  duration: number;
  renderStart: number;
  styleAndLayoutStart: number;
  scripts: { invoker: string; duration: number }[];
}

/**
 * Event-to-frame times (ms) of a stylus stroke's first five moves through `points`: from each
 * move's time stamp to the task after the next frame. The moves are paced as a hand's are. It
 * also watches what the frames held, for `strokeEvidence`.
 */
async function strokeLatency(page: Page, cdp: CDPSession, points: readonly Point[]) {
  await page.evaluate(() => {
    const w = window as unknown as Watch;
    w.latency = [];
    w.press = 'no press seen';
    w.pressAt = 0;
    w.pressSeen = 0;
    w.liftAt = 0;
    w.animations = 'not read';
    w.frames = [];
    w.gl = [];
    if (w.timing) return;
    w.timing = true;
    // Frames counted from here, so a call can say which frame it was made in.
    w.frame = 0;
    const count = () => {
      w.frame += 1;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
    // Before the stage's own press handler: whether the pieces were still moving, and whether
    // the page's live canvas was laid before this press. On the frame after it: the animations
    // still running (CSS or script), each with its target and what it animates.
    const press = (e: PointerEvent) => {
      const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
        '[data-stage="app"]',
      );
      const live =
        e.target instanceof Element
          ? e.target
              .closest('[data-mark-layer]')
              ?.querySelector<HTMLCanvasElement>('canvas:not([data-mark-settling])')
          : null;
      w.pressAt = e.timeStamp;
      w.pressSeen = performance.now();
      w.press = `settled ${stage?.inspect?.settled()}, live canvas ${live ? `${live.width}x${live.height}` : 'none'}`;
      requestAnimationFrame(() => {
        const running = document.getAnimations().map((a) => {
          const target = (a.effect as KeyframeEffect | null)?.target;
          const what =
            a instanceof CSSTransition
              ? a.transitionProperty
              : a instanceof CSSAnimation
                ? a.animationName
                : 'script';
          return `${what} on ${target?.tagName.toLowerCase()}.${target?.className} ${a.playState}`;
        });
        w.animations = `${running.length}${running.length ? ` (${running.join(', ')})` : ''}`;
      });
    };
    window.addEventListener('pointerdown', press, { capture: true });
    window.addEventListener(
      'pointerup',
      (e) => {
        w.liftAt = e.timeStamp;
      },
      { capture: true },
    );
    new PerformanceObserver((list) => {
      w.frames.push(...(list.getEntries() as unknown as LongFrame[]));
    }).observe({ type: 'long-animation-frame' });
    // The glass's draws and page uploads, timed on the main thread.
    const gl = WebGL2RenderingContext.prototype as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    for (const name of ['drawArrays', 'texSubImage2D']) {
      const call = gl[name] as (...args: unknown[]) => unknown;
      gl[name] = function (this: unknown, ...args: unknown[]) {
        const at = performance.now();
        const out = call.apply(this, args);
        w.gl.push({ name, at, ms: performance.now() - at, frame: w.frame });
        return out;
      };
    }
    const listen = (e: PointerEvent) => {
      if (e.buttons === 0 || w.latency.length >= 5) return;
      const entry = { stamp: e.timeStamp, frame: 0 };
      w.latency.push(entry);
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          entry.frame = performance.now();
        };
        channel.port2.postMessage(0);
      });
    };
    window.addEventListener('pointermove', listen);
  });
  const [first, ...rest] = points;
  if (!first) return [];
  const event = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', p: Point) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x: p.x,
      y: p.y,
      button: 'left',
      buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
      force: type === 'mouseReleased' ? 0 : 0.5,
    });
  await event('mousePressed', first);
  for (const p of rest) {
    await event('mouseMoved', p);
    await new Promise((resolve) => setTimeout(resolve, 8));
  }
  await event('mouseReleased', rest.at(-1) ?? first);
  const read = () =>
    page.evaluate(() =>
      (window as unknown as { latency: { stamp: number; frame: number }[] }).latency.map((e) =>
        e.frame > 0 ? e.frame - e.stamp : 0,
      ),
    );
  await expect.poll(async () => (await read()).filter((t) => t > 0).length).toBe(5);
  return read();
}

/**
 * What the last stroke's press found and what the frames held from the press to the first move
 * and from each of the five moves to its frame: the long animation frames (with their render
 * time and the scripts of 5 ms or more), and the glass draws and uploads made in that span; and
 * the animations running on the frame after the press, and the glass draws from the press to the
 * fifth move's frame, the gaps between the spans included.
 */
function strokeEvidence(page: Page): Promise<string> {
  return page.evaluate(() => {
    const w = window as unknown as Watch;
    const ms = (v: number) => v.toFixed(0);
    const gl = (name: string, from: number, to: number) => {
      const calls = w.gl.filter((g) => g.name === name && g.at >= from && g.at < to);
      return `${calls.length} ${name} ${ms(calls.reduce((a, g) => a + g.ms, 0))}`;
    };
    // From the press to the first move, then each move to its frame.
    const spans = w.latency.map(({ stamp, frame }) => ({ stamp, frame, label: ms(frame - stamp) }));
    const head = w.latency[0];
    if (head) spans.unshift({ stamp: w.pressAt, frame: head.stamp, label: 'press to move 1' });
    const moves = spans.map(({ stamp, frame, label }) => {
      const frames = w.frames
        .filter((f) => f.startTime < frame && f.startTime + f.duration > stamp)
        .map((f) => {
          const end = f.startTime + f.duration;
          const scripts = f.scripts
            .filter((s) => s.duration >= 5)
            .map((s) => ` ${s.invoker} ${ms(s.duration)}`)
            .join(',');
          const render = f.renderStart ? ms(end - f.renderStart) : '0';
          const style = f.styleAndLayoutStart ? ms(end - f.styleAndLayoutStart) : '0';
          return `long ${ms(f.duration)} (render ${render}, style ${style}${scripts})`;
        });
      return `${label}: ${[...frames, gl('drawArrays', stamp, frame), gl('texSubImage2D', stamp, frame)].join(', ')}`;
    });
    // Each group's own canvas (PF-35).
    const glass = [...document.querySelectorAll<HTMLCanvasElement>('canvas[data-glass-group]')]
      .map((c) => `${c.dataset.glassGroup} ${c.width}x${c.height}`)
      .join(', ');
    const last = w.latency.at(-1)?.frame ?? w.pressAt;
    return `dpr ${devicePixelRatio}, glass ${glass}; press ${w.press}; animations after the press ${w.animations}; press to move 5's frame: ${gl('drawArrays', w.pressAt, last)}; ${moves.join('; ')}`;
  });
}

/**
 * The frames the glass was drawn in from the page handling the last stroke's press to its fifth
 * move's frame.
 */
function glassFramesAfterPress(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as Watch;
    const last = w.latency.at(-1)?.frame ?? w.pressSeen;
    const draws = w.gl.filter((g) => g.name === 'drawArrays' && g.at >= w.pressSeen && g.at < last);
    return new Set(draws.map((g) => g.frame)).size;
  });
}

/** The glass draws made from the last stroke's press until its pointer lifted. */
function glassDrawsInStroke(page: Page): Promise<number> {
  return page.evaluate(() => {
    const w = window as unknown as Watch;
    return w.gl.filter((g) => g.name === 'drawArrays' && g.at >= w.pressAt && g.at < w.liftAt)
      .length;
  });
}

/** Waits until no piece of the stage moves and its frame loop is idle. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
}

test.describe('on a long file at twice the pixels', () => {
  test.use({ deviceScaleFactor: 2 });
  test.skip(({ browserName }) => browserName !== 'chromium', STYLUS);

  test('the first stroke reaches the screen about as soon as the second', async ({ page }) => {
    await open(page, 'many-pages.pdf');
    // The tool is chosen with the mouse, whose light stays on the rail until the stylus lands.
    await useTool(page, 'pen');
    await settled(page);
    const cdp = await page.context().newCDPSession(page);
    const sum = (times: readonly number[]) => times.reduce((a, b) => a + b, 0);
    const first = await strokeLatency(page, cdp, curve(await onPage(page, 0.2, 0.3), 40));
    const firstHeld = await strokeEvidence(page);
    const firstDraws = await glassDrawsInStroke(page);
    await expectInks(page, 1);
    const second = await strokeLatency(page, cdp, curve(await onPage(page, 0.2, 0.6), 40));
    const secondHeld = await strokeEvidence(page);
    await expectInks(page, 2);
    // Measured with software GL (lane Q2): the first five moves took about 1000 ms in all against
    // 60 for the second stroke's, while the glass redrew under a fading light and the live canvas
    // made its pixels; now 100 to 170. That is what this guards, so the stroke starts once the
    // pen's pill has turned: a press while a pill still turns pays one glass frame (the shading
    // of the pieces that change, PF-35), which the next test shows and this one does not judge.
    // What the frames held is printed on a pass too.
    const told = `first ${first.join(', ')}; second ${second.join(', ')}\nfirst stroke: ${firstHeld}\nsecond stroke: ${secondHeld}`;
    console.log(`[first stroke] ${told}`);
    // The stage was at rest at the press, so nothing of the glass changes until the stroke ends:
    // the mouse's light on the rail goes out once the pen lifts, not in the stroke's first frame.
    expect(firstDraws, told).toBe(0);
    expect(sum(first), told).toBeLessThan(2 * sum(second) + 300);
  });

  test('on the direct glass canvas too, a stroke on a stage at rest draws no glass', async ({
    page,
  }) => {
    // A GPU's name for the renderer: the glass is shown on its one canvas (PF-35).
    await page.addInitScript(() => {
      const proto = WebGL2RenderingContext.prototype;
      const get = Object.getOwnPropertyDescriptor(proto, 'getParameter')?.value as (
        this: WebGL2RenderingContext,
        name: GLenum,
      ) => unknown;
      proto.getParameter = function (this: WebGL2RenderingContext, name: GLenum): unknown {
        return name === 0x9246 ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)' : get.call(this, name);
      } as typeof proto.getParameter;
    });
    await open(page, 'many-pages.pdf');
    await useTool(page, 'pen');
    await settled(page);
    await expect(page.locator('canvas[data-glass-canvas]')).toBeVisible();
    await expect(page.locator('canvas[data-glass-group]')).toHaveCount(0);
    const cdp = await page.context().newCDPSession(page);
    await strokeLatency(page, cdp, curve(await onPage(page, 0.2, 0.3), 40));
    const held = await strokeEvidence(page);
    expect(await glassDrawsInStroke(page), held).toBe(0);
    await expectInks(page, 1);
  });

  test('a stroke pressed while the pill turns leaves nothing running', async ({ page }) => {
    await open(page, 'many-pages.pdf');
    await useTool(page, 'pen');
    await settled(page);
    // The pill turns to the eraser's and back; the stylus lands while it still turns, where the
    // speed of the machine allows. The press draws the pieces' glass once, where they were going,
    // and the stroke draws none after it. That one frame shades the turning pill and the rail
    // (whose mouse light goes out) at full resolution: 60 to 80 ms with software GL here, which
    // no way of presenting the glass removes (PF-35), so its time is printed, not judged.
    await rail(page).locator('[data-tool="eraser"]').click();
    await rail(page).locator('[data-tool="pen"]').click();
    const cdp = await page.context().newCDPSession(page);
    const times = await strokeLatency(page, cdp, curve(await onPage(page, 0.2, 0.3), 40));
    const held = await strokeEvidence(page);
    const glassFrames = await glassFramesAfterPress(page);
    await expectInks(page, 1);
    console.log(`[mid-turn stroke] ${times.join(', ')}; glass frames ${glassFrames}\n${held}`);
    expect(held).toContain('animations after the press 0;');
    expect(glassFrames, held).toBeLessThanOrEqual(1);
  });

  test('the stroke that closes the pen’s flyout draws its glass once, not as it melts away', async ({
    page,
  }) => {
    await open(page, 'many-pages.pdf');
    await useTool(page, 'pen');
    const taken = markPill(page).locator('[data-pen="0"]');
    await taken.click();
    await expect(taken).toHaveAttribute('aria-expanded', 'true');
    await settled(page);
    const cdp = await page.context().newCDPSession(page);
    await strokeLatency(page, cdp, curve(await onPage(page, 0.2, 0.3), 40));
    const held = await strokeEvidence(page);
    const glassFrames = await glassFramesAfterPress(page);
    await expectInks(page, 1);
    await expect(taken).toHaveAttribute('aria-expanded', 'false');
    expect(held).toContain('animations after the press 0;');
    expect(glassFrames, held).toBeLessThanOrEqual(1);
  });
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('a finger draws until a stylus is seen, then scrolls; two fingers never mark', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', STYLUS);
    await open(page);
    await useTool(page, 'pen');
    const cdp = await page.context().newCDPSession(page);

    // Before any stylus, a finger draws.
    await fingerStroke(cdp, curve(await onPage(page, 0.3, 0.4), 20));
    await expectInks(page, 1);

    // Two fingers leave no mark, and a second finger drops the stroke in progress.
    await twoFingers(cdp, await onPage(page, 0.3, 0.6), 0, -60);
    const start = await onPage(page, 0.3, 0.5);
    await fingerStroke(cdp, curve(start, 20), { x: start.x + 200, y: start.y + 60 });
    // A last stroke tells when the gestures above have been taken.
    await penStroke(cdp, curve(await onPage(page, 0.5, 0.5), 20));
    await expectInks(page, 2);

    // A stylus was seen: one finger scrolls the page and draws nothing.
    const after = await page.evaluate(() => performance.now() + 400);
    await page.waitForFunction((t) => performance.now() > t, after);
    const top = await viewport(page).evaluate((el) => el.scrollTop);
    const from = await onPage(page, 0.4, 0.7);
    await fingerStroke(
      cdp,
      Array.from({ length: 10 }, (_, i) => ({ x: from.x, y: from.y - i * 15 })),
    );
    await expect
      .poll(() => viewport(page).evaluate((el) => el.scrollTop))
      .toBeGreaterThan(top + 60);
    // The stylus still draws.
    await penStroke(cdp, curve(await onPage(page, 0.3, 0.5), 20));
    await expectInks(page, 3);
  });
});
