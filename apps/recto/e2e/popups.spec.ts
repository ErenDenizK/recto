/**
 * How the popups and controls answer the hand (DSN-123), against the built app: the more menu,
 * the sign card, tooltips and find come in over the tokens' `--pop-in` and go over `--pop-out`,
 * each staying on screen until its way out has ended, and under reduced motion only a short fade
 * is left; a press looks different from a hover; the rail's selection is never empty while it
 * moves from one tool to the next; in the menu one row is lit at a time and the keys' ring stays
 * inside its edge; the pages bar keeps its last count while it leaves.
 *
 * Nothing here waits for time. Ways in and out are read from the popup's own animations, caught
 * the moment it mounts or starts to leave, and from when it leaves the document; the rail is read
 * frame by frame against the time between frames, so a loaded machine paints fewer frames of the
 * same motion, not a different one.
 */
import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

/** tokens.css: `--pop-in`, `--pop-out`, and `--pop-in` under reduced motion, ms. */
const POP = { in: 160, out: 120, inReduced: 120 } as const;

interface Stop {
  readonly offset: number;
  readonly opacity?: string | undefined;
  readonly transform?: string | undefined;
}
interface Way {
  readonly at: number;
  readonly animations: { readonly duration: number; readonly keyframes: Stop[] }[];
  /** When its animations had all finished (or were cancelled). */
  done?: number;
}
interface Popup {
  readonly name: string;
  readonly enter: Way;
  exit?: Way;
  removed?: number;
}

/**
 * Watches the popups named by `selectors` from the start: each one's animations the moment it is
 * added and the moment it starts to leave (Base UI's `data-ending-style`, the card's
 * `data-leaving`), when those have ended, and when it leaves the document. `Element.animate`
 * calls (find's way out) are kept too, by the `data-piece` of their element.
 */
async function watchPopups(page: Page, selectors: Record<string, string>): Promise<void> {
  await page.addInitScript((selectors) => {
    const w = window as unknown as {
      __popups: Popup[];
      __animate: { piece: string; at: number; way: Way }[];
    };
    w.__popups = [];
    w.__animate = [];
    const byElement = new Map<Element, Popup>();
    const way = (el: Element, animations = el.getAnimations()): Way => {
      const record: Way = {
        at: performance.now(),
        animations: animations.map((a) => ({
          duration: Number(a.effect?.getComputedTiming().duration ?? 0),
          keyframes: ((a.effect as KeyframeEffect | null)?.getKeyframes() ?? []).map((k) => ({
            offset: k.computedOffset,
            opacity: k.opacity === undefined ? undefined : String(k.opacity),
            transform: k.transform === undefined ? undefined : String(k.transform),
          })),
        })),
      };
      void Promise.allSettled(animations.map((a) => a.finished)).then(() => {
        record.done = performance.now();
      });
      return record;
    };
    const added = (el: Element) => {
      for (const [name, selector] of Object.entries(selectors)) {
        const found = [...(el.matches(selector) ? [el] : []), ...el.querySelectorAll(selector)];
        for (const node of found) {
          if (byElement.has(node)) continue;
          const popup: Popup = { name, enter: way(node) };
          byElement.set(node, popup);
          w.__popups.push(popup);
        }
      }
    };
    const leaving = (el: Element) => {
      const popup = byElement.get(el);
      if (popup && !popup.exit) popup.exit = way(el);
    };
    const removed = (el: Element) => {
      for (const [node, popup] of byElement) {
        if (popup.removed === undefined && (node === el || el.contains(node)) && !node.isConnected)
          popup.removed = performance.now();
      }
    };
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'attributes' && r.target instanceof Element) {
          if (r.target.hasAttribute(r.attributeName ?? '')) leaving(r.target);
          continue;
        }
        for (const n of r.addedNodes) if (n instanceof Element) added(n);
        for (const n of r.removedNodes) if (n instanceof Element) removed(n);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-ending-style', 'data-leaving'],
    });
    const { animate } = Element.prototype as { animate: Element['animate'] };
    Element.prototype.animate = function (this: Element, ...args) {
      const animation = animate.apply(this, args);
      w.__animate.push({
        piece: this.getAttribute('data-piece') ?? '',
        at: performance.now(),
        way: way(this, [animation]),
      });
      return animation;
    };
  }, selectors);
}

const popups = (page: Page) =>
  page.evaluate(() => (window as unknown as { __popups: Popup[] }).__popups);

/** The one way in or out of `way`: one animation of `duration` ms from or to opacity 0. */
function expectWay(way: Way | undefined, duration: number, edge: 'from' | 'to'): Stop {
  expect(way, 'the way was seen').toBeTruthy();
  const animations = way?.animations ?? [];
  expect(animations.map((a) => a.duration)).toEqual([duration]);
  const frames = animations[0]?.keyframes ?? [];
  const end = edge === 'from' ? frames.find((k) => k.offset === 0) : frames.at(-1);
  expect(end?.opacity).toBe('0');
  return end ?? { offset: 0 };
}

async function openSample(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(page.locator('[data-reader-viewport] canvas').first()).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

/** Nothing moves: the glass at rest and no animation running. */
async function still(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return el?.inspect?.settled() === true && document.getAnimations().length === 0;
  });
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const menu = (page: Page) => page.locator('[data-piece="menu"]');

test('the more menu comes in and goes on the popups’ way, shown until it has gone', async ({
  page,
}) => {
  await watchPopups(page, { menu: '[data-piece="menu"]' });
  await openSample(page);
  await button(page, 'More').click();
  await expect(menu(page)).toBeVisible();
  // Its content fades from the frame it mounts: no wait, no second driver on its opacity.
  await expect(menu(page)).toHaveCSS('opacity', '1');
  expect(await menu(page).evaluate((el) => el.style.opacity)).toBe('');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(async () => (await popups(page))[0]?.removed).toBeDefined();

  const [seen] = await popups(page);
  // The glass grows its body: the content only fades.
  expect(expectWay(seen?.enter, POP.in, 'from').transform).toBe('scale(1)');
  expectWay(seen?.exit, POP.out, 'to');
  expect(seen?.exit?.done, 'its way out ends').toBeDefined();
  expect(seen?.removed ?? 0).toBeGreaterThanOrEqual(seen?.exit?.done ?? Infinity);
});

test('the more menu opens as one object: readable by its fade’s end, no label cut by the glass', async ({
  page,
}) => {
  await openSample(page);
  await still(page);
  // Each frame from the click: the menu's glass as drawn, the piece it opens from, the content's
  // opacity and the clock of its fade, and each row label's box.
  await page.evaluate(() => {
    interface Frame {
      clock: number | null;
      opacity: number;
      glass: { l: number; t: number; r: number; b: number } | null;
      piece: number;
      labels: { l: number; t: number; r: number; b: number }[];
      scale: number;
    }
    const w = window as unknown as { __menu: Frame[]; __on: boolean };
    w.__menu = [];
    w.__on = true;
    const stage = document.querySelector<
      HTMLElement & {
        inspect?: { shapes(): Record<string, { cx: number; cy: number; hw: number; hh: number }> };
      }
    >('[data-stage="app"]');
    // Read once the frame is painted: the stage draws in a frame callback after this one, and a
    // read before it would pair this frame's fade with the last frame's glass.
    const painted = new MessageChannel();
    painted.port1.onmessage = () => {
      const popup = document.querySelector<HTMLElement>('[data-piece="menu"]');
      const s = stage?.inspect?.shapes().menu;
      if (popup) {
        const timing = popup.getAnimations()[0]?.effect?.getComputedTiming();
        const r = popup.getBoundingClientRect();
        w.__menu.push({
          clock:
            timing?.localTime === null || timing?.localTime === undefined
              ? null
              : Number(timing.localTime),
          opacity: Number(getComputedStyle(popup).opacity),
          glass: s ? { l: s.cx - s.hw, t: s.cy - s.hh, r: s.cx + s.hw, b: s.cy + s.hh } : null,
          piece:
            document.querySelector('[data-piece="cluster"]')?.getBoundingClientRect().bottom ?? 0,
          labels: [...popup.querySelectorAll('[data-row] > span')].map((el) => {
            const b = el.getBoundingClientRect();
            return { l: b.left, t: b.top, r: b.right, b: b.bottom };
          }),
          scale: r.width / popup.offsetWidth,
        });
      }
      if (w.__on) requestAnimationFrame(frame);
    };
    const frame = () => painted.port2.postMessage(null);
    requestAnimationFrame(frame);
  });
  await button(page, 'More').click();
  await expect(menu(page)).toHaveCSS('opacity', '1');
  await still(page);
  const frames = await page.evaluate(() => {
    const w = window as unknown as {
      __menu: {
        clock: number | null;
        opacity: number;
        glass: { l: number; t: number; r: number; b: number } | null;
        piece: number;
        labels: { l: number; t: number; r: number; b: number }[];
        scale: number;
      }[];
      __on: boolean;
    };
    w.__on = false;
    return w.__menu;
  });
  expect(frames.filter((f) => f.glass).length).toBeGreaterThan(2);
  for (const f of frames) {
    const at = `frame at ${f.clock === null ? 'no clock' : `${Math.round(f.clock)} ms`}`;
    if (!f.glass) continue;
    // Glass out of its piece carries content.
    if (f.glass.b > f.piece + 1) expect(f.opacity, `${at}: content`).toBeGreaterThan(0);
    // Each label lies within the glass: the glass never cuts one.
    for (const l of f.labels) {
      expect(l.l, `${at}: label left`).toBeGreaterThanOrEqual(f.glass.l - 1);
      expect(l.r, `${at}: label right`).toBeLessThanOrEqual(f.glass.r + 1);
      expect(l.b, `${at}: label bottom`).toBeLessThanOrEqual(f.glass.b + 1);
    }
    // Once its fade has run (`--pop-in`), it is readable: opaque and near its size.
    if (f.clock === null || f.clock >= POP.in) {
      expect(f.opacity, `${at}: opacity`).toBe(1);
      expect(f.scale, `${at}: scale`).toBeGreaterThan(0.9);
    }
  }
});

test('focus a closing menu gives back to its control shows no tooltip; a key that moves focus does', async ({
  page,
}) => {
  await openSample(page);
  // Every tooltip that comes, from here on.
  await page.evaluate(() => {
    const w = window as unknown as { __tips: string[] };
    w.__tips = [];
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes)
          if (n instanceof Element && n.querySelector('[data-tip]'))
            w.__tips.push(n.textContent ?? '');
    }).observe(document.body, { subtree: true, childList: true });
  });
  const tips = () => page.evaluate(() => (window as unknown as { __tips: string[] }).__tips);
  await button(page, 'More').click();
  await expect(menu(page)).toHaveCSS('opacity', '1');
  // The pointer goes away, so only focus could bring a tooltip.
  await page.mouse.move(700, 600);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
  await expect(button(page, 'More')).toBeFocused();
  // Focus is back and two frames have run: a tooltip on focus opens in the focus's own task.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  expect(await tips()).toEqual([]);
  // An arrow moves focus along the piece: that focus shows its label.
  await page.keyboard.press('ArrowLeft');
  await expect(button(page, 'Find')).toBeFocused();
  await expect(page.locator('[data-tip]')).toHaveText('Find');
});

test('the sign card grows in and out, on screen until it has gone', async ({ page }) => {
  await watchPopups(page, { card: '[data-sign-card]' });
  await openSample(page);
  await button(page, 'Edit').click();
  await page.locator('[data-piece="rail"] [data-tool="sign"]').click();
  const card = page.locator('[data-sign-card]');
  await expect(card).toHaveCSS('opacity', '1');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect.poll(async () => (await popups(page))[0]?.removed).toBeDefined();

  const [seen] = await popups(page);
  expect(expectWay(seen?.enter, POP.in, 'from').transform).toBe('scale(0.96)');
  expect(expectWay(seen?.exit, POP.out, 'to').transform).toBe('scale(0.96)');
  expect(seen?.removed ?? 0).toBeGreaterThanOrEqual(seen?.exit?.done ?? Infinity);
});

for (const reduced of [false, true]) {
  test(`a tooltip comes and goes on the popups’ way${reduced ? ', a short fade under reduced motion' : ''}`, async ({
    page,
  }) => {
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    await watchPopups(page, { tip: '[data-tip]' });
    await openSample(page);
    await button(page, 'Find').hover();
    const tip = page.locator('[data-tip]');
    await expect(tip).toHaveText('Find');
    await page.mouse.move(700, 600);
    await expect(tip).toHaveCount(0);
    await expect.poll(async () => (await popups(page))[0]?.removed).toBeDefined();

    const [seen] = await popups(page);
    const from = expectWay(seen?.enter, reduced ? POP.inReduced : POP.in, 'from');
    expect(from.transform).toBe(reduced ? 'scale(1)' : 'scale(0.96)');
    expectWay(seen?.exit, POP.out, 'to');
    expect(seen?.removed ?? 0).toBeGreaterThanOrEqual(seen?.exit?.done ?? Infinity);
  });
}

test('find fades out before its piece shrinks back', async ({ page }) => {
  await watchPopups(page, { field: '[data-find-field]' });
  await openSample(page);
  await button(page, 'Find').click();
  await expect(page.locator('[data-find-field]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-find-field]')).toHaveCount(0);
  await expect.poll(async () => (await popups(page))[0]?.removed).toBeDefined();

  const [field] = await popups(page);
  const outs = await page.evaluate(() =>
    (window as unknown as { __animate: { piece: string; way: Way }[] }).__animate.filter(
      (a) => a.piece === 'cluster',
    ),
  );
  expect(outs).toHaveLength(1);
  const out = outs[0]?.way;
  expectWay(out, POP.out, 'to');
  expect(out?.done, 'its way out ends').toBeDefined();
  expect(field?.removed ?? 0).toBeGreaterThanOrEqual(out?.done ?? Infinity);
});

test('a press looks different from a hover, on a rail tool, a capsule and a menu row', async ({
  page,
}) => {
  await openSample(page);
  await button(page, 'Edit').click();
  await still(page);
  const background = (selector: string) =>
    page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
  const states = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`${selector} has no box`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(() => background(selector)).not.toBe('rgba(0, 0, 0, 0)');
    const hover = await background(selector);
    await page.mouse.down();
    await expect.poll(() => background(selector)).not.toBe(hover);
    const pressed = await background(selector);
    await page.mouse.move(5, 450);
    await page.mouse.up();
    return { hover, pressed };
  };
  for (const selector of [
    '[data-piece="rail"] [data-tool="pen"]',
    '[data-piece="pill"] button[data-cap]',
  ]) {
    const { hover, pressed } = await states(selector);
    expect(pressed, selector).not.toBe('rgba(0, 0, 0, 0)');
    expect(pressed, selector).not.toBe(hover);
  }
  await button(page, 'More').click();
  await still(page);
  const { hover, pressed } = await states('[data-piece="menu"] [data-row] >> nth=0');
  expect(pressed).not.toBe(hover);
});

test('the rail’s selection is never empty while it moves to the next tool', async ({ page }) => {
  await openSample(page);
  await button(page, 'Edit').click();
  await expect(page.locator('[data-piece="rail"] [data-tool="text"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await still(page);
  await page.evaluate(() => {
    interface Frame {
      t: number;
      fill: boolean;
      lit: number | null;
      drop: string | null;
    }
    const w = window as unknown as { __frames: Frame[]; __on: boolean };
    w.__frames = [];
    w.__on = true;
    const rail = document.querySelector('[data-piece="rail"]') as HTMLElement;
    const rgb = (c: string) => {
      const probe = document.createElement('span');
      probe.style.color = c;
      rail.append(probe);
      const v =
        getComputedStyle(probe)
          .color.match(/[\d.]+/g)
          ?.slice(0, 3)
          .map(Number) ?? [];
      probe.remove();
      return v;
    };
    const ink = rgb('var(--ink)');
    const lit = rgb('var(--puck-ink)');
    /** How far a colour is from the ink towards the selection's ink, 0 to 1. */
    const shade = (c: number[]) => {
      let dot = 0;
      let len = 0;
      for (let i = 0; i < 3; i++) {
        const d = (lit[i] ?? 0) - (ink[i] ?? 0);
        dot += ((c[i] ?? 0) - (ink[i] ?? 0)) * d;
        len += d * d;
      }
      return dot / len;
    };
    /** The drop as painted: whether it is whole in its middle, and how far it is off the puck. */
    const dropAt = (x: number, y: number) => {
      const canvas = rail.querySelector<HTMLCanvasElement>(':scope > canvas');
      if (!canvas) return null;
      const r = canvas.getBoundingClientRect();
      const k = canvas.width / Math.max(r.width, 1);
      const alpha = canvas
        .getContext('2d')
        ?.getImageData(Math.round((x - r.x) * k), Math.round((y - r.y) * k), 1, 1).data[3];
      return alpha === 255 && getComputedStyle(canvas).visibility === 'visible' ? 'whole' : 'empty';
    };
    // Read once a frame's callbacks have all run, before it is painted: what the frame shows.
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;height:1px';
    document.body.append(probe);
    new ResizeObserver(() => read(performance.now())).observe(probe);
    const read = (t: number) => {
      const puck = rail.querySelector(':scope > [data-puck]') as HTMLElement;
      const p = puck.getBoundingClientRect();
      const disc = p.y + p.height / 2;
      const under = [...rail.querySelectorAll<HTMLElement>('[data-control]')].find((c) => {
        const r = c.getBoundingClientRect();
        return disc >= r.top && disc <= r.bottom;
      });
      const colour = under
        ? getComputedStyle(under)
            .color.match(/[\d.]+/g)
            ?.map(Number)
        : null;
      w.__frames.push({
        t,
        fill: getComputedStyle(puck).backgroundColor !== 'rgba(0, 0, 0, 0)',
        lit: colour ? shade(colour) : null,
        drop: dropAt(p.x + p.width / 2, disc),
      });
    };
    const frame = () => {
      probe.style.width = probe.style.width === '1px' ? '2px' : '1px';
      if (w.__on) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
  await expect(page.locator('[data-piece="rail"] [data-tool="pen"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await still(page);
  const frames = await page.evaluate(() => {
    const w = window as unknown as {
      __frames: { t: number; fill: boolean; lit: number | null; drop: string | null }[];
      __on: boolean;
    };
    w.__on = false;
    return w.__frames;
  });
  expect(frames.length).toBeGreaterThan(4);
  // In every frame either the drop is there, whole, or the fill is, under a lit control (DSN-143);
  // and the drop was seen on its way.
  const lost = frames.filter(
    (f) => f.drop !== 'whole' && !(f.drop === null && f.fill && (f.lit ?? 0) >= 0.5),
  );
  expect(lost).toEqual([]);
  expect(frames.some((f) => f.drop === 'whole')).toBe(true);
  expect(frames.at(-1)?.drop).toBe(null);
});

test('one menu row is lit at a time; the keys’ ring stays inside the menu', async ({ page }) => {
  await openSample(page);
  await button(page, 'More').click();
  await expect(menu(page)).toHaveCSS('opacity', '1');
  await still(page);
  const rows = menu(page).locator('[data-row]');
  const second = await rows.nth(1).boundingBox();
  if (!second) throw new Error('no row');
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  await expect(rows.nth(1)).toHaveAttribute('data-highlighted', '');
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(2)).toBeFocused();
  const lit = await rows.evaluateAll(
    (els) => els.filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)').length,
  );
  expect(lit).toBe(1);
  // The ring's outer edge (outline width past its offset) at least 1 px inside the menu's.
  const room = await rows.nth(2).evaluate((el) => {
    const s = getComputedStyle(el);
    const out = Number.parseFloat(s.outlineOffset) + Number.parseFloat(s.outlineWidth);
    const r = el.getBoundingClientRect();
    const m = (el.closest('[data-piece="menu"]') as HTMLElement).getBoundingClientRect();
    return Math.min(r.left - out - m.left, m.right - (r.right + out));
  });
  expect(room).toBeGreaterThanOrEqual(1);
});

test('the pages bar keeps its last count while it leaves', async ({ page }) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await page.locator('[role="option"][aria-posinset="3"]').click();
  const bar = page.locator('[data-piece="pages-bar"]');
  await expect(bar).toContainText('1 selected');
  await still(page);
  await page.evaluate(() => {
    const w = window as unknown as { __said: string[]; __on: boolean };
    w.__said = [];
    w.__on = true;
    const frame = () => {
      w.__said.push(
        document.querySelector('[data-piece="pages-bar"] [data-cap]')?.textContent ?? '',
      );
      if (w.__on) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await button(page, 'Delete').click();
  await expect(page.locator('[role="option"][aria-selected="true"]')).toHaveCount(0);
  await still(page);
  const said = await page.evaluate(() => {
    const w = window as unknown as { __said: string[]; __on: boolean };
    w.__on = false;
    return w.__said;
  });
  expect(said.length).toBeGreaterThan(2);
  expect(said.filter((s) => s !== '1 selected')).toEqual([]);
});
