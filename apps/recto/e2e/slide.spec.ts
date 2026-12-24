/**
 * Sliding the selection (DSN-140), on the system page's frame: the puck of the mode pill, the tool
 * rail and a row of inks is picked up by a mouse or a finger, stays under it, resists past the
 * ends and is let go into the nearest choice; Escape, a second finger or leaving the piece lets it
 * go back; held on another choice it opens there; a tap or a key only sends the flat fill (DSN-154);
 * the rail's own move is as it was; under reduced motion the puck still follows, with nothing
 * swelling, and a tap has it there at once.
 */
import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1500, height: 1000 },
  hasTouch: true,
});

type Point = readonly [x: number, y: number];

/** A pointer: a mouse, or a finger through the browser's own touch input. */
interface Hand {
  down(p: Point): Promise<void>;
  move(p: Point): Promise<void>;
  up(): Promise<void>;
}

const mouse = (page: Page): Hand => ({
  down: async (p) => {
    await page.mouse.move(...p);
    await page.mouse.down();
  },
  move: (p) => page.mouse.move(...p),
  up: () => page.mouse.up(),
});

async function finger(page: Page): Promise<Hand & { readonly cdp: CDPSession }> {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: p ? [{ x: p[0], y: p[1], id: 1 }] : [],
    });
  return {
    cdp,
    down: async (p) => {
      await send('touchStart', p);
    },
    move: async (p) => {
      await send('touchMove', p);
    },
    up: async () => {
      await send('touchEnd');
    },
  };
}

const frame = (page: Page) => page.locator('[data-stage="frame"]');
const piece = (page: Page, name: string) => frame(page).locator(`[data-piece="${name}"]`);
const control = (page: Page, name: string, i: number) =>
  piece(page, name).locator(':scope > [data-control]').nth(i);
const puck = (page: Page, name: string, i = 0) =>
  piece(page, name).locator(':scope > [data-puck]').nth(i);

async function centre(of: Locator): Promise<[number, number]> {
  const b = await of.boundingBox();
  if (!b) throw new Error('no box');
  return [b.x + b.width / 2, b.y + b.height / 2];
}

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="frame"]',
    );
    return el?.inspect?.settled() === true && document.getAnimations().length === 0;
  });
}

async function open(page: Page): Promise<void> {
  await page.goto('./#system');
  await frame(page).waitFor();
  await settled(page);
  await page.evaluate(() => {
    const w = window as unknown as { __clicks: number };
    w.__clicks = 0;
    document.addEventListener('click', () => w.__clicks++);
  });
}

const clicks = (page: Page) =>
  page.evaluate(() => (window as unknown as { __clicks: number }).__clicks);

const pressed = (page: Page, name: string, i: number) =>
  expect(control(page, name, i)).toHaveAttribute('aria-pressed', 'true');

/** The hand moves from `a` to `b` in steps. */
async function carry(hand: Hand, a: Point, b: Point, steps = 8): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await hand.move([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
}

/** Waits until the puck's centre is at `p`, within a pixel. */
async function expectPuckAt(page: Page, name: string, p: Point, i = 0): Promise<void> {
  await expect
    .poll(async () => {
      const [x, y] = await centre(puck(page, name, i));
      return Math.max(Math.abs(x - p[0]), Math.abs(y - p[1]));
    })
    .toBeLessThan(1);
}

/** Notes where the puck of `name` is, along it, and how large, at every frame from now on. */
async function watch(page: Page, name: string): Promise<() => Promise<[number, number][]>> {
  await puck(page, name).evaluate((el) => {
    const seen: [number, number][] = [];
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const note = () => {
      const b = el.getBoundingClientRect();
      seen.push([Math.round((b.x + b.width / 2) * 10) / 10, Math.max(b.width, b.height)]);
      requestAnimationFrame(note);
    };
    note();
  });
  return () => page.evaluate(() => (window as unknown as { __seen: [number, number][] }).__seen);
}

const slid = (page: Page) => frame(page).locator('[data-slid], [data-passed]');

for (const kind of ['mouse', 'touch'] as const) {
  const handOf = (page: Page) => (kind === 'mouse' ? mouse(page) : finger(page));

  test(`${kind}: the mode's puck is carried and let go into the nearest mode`, async ({ page }) => {
    await open(page);
    await pressed(page, 'mode', 1);
    const hand = await handOf(page);
    const from = await centre(control(page, 'mode', 1));
    const to = await centre(control(page, 'mode', 0));
    const near: Point = [to[0] + 9, to[1] + 6];
    await hand.down(from);
    await carry(hand, from, near);
    // Under the finger along the pill, on its line across it, larger than its control.
    await expectPuckAt(page, 'mode', [near[0], to[1]]);
    await expect
      .poll(async () => (await puck(page, 'mode').boundingBox())?.height ?? 0)
      .toBeGreaterThan(46);
    // Nothing is chosen yet, and nothing in the row is lit but by the puck.
    await pressed(page, 'mode', 1);
    const inks = await piece(page, 'mode')
      .locator(':scope > [data-control]')
      .evaluateAll((els) => new Set(els.map((el) => getComputedStyle(el).color)).size);
    expect(inks).toBe(1);
    await hand.up();
    await pressed(page, 'mode', 0);
    await settled(page);
    await expectPuckAt(page, 'mode', to);
    await expect(slid(page)).toHaveCount(0);
    expect(await clicks(page)).toBe(1);
    expect(await page.evaluate(() => String(getSelection()))).toBe('');
  });

  test(`${kind}: on the rail it goes among the tools and stops before undo`, async ({ page }) => {
    await open(page);
    await pressed(page, 'rail', 0);
    const hand = await handOf(page);
    const start = await centre(control(page, 'rail', 2));
    const last = await centre(control(page, 'rail', 5));
    const undo = await centre(control(page, 'rail', 6));
    // From a tool that is not the chosen one: the puck comes to the finger.
    await hand.down(start);
    await carry(hand, start, [start[0] + 3, start[1] + 30]);
    await expectPuckAt(page, 'rail', [start[0], start[1] + 30]);
    await carry(hand, [start[0] + 3, start[1] + 30], [undo[0], undo[1] + 80]);
    await expect
      .poll(async () => (await centre(puck(page, 'rail')))[1] - last[1])
      .toBeGreaterThan(3);
    expect((await centre(puck(page, 'rail')))[1] - last[1]).toBeLessThan(9);
    await hand.up();
    await pressed(page, 'rail', 5);
    await settled(page);
    await expectPuckAt(page, 'rail', last);
    // The rail itself stayed at its edge.
    expect(await page.evaluate(() => localStorage.getItem('recto2:rail-dock'))).toBeNull();
    expect(await clicks(page)).toBe(1);
  });

  test(`${kind}: an ink goes among the inks, and the width stays`, async ({ page }) => {
    await open(page);
    await pressed(page, 'flyout', 2);
    const hand = await handOf(page);
    const from = await centre(control(page, 'flyout', 2));
    const last = await centre(control(page, 'flyout', 3));
    const width = await centre(control(page, 'flyout', 5));
    await hand.down(from);
    await carry(hand, from, width);
    await expect.poll(async () => (await centre(puck(page, 'flyout')))[0]).toBeGreaterThan(last[0]);
    expect((await centre(puck(page, 'flyout')))[0] - last[0]).toBeLessThan(9);
    await hand.up();
    await pressed(page, 'flyout', 3);
    await pressed(page, 'flyout', 5);
    await settled(page);
    await expectPuckAt(page, 'flyout', last);
    await expectPuckAt(page, 'flyout', width, 1);
  });

  test(`${kind}: leaving the pill far across lets the puck go back`, async ({ page }) => {
    await open(page);
    const hand = await handOf(page);
    const from = await centre(control(page, 'mode', 1));
    const to = await centre(control(page, 'mode', 0));
    await hand.down(from);
    await carry(hand, from, to);
    await expectPuckAt(page, 'mode', to);
    await carry(hand, to, [to[0], to[1] + 160]);
    await expectPuckAt(page, 'mode', from);
    await hand.up();
    await settled(page);
    await pressed(page, 'mode', 1);
    await expect(slid(page)).toHaveCount(0);
    expect(await clicks(page)).toBe(0);
  });
}

test('Escape lets the puck go back, and the release chooses nothing', async ({ page }) => {
  await open(page);
  const from = await centre(control(page, 'flyout', 2));
  const to = await centre(control(page, 'flyout', 0));
  const hand = mouse(page);
  await hand.down(from);
  await carry(hand, from, to);
  await expectPuckAt(page, 'flyout', to);
  await page.keyboard.press('Escape');
  await expectPuckAt(page, 'flyout', from);
  await hand.move([to[0] + 20, to[1]]);
  await hand.up();
  await settled(page);
  await pressed(page, 'flyout', 2);
  // The key was the slide's: the flyout it would close is still open.
  await expect(control(page, 'rail', 0)).toHaveAttribute('aria-expanded', 'true');
  expect(await clicks(page)).toBe(0);
});

test('a second finger lets the puck go back', async ({ page }) => {
  await open(page);
  const { cdp, ...hand } = await finger(page);
  const from = await centre(control(page, 'mode', 1));
  const to = await centre(control(page, 'mode', 2));
  await hand.down(from);
  await carry(hand, from, to);
  await expectPuckAt(page, 'mode', to);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: to[0], y: to[1], id: 1 },
      { x: 700, y: 600, id: 2 },
    ],
  });
  await expectPuckAt(page, 'mode', from);
  await hand.up();
  await settled(page);
  await pressed(page, 'mode', 1);
});

test('a flick goes one choice on, from where it is let go', async ({ page }) => {
  await open(page);
  const from = await centre(control(page, 'mode', 0));
  const middle = await centre(control(page, 'mode', 1));
  await control(page, 'mode', 0).click();
  await settled(page);
  // Synthetic events, so the speed is the test's and not the machine's: 14 px in 14 ms.
  await piece(page, 'mode').evaluate(
    (el, [x, y]) => {
      const target = el.querySelector('[data-control]') as HTMLElement;
      const at = performance.now();
      const send = (type: string, i: number) => {
        const e = new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          pointerType: 'touch',
          clientX: x + i,
          clientY: y,
        });
        Object.defineProperty(e, 'timeStamp', { value: at + i });
        target.dispatchEvent(e);
      };
      send('pointerdown', 0);
      for (let i = 1; i <= 14; i++) send('pointermove', i);
      send('pointerup', 14);
    },
    [from[0], from[1]] as const,
  );
  await pressed(page, 'mode', 1);
  await settled(page);
  await expectPuckAt(page, 'mode', middle);
});

test('a short press that hardly moves is a tap, and the keys choose as before', async ({
  page,
}) => {
  await open(page);
  const pages = await centre(control(page, 'mode', 2));
  // In one go, so it is surely shorter than a hold: down, a little way, up, and its click.
  const opened = await page.evaluate(
    ([x, y]) => {
      const target = document.elementFromPoint(x, y)?.closest('button');
      // A real press gives it the focus.
      target?.focus();
      const send = (type: string, dx: number) =>
        target?.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            isPrimary: true,
            pointerId: 1,
            pointerType: 'mouse',
            clientX: x - dx,
            clientY: y,
          }),
        );
      send('pointerdown', 0);
      send('pointermove', 3);
      const drops = document.querySelectorAll('[data-slid]').length;
      send('pointerup', 3);
      target?.click();
      return drops;
    },
    [pages[0], pages[1]] as const,
  );
  expect(opened).toBe(0);
  await pressed(page, 'mode', 2);
  await settled(page);
  expect(await clicks(page)).toBe(1);

  await page.keyboard.press('ArrowLeft');
  await expect(control(page, 'mode', 1)).toBeFocused();
  await pressed(page, 'mode', 2);
  await page.keyboard.press('Enter');
  await pressed(page, 'mode', 1);

  await page.touchscreen.tap(...(await centre(control(page, 'rail', 3))));
  await pressed(page, 'rail', 3);
});

test('a tap and a key send the flat fill there, no larger, straight and once', async ({ page }) => {
  await open(page);
  const size = (await puck(page, 'mode').boundingBox())?.width ?? 0;
  const xs = await Promise.all(
    [0, 1, 2].map(async (i) => (await centre(control(page, 'mode', i)))[0]),
  );
  const sent = async (from: number, to: number, send: () => Promise<void>) => {
    const seen = await watch(page, 'mode');
    await send();
    await pressed(page, 'mode', to);
    await settled(page);
    const frames = await seen();
    const ats = frames.map(([at]) => at);
    expect(ats[0]).toBeCloseTo(xs[from] ?? 0, 0);
    expect(ats.at(-1)).toBeCloseTo(xs[to] ?? 0, 0);
    // Never past it, nor back.
    expect(ats).toEqual([...ats].sort((a, b) => (to > from ? a - b : b - a)));
    expect(Math.max(...frames.map(([, w]) => w))).toBeLessThan(size + 0.1);
    await expect(slid(page)).toHaveCount(0);
  };
  await sent(1, 2, () => control(page, 'mode', 2).dispatchEvent('click'));
  await control(page, 'mode', 0).focus();
  await sent(2, 0, () => page.keyboard.press('Enter'));
});

test('the chosen control opens the drop too once it is held, and not before', async ({ page }) => {
  await open(page);
  const chosen = control(page, 'mode', 1);
  const [x, y] = await centre(chosen);
  // In one go, so it is surely shorter than a hold.
  const opened = await chosen.evaluate(
    (el, [clientX, clientY]) => {
      const init = { bubbles: true, isPrimary: true, pointerId: 1, clientX, clientY };
      el.dispatchEvent(new PointerEvent('pointerdown', init));
      const drops = document.querySelectorAll('[data-slid]').length;
      el.dispatchEvent(new PointerEvent('pointerup', init));
      return drops;
    },
    [x, y] as const,
  );
  expect(opened).toBe(0);
  const hand = mouse(page);
  await hand.down([x, y]);
  await expect(piece(page, 'mode').locator(':scope > canvas')).toBeVisible();
  await expect
    .poll(async () => (await puck(page, 'mode').boundingBox())?.height ?? 0)
    .toBeGreaterThan(46);
  await hand.up();
  await settled(page);
  await pressed(page, 'mode', 1);
  await expect(slid(page)).toHaveCount(0);
});

test('held on another choice the drop opens there, the pill keeps still, and letting go chooses', async ({
  page,
}) => {
  await open(page);
  const shape = () =>
    page.evaluate(
      () =>
        document
          .querySelector<HTMLElement & { inspect?: { shapes(): Record<string, unknown> } }>(
            '[data-stage="frame"]',
          )
          ?.inspect?.shapes().mode,
    );
  const before = await shape();
  const to = await centre(control(page, 'mode', 2));
  const hand = mouse(page);
  await hand.down(to);
  await expect(piece(page, 'mode').locator(':scope > canvas')).toBeVisible();
  await expectPuckAt(page, 'mode', to);
  await settled(page);
  // Only the drop is larger than the pill is thick; nothing is chosen yet.
  const pill = await piece(page, 'mode').boundingBox();
  const drop = await puck(page, 'mode').boundingBox();
  expect(drop?.height ?? 0).toBeGreaterThan((pill?.height ?? 0) + 4);
  expect(await shape()).toEqual(before);
  await pressed(page, 'mode', 1);
  await hand.up();
  await pressed(page, 'mode', 2);
  await settled(page);
  await expect(slid(page)).toHaveCount(0);
  await expect(piece(page, 'mode').locator(':scope > canvas')).toHaveCount(0);
  expect(await clicks(page)).toBe(1);
});

test('the rail still moves: pulled off its edge by a tool, or along it by undo', async ({
  page,
}) => {
  await open(page);
  const box = await frame(page).boundingBox();
  if (!box) throw new Error('no stage');
  const hand = mouse(page);
  const tool = await centre(control(page, 'rail', 3));
  await hand.down(tool);
  await carry(hand, tool, [box.x + box.width - 40, tool[1]]);
  await hand.up();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('recto2:rail-dock')))
    .toBe('right');
  await settled(page);
  await pressed(page, 'rail', 0);
  const undo = await centre(control(page, 'rail', 6));
  const bottom: Point = [box.x + box.width / 2, box.y + box.height - 30];
  await hand.down(undo);
  await carry(hand, undo, bottom);
  await hand.up();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('recto2:rail-dock')))
    .toBe('bottom');
  // Lying down, its puck slides along the other axis.
  await settled(page);
  const from = await centre(control(page, 'rail', 0));
  const to = await centre(control(page, 'rail', 4));
  await hand.down(from);
  await carry(hand, from, to);
  await expectPuckAt(page, 'rail', to);
  await hand.up();
  await pressed(page, 'rail', 4);
});

test('under reduced motion the puck follows and lands at once, with no swelling', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const from = await centre(control(page, 'mode', 1));
  const to = await centre(control(page, 'mode', 0));
  const size = (await puck(page, 'mode').boundingBox())?.width ?? 0;
  const hand = mouse(page);
  await hand.down(from);
  await carry(hand, from, [to[0] + 15, to[1]]);
  await expectPuckAt(page, 'mode', [to[0] + 15, to[1]]);
  expect((await puck(page, 'mode').boundingBox())?.width).toBeCloseTo(size, 1);
  await hand.up();
  await pressed(page, 'mode', 0);
  await expectPuckAt(page, 'mode', to);
  await expect(slid(page)).toHaveCount(0);
  // A tap: from one place to the other, and nowhere between.
  const seen = await watch(page, 'mode');
  await control(page, 'mode', 1).click();
  await expect.poll(async () => (await seen()).at(-1)?.[0]).toBeCloseTo(from[0], 0);
  expect(new Set((await seen()).map(([at]) => at)).size).toBe(2);
});
