/**
 * The modes' motion (DSN-119, DSN-132), against the built app, sampled frame by frame: the tool rail
 * slides in from beyond its edge and back out the way it came, the bottom band's pill rises with
 * it, and the glass is on each piece in every frame; reading to the pages mode carries every page
 * from its place in the column to its cell, and back, with no jump, turned back half way too; the
 * pages above cross the screen's edge as the ones below do;
 * only pages in view fly, on a 500-page file too, where the frame times of the change are
 * measured; no scroll bar takes room or shows, while the wheel and the keys still scroll; under
 * reduced motion nothing travels.
 *
 * Every claim on a motion is read against the time between frames, never against the count of
 * frames, so a loaded machine paints fewer frames of the same motion, not a different one; one
 * case gives every frame 200 ms and checks that it does.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { drawsGlass, NO_WEBGL } from './webgl';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

/** The dock's spring (ω 10.8). */
const OMEGA = { dock: 10.8 } as const;
/** A page's flight: a critically damped spring of 0.45 s that ends exactly at 10/ω. */
const FLIGHT = (2 * Math.PI) / 0.45;

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const grid = (page: Page) => page.locator('[data-pages-grid]');

async function start(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
}

async function openSample(page: Page): Promise<void> {
  await start(page);
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(viewport(page).locator('canvas').first()).toHaveAttribute('data-state', 'rendered', {
    timeout: 30_000,
  });
}

/** Waits until nothing moves: the glass at rest, no animation running, no page in flight. */
async function still(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return (
      el?.inspect?.settled() === true &&
      document.getAnimations().length === 0 &&
      document.querySelector('[data-flying], [data-leaving]') === null
    );
  });
}

/** Drops a file on the window, as a drag from the desktop would. */
async function drop(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const array = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([array], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64') },
  );
}

/** A plain PDF of `count` A4 pages, each with its number large and a few lines of text. */
function manyPages(count: number): Buffer {
  const objects: string[] = [];
  const kids: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < count; i++) {
    const pageId = 4 + 2 * i;
    kids.push(`${pageId} 0 R`);
    const lines = Array.from(
      { length: 12 },
      (_, l) => `0 -28 Td (Line ${l + 1} of page ${i + 1}) Tj`,
    );
    const content = `BT /F1 120 Tf 72 640 Td (${i + 1}) Tj /F1 16 Tf 0 -60 Td ${lines.join(' ')} ET`;
    objects[pageId] =
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ' +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  }
  objects[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${count} >>`;
  let pdf = '%PDF-1.7\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++)
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

interface Sample {
  readonly t: number;
  /** Glass shapes as drawn in the frame, by piece name. */
  readonly shapes: Record<string, { cx: number; cy: number; hw: number; hh: number }>;
  /** DOM boxes (centre and size) of the pieces and copies asked for. */
  readonly boxes: Record<string, Box | null>;
}

interface Box {
  readonly cx: number;
  readonly cy: number;
  readonly w: number;
  readonly h: number;
  /**
   * The element's own Web Animation in this frame, if it has one: seconds past its delay
   * (negative while it waits) and its active seconds.
   */
  readonly clock: { readonly at: number; readonly span: number } | null;
}

/**
 * Starts sampling every frame on the page: the glass shapes drawn and the boxes of `selectors`
 * (name → CSS selector), until `stop()` is awaited on the returned handle.
 */
/** What the stage tells a test (design/pieces/stage.tsx), as far as these tests read it. */
interface StageInspect {
  shapes(): Sample['shapes'];
  optical: number;
  shadow: { y: number; blur: number; spread: number };
}

async function sampleFrames(page: Page, selectors: Record<string, string>): Promise<void> {
  await page.evaluate((selectors) => {
    const stage = document.querySelector<
      HTMLElement & { inspect?: { shapes(): Sample['shapes'] } }
    >('[data-stage="app"]');
    const w = window as unknown as { __samples: Sample[]; __sampling: boolean };
    w.__samples = [];
    w.__sampling = true;
    const frame = (t: number) => {
      const boxes: Sample['boxes'] = {};
      for (const [name, selector] of Object.entries(selectors)) {
        const el = document.querySelector(selector);
        const r = el?.getBoundingClientRect();
        const timing = el?.getAnimations()[0]?.effect?.getComputedTiming();
        const delay = timing?.delay ?? 0;
        const clock =
          timing?.localTime === null || timing?.localTime === undefined
            ? null
            : {
                at: (Number(timing.localTime) - delay) / 1000,
                span: Number(timing.activeDuration) / 1000,
              };
        boxes[name] = r
          ? { cx: r.x + r.width / 2, cy: r.y + r.height / 2, w: r.width, h: r.height, clock }
          : null;
      }
      w.__samples.push({ t, shapes: stage?.inspect?.shapes() ?? {}, boxes });
      if (w.__sampling) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, selectors);
}

async function stopSampling(page: Page): Promise<Sample[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __samples: Sample[]; __sampling: boolean };
    w.__sampling = false;
    return w.__samples;
  });
}

/**
 * The track of one value over the samples where it is defined: it must move by many frames and
 * never by more than a spring of `omega` starting `distance` away can carry it between two
 * samples. Its speed is at most ω·distance; a sample may be read before or after the frame
 * loop's step in its frame, so the time is one frame longer: the frame before, as long as it
 * really was (a slow runner's frames are longer than 1/60 s, and the step taken in a long frame
 * may be read in a short one). A jump from nothing to the whole distance is several times this.
 */
function expectContinuous(
  track: readonly { t: number; v: number }[],
  omega: number,
  distance: number,
): void {
  expect(track.length).toBeGreaterThan(2);
  const moving = new Set(track.map((p) => Math.round(p.v))).size;
  expect(moving).toBeGreaterThanOrEqual(4);
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1];
    const b = track[i];
    if (!a || !b) continue;
    const before = track[i - 2];
    const dt = (b.t - a.t + Math.max(before ? a.t - before.t : 0, 1000 / 60)) / 1000;
    const at = `step at ${Math.round(b.t - (track[0]?.t ?? 0))} ms`;
    expect(Math.abs(b.v - a.v), at).toBeLessThanOrEqual(omega * distance * dt + 1);
  }
}

/**
 * A page's flight read against its own clock: in every frame the page is where the flight's
 * spring puts it at the animation's time, from `start` to `end`, so a loaded machine that paints
 * fewer frames still sees the same motion and no jump. Once its animation is over it holds `end`.
 */
function expectOnSpring(flight: readonly Box[], key: 'cx' | 'w', start: number, end: number): void {
  const left = (t: number) => (1 + FLIGHT * t) * Math.exp(-FLIGHT * t);
  const rest = left(10 / FLIGHT);
  let timed = 0;
  for (const box of flight) {
    const at = box.clock === null ? undefined : Math.min(Math.max(box.clock.at, 0), 10 / FLIGHT);
    if (at !== undefined) timed += 1;
    const share = at === undefined ? 0 : (left(at) - rest) / (1 - rest);
    expect(
      Math.abs(box[key] - (end + (start - end) * share)),
      `${key} at ${at === undefined ? 'no clock' : `${Math.round(at * 1000)} ms`}`,
    ).toBeLessThanOrEqual(2);
  }
  expect(timed).toBeGreaterThan(0);
}

/** A box by its corner and size, in CSS px. */
interface Area {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** A frame as the screen showed it, with the boxes of the leaving copies around it. */
interface ScreenFrame {
  /** Milliseconds after the first frame. */
  readonly t: number;
  readonly png: string;
  /** Each copy's box in view in the animation frames before and after this one, if in both. */
  readonly boxes: Record<string, Area | undefined>;
}

/**
 * The frames the screen shows while `act` runs (the compositor's own, not screenshots taken
 * later), each with the boxes of the copies leaving by `names` that it must show.
 */
async function screenFrames(
  page: Page,
  names: readonly string[],
  act: () => Promise<void>,
): Promise<ScreenFrame[]> {
  await page.evaluate((names) => {
    const w = window as unknown as { __steps: { t: number; rects: Record<string, Area> }[] };
    w.__steps = [];
    const frame = () => {
      const rects: Record<string, Area> = {};
      for (const name of names) {
        const r = document.querySelector(`[data-leaving="${name}"]`)?.getBoundingClientRect();
        if (r) rects[name] = { x: r.x, y: r.y, w: r.width, h: r.height };
      }
      w.__steps.push({ t: performance.timeOrigin + performance.now(), rects });
      if (w.__steps.length < 600) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, names);
  const cdp = await page.context().newCDPSession(page);
  const shown: { t: number; png: string }[] = [];
  cdp.on('Page.screencastFrame', (f) => {
    shown.push({ t: (f.metadata.timestamp ?? 0) * 1000, png: f.data });
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
  });
  await cdp.send('Page.startScreencast', { format: 'png' });
  await act();
  await page.waitForTimeout(300);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  const steps = await page.evaluate(() => {
    const w = window as unknown as {
      __steps: {
        t: number;
        rects: Record<string, Area>;
      }[];
    };
    const steps = w.__steps;
    w.__steps = [];
    return steps;
  });
  const view = page.viewportSize() ?? { width: 0, height: 0 };
  const t0 = shown[0]?.t ?? 0;
  return shown.map(({ t, png }) => {
    const before = steps.filter((s) => s.t <= t).at(-1);
    const after = steps.find((s) => s.t > t);
    const boxes: ScreenFrame['boxes'] = {};
    for (const name of names) {
      const a = before?.rects[name];
      const b = after?.rects[name];
      if (!a || !b) continue;
      // Both boxes, and the screen.
      const x = Math.max(a.x, b.x, 0);
      const y = Math.max(a.y, b.y, 0);
      const r = Math.min(a.x + a.w, b.x + b.w, view.width);
      const bottom = Math.min(a.y + a.h, b.y + b.h, view.height);
      if (r > x && bottom > y) boxes[name] = { x, y, w: r - x, h: bottom - y };
    }
    return { t: Math.round(t - t0), png, boxes };
  });
}

/** The mean difference (0–255) of two frames over a box, read in the page. */
async function difference(page: Page, a: string, b: string, box: Area): Promise<number> {
  return page.evaluate(
    async ({ a, b, box }) => {
      const read = async (data: string) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const k = bitmap.width / window.innerWidth;
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const g = canvas.getContext('2d');
        if (!g) throw new Error('no 2d');
        g.drawImage(bitmap, 0, 0);
        const w = Math.max(1, Math.floor(box.w * k));
        const h = Math.max(1, Math.floor(box.h * k));
        return g.getImageData(Math.ceil(box.x * k), Math.ceil(box.y * k), w, h).data;
      };
      const [x, y] = [await read(a), await read(b)];
      let sum = 0;
      for (let i = 0; i < x.length; i += 4) {
        for (let c = 0; c < 3; c++) sum += Math.abs((x[i + c] ?? 0) - (y[i + c] ?? 0));
      }
      return sum / ((x.length / 4) * 3);
    },
    { a, b, box },
  );
}

test('the rail slides in from its edge and back out, the glass on it in every frame', async ({
  page,
}) => {
  await openSample(page);
  // The edit mode's code is loaded once, so the frames show the motion, not the load.
  await button(page, 'Edit').click();
  await expect(page.locator('[data-piece="rail"]')).toBeVisible();
  // The pen has a bottom-band pill, which comes back with the mode (DSN-124: edit text has none
  // until refused text is pressed).
  await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
  await expect(page.locator('[data-piece="mark"]')).toBeVisible();
  await button(page, 'Read').click();
  await still(page);

  await sampleFrames(page, { rail: '[data-piece="rail"]', leaving: '[data-leaving="rail"]' });
  await button(page, 'Edit').click();
  await still(page);
  const entering = await stopSampling(page);

  const rest = entering.at(-1)?.boxes.rail;
  expect(rest).toBeTruthy();
  if (!rest) return;
  // Its glass and its element agree in every frame it is drawn: no frame of glass off its piece.
  const drawn = entering.filter((s) => s.shapes.rail && s.boxes.rail);
  for (const s of drawn) {
    expect(Math.abs((s.shapes.rail?.cx ?? 0) - (s.boxes.rail?.cx ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((s.shapes.rail?.cy ?? 0) - (s.boxes.rail?.cy ?? 0))).toBeLessThanOrEqual(1);
  }
  // It comes from beyond the left edge: first drawn crossing it (its glass shows once its icons
  // do, DSN-129), never at full size in place from nothing.
  const first = drawn[0]?.shapes.rail;
  expect((first?.cx ?? 0) - (first?.hw ?? 0)).toBeLessThan(0);
  const track = drawn.map((s) => ({ t: s.t, v: s.shapes.rail?.cx ?? 0 }));
  // Its way began with all of it beyond the edge, however late the first frame drawn came.
  expectContinuous(track, OMEGA.dock, rest.cx + (first?.hw ?? 0));

  // The bottom band's pill rises from below the stage with it, never blinking in.
  const band = Object.keys(entering.at(-1)?.shapes ?? {}).find(
    (name) => !(name in (entering[0]?.shapes ?? {})) && name !== 'rail',
  );
  expect(band).toBeTruthy();
  const rise = entering
    .filter((s) => band !== undefined && s.shapes[band])
    .map((s) => ({ t: s.t, v: band === undefined ? 0 : (s.shapes[band]?.cy ?? 0) }));
  expect(rise[0]?.v ?? 0).toBeGreaterThan(900);
  expectContinuous(rise, OMEGA.dock, (rise[0]?.v ?? 0) - (rise.at(-1)?.v ?? 0));

  // Leaving, it goes back the way it came: a copy slides off the left edge and then is gone,
  // while the rail itself is gone from the page at once.
  await sampleFrames(page, { leaving: '[data-leaving="rail"]' });
  await button(page, 'Read').click();
  await expect(page.locator('[data-piece="rail"]')).toHaveCount(0);
  await still(page);
  const leaving = await stopSampling(page);
  const out = leaving
    .filter((s) => s.shapes['rail:leaving'] && s.boxes.leaving)
    .map((s) => ({ t: s.t, v: s.shapes['rail:leaving']?.cx ?? 0 }));
  expect(out[0]?.v ?? 0).toBeGreaterThan(0);
  const gone = leaving.filter((s) => s.shapes['rail:leaving']).at(-1)?.shapes['rail:leaving'];
  // Its glass goes when its icons have (DSN-129): the last copy drawn is crossing the edge.
  expect((gone?.cx ?? 0) - (gone?.hw ?? 0)).toBeLessThan(0);
  expectContinuous(out, OMEGA.dock, rest.cx - (gone?.cx ?? 0));
  for (const s of leaving.filter((s) => s.shapes['rail:leaving'] && s.boxes.leaving)) {
    expect(
      Math.abs((s.shapes['rail:leaving']?.cx ?? 0) - (s.boxes.leaving?.cx ?? 0)),
    ).toBeLessThanOrEqual(1);
  }
  // Out of sight, a copy is gone: no frame draws one whose body and shadow lie past the stage's
  // edge, as the spring's last overshoot and return there would be for a second.
  const view = page.viewportSize() ?? { width: 0, height: 0 };
  const { optical, reach } = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement & { inspect?: StageInspect }>(
      '[data-stage="app"]',
    );
    const shadow = el?.inspect?.shadow ?? { y: 0, blur: 0, spread: 0 };
    // The glass's shadow reach (glass/shader.ts SHADOW_REACH).
    return {
      optical: el?.inspect?.optical ?? 0,
      reach: shadow.y + shadow.spread + shadow.blur * 1.5,
    };
  });
  const unseen = leaving.flatMap((s) =>
    Object.entries(s.shapes).filter(([name, r]) => {
      if (!name.endsWith(':leaving')) return false;
      const [hw, hh] = [r.hw + optical + reach, r.hh + optical + reach];
      return (
        r.cx + hw <= 0 || r.cx - hw >= view.width || r.cy + hh <= 0 || r.cy - hh >= view.height
      );
    }),
  );
  expect(unseen.map(([name]) => name)).toEqual([]);
});

/** A frame of `sampleEdges`: per piece, whether its glass and whether one of its icons is in view. */
interface EdgeFrame {
  readonly t: number;
  readonly glass: Record<string, boolean>;
  readonly icons: Record<string, boolean>;
  /** The glass's box and the icons' box in view, as read, for a failure's message. */
  readonly seen: Record<string, string>;
}

/**
 * Samples every frame until `act` has run and all is still: for each named piece (glass name →
 * the element its icons are in), whether its drawn glass reaches into the stage by more than half
 * a pixel and whether any of its icons (a control's icon or swatch) is in view at all.
 */
async function sampleEdges(
  page: Page,
  pieces: Record<string, string>,
  act: () => Promise<void>,
): Promise<EdgeFrame[]> {
  await page.evaluate((pieces) => {
    const stage = document.querySelector<
      HTMLElement & { inspect?: { shapes(): Sample['shapes'] } }
    >('[data-stage="app"]');
    // A list of its own: the sampler before this one runs once more after it was stopped, and in
    // a shared list its frame (the entering rail's glass, its element already gone) read as bare.
    const run: { edges: EdgeFrame[]; on: boolean } = { edges: [], on: true };
    (window as unknown as { __edges: typeof run }).__edges = run;
    const [W, H] = [innerWidth, innerHeight];
    const frame = (t: number) => {
      const shapes = stage?.inspect?.shapes() ?? {};
      const glass: Record<string, boolean> = {};
      const icons: Record<string, boolean> = {};
      const seen: Record<string, string> = {};
      for (const [name, selector] of Object.entries(pieces)) {
        const s = shapes[name];
        glass[name] =
          s !== undefined &&
          s.cx + s.hw > 0.5 &&
          s.cx - s.hw < W - 0.5 &&
          s.cy + s.hh > 0.5 &&
          s.cy - s.hh < H - 0.5;
        const boxes = [...document.querySelectorAll(`${selector} button > *`)].map((el) =>
          el.getBoundingClientRect(),
        );
        icons[name] = boxes.some((r) => r.right > 0 && r.left < W && r.bottom > 0 && r.top < H);
        const x = (v: number) => Math.round(v * 10) / 10;
        seen[name] =
          `glass ${s ? `${x(s.cx - s.hw)}..${x(s.cx + s.hw)}, ${x(s.cy - s.hh)}..${x(s.cy + s.hh)}` : 'none'}; icons ${boxes.length ? `${x(Math.min(...boxes.map((r) => r.left)))}..${x(Math.max(...boxes.map((r) => r.right)))}, ${x(Math.min(...boxes.map((r) => r.top)))}..${x(Math.max(...boxes.map((r) => r.bottom)))}` : 'none'}`;
      }
      run.edges.push({ t, glass, icons, seen });
      if (run.on) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, pieces);
  await act();
  await still(page);
  return page.evaluate(() => {
    const run = (window as unknown as { __edges: { edges: EdgeFrame[]; on: boolean } }).__edges;
    run.on = false;
    return run.edges;
  });
}

for (const path of ['own canvases', 'direct canvas'] as const) {
  test(`the rail and the bottom pill bring their glass and their icons in and out as one (${path})`, async ({
    page,
  }) => {
    test.skip(!(await drawsGlass(page)), NO_WEBGL);
    // A GPU's name for the renderer: the glass is shown on its one canvas (PF-35). Both are given
    // here, so neither path hangs on the machine (WebKit always names a GPU).
    const renderer =
      path === 'direct canvas' ? 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)' : 'SwiftShader';
    await page.addInitScript((renderer) => {
      const proto = WebGL2RenderingContext.prototype;
      const get = Object.getOwnPropertyDescriptor(proto, 'getParameter')?.value as (
        this: WebGL2RenderingContext,
        name: GLenum,
      ) => unknown;
      proto.getParameter = function (this: WebGL2RenderingContext, name: GLenum): unknown {
        return name === 0x9246 ? renderer : get.call(this, name);
      } as typeof proto.getParameter;
    }, renderer);
    await openSample(page);
    // Software GL shows each group on a canvas of its own; a GPU's shows the one canvas.
    if (path === 'own canvases') {
      await expect(page.locator('canvas[data-glass-group]').first()).toBeAttached();
    } else {
      await expect(page.locator('canvas[data-glass-canvas]')).toBeVisible();
      await expect(page.locator('canvas[data-glass-group]')).toHaveCount(0);
    }
    // The pen has a bottom-band pill, which comes back with the mode.
    await button(page, 'Edit').click();
    await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
    await expect(page.locator('[data-piece="mark"]')).toBeVisible();
    await page.mouse.move(720, 450);
    await button(page, 'Read').click();
    await still(page);

    const entering = await sampleEdges(
      page,
      { rail: '[data-piece="rail"]', mark: '[data-piece="mark"]' },
      () => button(page, 'Edit').click(),
    );
    const leaving = await sampleEdges(
      page,
      { 'rail:leaving': '[data-leaving="rail"]', 'mark:leaving': '[data-leaving="mark"]' },
      () => button(page, 'Read').click(),
    );
    for (const frames of [entering, leaving]) {
      const t0 = frames[0]?.t ?? 0;
      for (const name of Object.keys(frames[0]?.glass ?? {})) {
        // Its glass was seen crossing the edge, and in no frame was it in view without an icon.
        expect(
          frames.some((f) => f.glass[name]),
          `${name} drawn`,
        ).toBe(true);
        const bare = frames.filter((f) => f.glass[name] && !f.icons[name]);
        const lines = bare.map((f) => `${Math.round(f.t - t0)} ms: ${f.seen[name]}`);
        expect(lines, `${name}: frames with glass in view and no icon`).toEqual([]);
      }
    }
  });
}

test('leaving, the rail and the bottom pill are on the screen in every frame they are in view', async ({
  page,
  browserName,
}) => {
  test.skip(
    browserName !== 'chromium',
    'The frames on the screen come through the CDP (Page.startScreencast).',
  );
  await openSample(page);
  const leaving = ['rail', 'edit'];
  const compared: Record<string, number> = { rail: 0, edit: 0 };
  // A slow machine's screencast may hold no frame in which a copy was still in view: the mode is
  // left again until each copy was caught at least once, three times at most.
  for (let round = 0; round < 3 && leaving.some((name) => compared[name] === 0); round += 1) {
    await button(page, 'Edit').click();
    await expect(page.locator('[data-piece="rail"]')).toBeVisible();
    await page.mouse.move(720, 450);
    await still(page);
    const whole = (await page.screenshot()).toString('base64');
    const frames = await screenFrames(page, leaving, async () => {
      await button(page, 'Read').click();
      await expect(page.locator('[data-piece="rail"]')).toHaveCount(0);
      await still(page);
    });
    const last = frames.at(-1);
    if (!last) throw new Error('no frames');
    // A frame is compared where a copy stood in view both in the animation frame before it was
    // shown and in the one after: whichever moment it shows, the copy covers that part of the
    // screen, so the frame must differ there from the screen once everything has gone. A frame can
    // show an earlier moment than its time says, and then only the copy's inner edge, bare of
    // icons, is in the part still covered (a whole rail reads 8.3 in its last 28 px, 25 in all of
    // it), so it must differ at least half as much as the piece at rest does in that same part.
    for (const name of leaving) {
      for (const f of frames.slice(0, -1)) {
        const box = f.boxes[name];
        // The last 16 px of the rail are bare glass: at rest too they are all but the ground (3.0;
        // 6.6 in the last 23), so nothing can be judged by them.
        if (!box || box.w < 20 || box.h < 20) continue;
        const full = await difference(page, whole, last.png, box);
        expect(full, `${name} at rest, in the part compared`).toBeGreaterThan(4);
        expect(
          await difference(page, f.png, last.png, box),
          `${name} at ${f.t} ms, ${Math.round(box.w)} px of it`,
        ).toBeGreaterThan(full / 2);
        compared[name] = (compared[name] ?? 0) + 1;
      }
    }
  }
  // Where frames take longer than the leave itself (CI's software compositor: 18 leaves caught
  // none), no frame can be judged; the count is printed so a run that judged nothing is seen.
  console.log(`[leaving] frames judged: ${leaving.map((n) => `${n} ${compared[n]}`).join(', ')}`);
});

test('reading to pages carries the page in view to its cell, and back', async ({ page }) => {
  await openSample(page);
  await still(page);
  const from = await viewport(page).locator('[data-page-index="0"]').boundingBox();
  expect(from).toBeTruthy();
  if (!from) return;

  await sampleFrames(page, { cell: '[data-pages-grid] [aria-posinset="1"]' });
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  const going = await stopSampling(page);
  const to = await grid(page).locator('[data-page-index="0"]').boundingBox();
  const cell = await grid(page).locator('[aria-posinset="1"]').boundingBox();
  if (!to || !cell) throw new Error('no page in the grid');
  // The cell itself flies: its sheet starts as the page stood in the reader, and ends in place.
  const scale = from.width / to.width;
  const out = going.flatMap((s) => (s.boxes.cell ? [s.boxes.cell] : []));
  expectOnSpring(out, 'w', cell.width * scale, cell.width);
  expectOnSpring(out, 'cx', from.x + from.width / 2, cell.x + cell.width / 2);

  // Back: the page chosen grows to where it is read.
  await sampleFrames(page, { page: '[data-reader-viewport] [data-page-index="0"]' });
  await button(page, 'Read').click();
  await viewport(page).waitFor();
  await still(page);
  const back = (await stopSampling(page)).flatMap((s) => (s.boxes.page ? [s.boxes.page] : []));
  const landed = await viewport(page).locator('[data-page-index="0"]').boundingBox();
  if (!landed) throw new Error('no page');
  expectOnSpring(back, 'w', to.width, landed.width);
  expectOnSpring(back, 'cx', to.x + to.width / 2, landed.x + landed.width / 2);
  // It lies exactly where it was read before.
  expect(Math.abs(landed.y - from.y)).toBeLessThanOrEqual(1);
  // The page in the reader shows once its copy has gone, with pixels of its own.
  await expect(viewport(page).locator('[data-page-index="0"]')).toBeVisible();
  await expect(page.locator('[data-flight] > *')).toHaveCount(0);
});

test('editing to pages, a flying page’s number waits hidden with its page', async ({ page }) => {
  await openSample(page);
  await button(page, 'Edit').click();
  await expect(page.locator('[data-piece="rail"]')).toBeVisible();
  await still(page);
  // Each frame: whether the first cell's sheet waits hidden under its picture, and its
  // number's opacity.
  await page.evaluate(() => {
    const w = window as unknown as {
      __cell: { waiting: boolean; number: number }[];
      __on: boolean;
    };
    w.__cell = [];
    w.__on = true;
    const frame = () => {
      const cell = document.querySelector('[data-pages-grid] [aria-posinset="1"]');
      const sheet = cell?.querySelector<HTMLElement>('[data-sheet]');
      const number = cell?.querySelector(':scope > span');
      if (sheet && number)
        w.__cell.push({
          waiting:
            Number(sheet.querySelector('[data-flying]')?.getAnimations()[0]?.currentTime ?? 1000) <
            240,
          number: Number(getComputedStyle(number).opacity),
        });
      if (w.__on) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  const frames = await page.evaluate(() => {
    const w = window as unknown as {
      __cell: { waiting: boolean; number: number }[];
      __on: boolean;
    };
    w.__on = false;
    return w.__cell;
  });
  const waiting = frames.filter((f) => f.waiting);
  expect(waiting.length).toBeGreaterThan(0);
  expect(waiting.map((f) => f.number).filter((o) => o > 0)).toEqual([]);
  expect(frames.at(-1)?.number).toBe(1);
});

test("a stroke's press puts a turning pill at rest on the next frame", async ({ page }) => {
  await openSample(page);
  await button(page, 'Edit').click();
  await page.locator('[data-tool="pen"]').click();
  await expect(page.locator('[data-mark-layer="0"]')).toBeVisible({ timeout: 30_000 });
  await still(page);
  const sheet = await viewport(page).locator('[data-page-index="0"]').boundingBox();
  if (!sheet) throw new Error('no page');

  // The pen's pill turns into the eraser's; the eraser's press lands while it still turns.
  await page.locator('[data-tool="eraser"]').click();
  const turning = await page.evaluate(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === false,
  );
  await page.mouse.move(sheet.x + sheet.width * 0.3, sheet.y + sheet.height * 0.3);
  await page.mouse.down();
  // Two frames: the first may run before the frame loop's step in it.
  const next = await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    await frame();
    await frame();
    return {
      shapes:
        document
          .querySelector<HTMLElement & { inspect?: { shapes(): Sample['shapes'] } }>(
            '[data-stage="app"]',
          )
          ?.inspect?.shapes() ?? {},
      leaving: document.querySelector('[data-leaving]') !== null,
    };
  });
  await page.mouse.up();
  await still(page);
  const rest = await page.evaluate(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { shapes(): Sample['shapes'] } }>(
          '[data-stage="app"]',
        )
        ?.inspect?.shapes() ?? {},
  );

  expect(turning).toBe(true);
  expect(next.leaving).toBe(false);
  const names = Object.keys(rest).filter((name) => !name.endsWith(':leaving'));
  expect(names).toContain('rail');
  for (const name of names) {
    const a = next.shapes[name];
    const b = rest[name];
    for (const key of ['cx', 'cy', 'hw', 'hh'] as const) {
      expect(Math.abs((a?.[key] ?? Number.NaN) - (b?.[key] ?? 0)), `${name}.${key}`).toBeLessThan(
        0.5,
      );
    }
  }
});

test('on slow frames a pill turns in its own time, in fewer frames', async ({ page }) => {
  await openSample(page);
  await button(page, 'Edit').click();
  await page.locator('[data-tool="pen"]').click();
  await expect(page.locator('[data-mark-layer="0"]')).toBeVisible({ timeout: 30_000 });
  await still(page);

  // Every frame from here on is told 200 ms have passed (a loaded machine's frames, as on CI),
  // and the frames the stage is not at rest in are counted.
  await page.evaluate((ms) => {
    const w = window as unknown as { __busy: number };
    w.__busy = 0;
    const real = window.requestAnimationFrame.bind(window);
    let now = 0;
    let seen = -1;
    window.requestAnimationFrame = (callback) =>
      real((t) => {
        if (t !== seen) {
          seen = t;
          now = now === 0 ? t : now + ms;
          const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
            '[data-stage="app"]',
          );
          if (stage?.inspect?.settled() === false) w.__busy++;
        }
        callback(now);
      });
  }, 200);
  // The pen's pill turns into the eraser's on the dock's spring.
  await page.locator('[data-tool="eraser"]').click();
  await still(page);
  const busy = await page.evaluate(() => (window as unknown as { __busy: number }).__busy);

  // The dock's spring (ζω 8.1 /s) comes within 0.01 px of rest from across the whole stage in
  // under 1.5 s: at 200 ms a frame that is 8 frames, and one each for the first frame's step and
  // the frame drawn at rest. A loop that steps less than the time that passed takes more: at
  // most 1/20 s a frame, it takes 17 or more for a turn of 10 px or more.
  expect(busy).toBeGreaterThan(0);
  expect(busy).toBeLessThanOrEqual(10);
});

test('turned back mid-flight, every page goes on from where it is', async ({ page }) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  // Both flights are set to a moment of their own clocks, so the machine's speed says nothing.
  const { half, turned, moved } = await page.evaluate(async () => {
    const press = (name: string) =>
      document.querySelector<HTMLElement>(`button[aria-label="${name}"]`)?.click();
    const at = async (ms: number) => {
      await new Promise(requestAnimationFrame);
      for (const a of document.getAnimations()) a.currentTime = ms;
    };
    const boxes = (scope: string) =>
      [...document.querySelectorAll(`${scope} [data-page-index]`)].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width };
      });
    const rest = boxes('[data-pages-grid]');
    press('Read');
    await at(150);
    const half = boxes('[data-reader-viewport]')[0];
    press('Pages');
    await at(0);
    const now = boxes('[data-pages-grid]');
    const moved = now.map((b, i) => Math.hypot(b.x - (rest[i]?.x ?? 0), b.y - (rest[i]?.y ?? 0)));
    return { half, turned: now[0], moved };
  });
  if (!half || !turned) throw new Error('no page');
  expect(Math.abs(turned.x - half.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(turned.y - half.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(turned.w - half.w)).toBeLessThanOrEqual(1);
  // And no page stands in its place in the grid before it has come there.
  expect(moved.length).toBeGreaterThan(1);
  expect(Math.min(...moved)).toBeGreaterThan(20);
});

test('back to reading, the flight sets off before the page under its picture is drawn', async ({
  page,
}) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  const first = await page.evaluate(async () => {
    document.querySelector<HTMLElement>('button[aria-label="Read"]')?.click();
    await new Promise(requestAnimationFrame);
    const sheet = document.querySelector('[data-reader-viewport] [data-page-index="0"]');
    return {
      page: sheet?.querySelector<HTMLElement>('canvas[data-layer="page"]')?.dataset.state,
      picture: sheet?.querySelector('[data-flying] canvas') !== null,
      flying: (sheet?.getAnimations().length ?? 0) > 0,
    };
  });
  expect(first).toEqual({ page: 'placeholder', picture: true, flying: true });
  await still(page);
  const canvas = viewport(page).locator('[data-page-index="0"] canvas[data-layer="page"]');
  await expect(canvas).toHaveAttribute('data-state', 'rendered');
  await expect(canvas).toBeVisible();
});

test('back to reading, the pages left behind are on the screen as they go', async ({ page }) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  // The flight is held 50 ms into its own clock: no page is far from its place in the grid yet.
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>('button[aria-label="Read"]')?.click();
    await new Promise(requestAnimationFrame);
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = 50;
    }
  });
  const leaving = page.locator('[data-flying="2"]');
  const box = await leaving.boundingBox();
  if (box === null) throw new Error('page 3 does not fly');
  const shown = (await page.screenshot()).toString('base64');
  await leaving.evaluate((el) => {
    el.style.visibility = 'hidden';
  });
  const without = (await page.screenshot()).toString('base64');
  const { x, y, width: w, height: h } = box;
  // Read from the screen: a box says where a page is, not that anyone sees it.
  expect(await difference(page, shown, without, { x, y, w, h })).toBeGreaterThan(10);
});

/** Reads page `index` (0-based), its top under the frame's pieces. */
async function readAt(page: Page, index: number): Promise<void> {
  const sheet = viewport(page).locator(`[data-page-index="${index}"]`);
  // Down the column until the page is mounted, then to its top.
  await expect
    .poll(
      () =>
        viewport(page).evaluate((el, index) => {
          const at = el.querySelector(`[data-page-index="${index}"]`)?.getBoundingClientRect().top;
          el.scrollTop += at === undefined ? el.clientHeight : at - 88;
          return at;
        }, index),
      { intervals: [50] },
    )
    .toBe(88);
  await expect(sheet.locator('canvas')).toHaveAttribute('data-state', 'rendered');
  await still(page);
}
/**
 * Presses a mode; the boxes of the pages by number, with the flight held at each of `times` of its
 * own clock, so the machine's speed says nothing.
 */
function held(
  page: Page,
  mode: 'Pages' | 'Read',
  times: readonly number[],
): Promise<Record<string, { top: number; bottom: number }>[]> {
  return page.evaluate(
    async ({ mode, times }) => {
      document.querySelector<HTMLElement>(`button[aria-label="${mode}"]`)?.click();
      await new Promise(requestAnimationFrame);
      return times.map((ms) => {
        for (const a of document.getAnimations()) {
          a.pause();
          a.currentTime = ms;
        }
        const pages: Record<string, { top: number; bottom: number }> = {};
        for (const el of document.querySelectorAll<HTMLElement>(
          '[data-pages-grid] [data-page-index], [data-flying]',
        )) {
          // A cell on its way back carries its number too: the sheet is what its canvas fills.
          const { top, bottom } = (el.querySelector('canvas') ?? el).getBoundingClientRect();
          pages[Number(el.dataset.pageIndex ?? el.dataset.flying) + 1] = { top, bottom };
        }
        return pages;
      });
    },
    { mode, times },
  );
}

for (const [where, read, count, away] of [
  ['the middle of a long document', 18, 35, [2, 3, 4, 7]],
  ['the first row, at the top of the grid', 4, 8, [2, 3]],
] as const) {
  test(`from ${where}, the pages above cross the edge as the ones below do, both ways`, async ({
    page,
  }) => {
    await start(page);
    await drop(page, 'many.pdf', manyPages(count));
    await still(page);
    await readAt(page, read - 1);
    const times = Array.from({ length: 35 }, (_, i) => i * 10);
    const height = page.viewportSize()?.height ?? 0;
    /** The last moment a page and the one across from it are still off the screen, or on it. */
    const expectAlike = (frames: Awaited<ReturnType<typeof held>>, off: boolean) => {
      for (const n of away) {
        const crossing = (page: number) =>
          frames.findLastIndex((boxes) => {
            const box = boxes[page];
            if (!box) throw new Error(`page ${page} is not there`);
            return (box.bottom <= 0 || box.top >= height) === off;
          });
        const [above, below] = [crossing(read - n), crossing(read + n)];
        expect(above, `page ${read - n} crosses`).toBeGreaterThan(0);
        expect(above, `page ${read - n} crosses`).toBeLessThan(times.length - 1);
        expect(Math.abs(above - below) * 10, `${read - n} and ${read + n}`).toBeLessThanOrEqual(30);
      }
    };
    expectAlike(await held(page, 'Pages', times), true);
    await page.evaluate(() => {
      for (const a of document.getAnimations()) a.finish();
    });
    await still(page);
    expectAlike(await held(page, 'Read', times), false);
  });
}

test('a mode pressed again mid-flight leaves no copy and every page shown', async ({ page }) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  await button(page, 'Read').click();
  // Pages are in flight to the reader when the pages mode is asked for again.
  await expect(page.locator('[data-flying]').first()).toBeAttached();
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);

  /** Pages in the flight layer, and pages, cells or numbers not fully shown. */
  const leftovers = () =>
    page.evaluate(() => {
      const sheets = [...document.querySelectorAll<HTMLElement>('[data-page-index]')].filter(
        (el) => {
          const style = getComputedStyle(el);
          return (
            style.visibility === 'hidden' ||
            style.opacity !== '1' ||
            style.transform.includes('0.96')
          );
        },
      );
      const cells = [...document.querySelectorAll<HTMLElement>('[role="option"]')].filter(
        (el) => getComputedStyle(el).opacity !== '1',
      );
      // What a flight sets on a page's own elements (a sheet hidden, a number faded) is gone.
      const styled = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-pages-grid] [style*="opacity: 0"], [data-reader-viewport] [style*="opacity: 0"]',
        ),
      ];
      const hidden = [...sheets, ...cells, ...styled];
      return {
        copies: document.querySelectorAll('[data-flying]').length,
        hidden: hidden.map((el) => el.outerHTML.slice(0, 80)),
      };
    });
  expect(await leftovers()).toEqual({ copies: 0, hidden: [] });
  expect(await grid(page).locator('[data-page-index]').count()).toBeGreaterThan(0);

  await button(page, 'Read').click();
  await viewport(page).waitFor();
  await still(page);
  expect(await leftovers()).toEqual({ copies: 0, hidden: [] });
});

test('on a 500-page file only the pages in view fly, and the frames are timed', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await start(page);
  await drop(page, 'Five hundred.pdf', manyPages(500));
  const canvas = viewport(page).locator('canvas').first();
  await expect(canvas).toHaveAttribute('data-state', 'rendered', { timeout: 60_000 });
  // Deep in the file, so there are pages before and after the one read.
  await viewport(page).evaluate(async (el) => {
    el.scrollTop = el.scrollHeight * 0.5;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  await expect(viewport(page).locator('canvas[data-state="rendered"]').first()).toBeVisible({
    timeout: 30_000,
  });
  await still(page);
  const glass = await page.evaluate(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { mode(): string } }>('[data-stage="app"]')
        ?.inspect?.mode() ?? 'solid',
  );

  /** Pages of the mode on screen now: the reader's sheets or the grid's cells in view. */
  const inView = () =>
    page.evaluate(() => {
      const reader = document.querySelector('[data-reader-viewport]');
      const scroller = reader ?? document.querySelector('[data-pages-grid]');
      const view = scroller?.getBoundingClientRect();
      if (!scroller || !view) return 0;
      const pages = scroller.querySelectorAll(reader ? '[data-page-index]' : '[data-page-id]');
      return [...pages].filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.bottom > view.top && r.top < view.bottom && r.right > view.left && r.left < view.right
        );
      }).length;
    });

  /**
   * Frame intervals from the click until everything is still, and the most copies in flight and
   * animations running in any frame.
   */
  const timed = async (click: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __most: number[]; __run: number };
      const run = (w.__run ?? 0) + 1;
      w.__run = run;
      w.__frames = [];
      w.__most = [0, 0];
      const frame = (t: number) => {
        if (w.__run !== run) return;
        w.__frames.push(t);
        const [copies = 0, animations = 0] = w.__most;
        w.__most = [
          Math.max(copies, document.querySelectorAll('[data-flying]').length),
          Math.max(animations, document.getAnimations().length),
        ];
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    await click();
    await still(page);
    return page.evaluate(() => {
      const w = window as unknown as { __frames: number[]; __most: number[]; __run: number };
      w.__run += 1;
      const gaps = w.__frames.slice(1).map((t, i) => t - (w.__frames[i] ?? t));
      const sorted = [...gaps].sort((a, b) => a - b);
      const at = (q: number) =>
        sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
      return {
        frames: gaps.length,
        median: at(0.5),
        p95: at(0.95),
        worst: sorted.at(-1) ?? 0,
        copies: w.__most[0] ?? 0,
        animations: w.__most[1] ?? 0,
      };
    });
  };
  const line = (r: Awaited<ReturnType<typeof timed>>) =>
    `${r.frames} frames, median ${r.median.toFixed(1)} ms, p95 ${r.p95.toFixed(1)} ms, worst ${r.worst.toFixed(1)} ms, at most ${r.copies} copies and ${r.animations} animations`;

  const reading = await inView();
  const toPages = await timed(async () => {
    await button(page, 'Pages').click();
    await grid(page).waitFor();
  });
  const cells = await inView();
  const toRead = await timed(async () => {
    await button(page, 'Read').click();
    await viewport(page).waitFor();
  });
  const landed = await inView();
  const note = `glass ${glass}; to pages: ${line(toPages)}; to reading: ${line(toRead)}`;
  test.info().annotations.push({ type: 'frame times', description: note });
  console.log(`[mode-motion] 500 pages, ${note}`);
  expect(glass === 'solid').toBe(!(await drawsGlass(page)));
  // Only what is in view moves: the pages on screen, never the file.
  expect(toPages.copies).toBeGreaterThan(0);
  expect(toPages.copies).toBeLessThanOrEqual(reading);
  // The cells left fly themselves, and each page landing in the reader carries its picture.
  expect(toRead.copies).toBeLessThanOrEqual(cells + landed);
  expect(cells).toBeLessThan(100);
  // A page and its number are two animations, a picture dissolving over it up to three more; a
  // few are the frame's own transitions.
  expect(toPages.animations).toBeLessThanOrEqual(3 * (reading + cells) + 8);
  expect(toRead.animations).toBeLessThanOrEqual(3 * cells + 4 * landed + 8);
});

test('no scroll bar takes room or shows, and the wheel and the keys still scroll', async ({
  page,
}) => {
  await start(page);
  await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
  const bar = (selector: string) =>
    page.locator(selector).evaluate((el) => ({
      room: (el as HTMLElement).offsetWidth - el.clientWidth,
      scrolls: el.scrollHeight > el.clientHeight,
      style: getComputedStyle(el).scrollbarWidth,
      top: el.scrollTop,
    }));

  await expect.poll(async () => (await bar('[data-reader-viewport]')).scrolls).toBe(true);
  const reader = await bar('[data-reader-viewport]');
  expect(reader).toMatchObject({ room: 0, scrolls: true, style: 'none' });
  const box = await viewport(page).boundingBox();
  if (!box) throw new Error('no reader');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 800);
  await expect
    .poll(async () => (await bar('[data-reader-viewport]')).top)
    .toBeGreaterThan(reader.top);
  const wheeled = (await bar('[data-reader-viewport]')).top;
  await viewport(page).focus();
  await page.keyboard.press('PageDown');
  await expect.poll(async () => (await bar('[data-reader-viewport]')).top).toBeGreaterThan(wheeled);

  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await still(page);
  const scroller = '[data-pages-grid]';
  const pages = await bar(scroller);
  expect(pages).toMatchObject({ room: 0, scrolls: true, style: 'none' });
  const gbox = await grid(page).boundingBox();
  if (!gbox) throw new Error('no grid');
  await page.mouse.move(gbox.x + gbox.width / 2, gbox.y + gbox.height / 2);
  await page.mouse.wheel(0, 800);
  await expect.poll(async () => (await bar(scroller)).top).toBeGreaterThan(pages.top);
});

test.describe('under reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the rail is in place at once and no page flies', async ({ page }) => {
    await openSample(page);
    await button(page, 'Edit').click();
    await expect(page.locator('[data-piece="rail"]')).toBeVisible();
    await button(page, 'Read').click();
    await still(page);

    await sampleFrames(page, { rail: '[data-piece="rail"]' });
    await button(page, 'Edit').click();
    await still(page);
    const entering = await stopSampling(page);
    const rest = entering.at(-1)?.shapes.rail;
    for (const s of entering.filter((s) => s.shapes.rail)) {
      expect(Math.abs((s.shapes.rail?.cx ?? 0) - (rest?.cx ?? 0))).toBeLessThanOrEqual(0.5);
    }

    await button(page, 'Read').click();
    await still(page);
    await sampleFrames(page, { copy: '[data-flying]' });
    await button(page, 'Pages').click();
    await grid(page).waitFor();
    await still(page);
    const going = await stopSampling(page);
    expect(going.filter((s) => s.boxes.copy)).toHaveLength(0);
  });
});
