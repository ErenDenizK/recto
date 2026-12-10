/**
 * Open and read (DSN-105), against the built app at its root: the opening screen, the sample and
 * dropped files opening into the reading frame, the page and zoom pill following the reader, the
 * frame measured against the proportion system at desktop and tablet size, closing back to the
 * opening screen with the file in Recents, reopening it where it was left, the dressed states,
 * the solid fallback without WebGL, Export handing the file back, and the Tab order.
 *
 * The measuring is the system page's (`system-page.spec.ts`), on the app's own stage: every
 * check is a row, printed, and the count of rows is reported at the end.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

type Row = [check: string, expected: string, measured: string, ok: boolean];
type Size = 'pointer' | 'touch';
const VIEWPORT: Record<Size, { width: number; height: number }> = {
  pointer: { width: 1440, height: 900 },
  touch: { width: 1180, height: 820 },
};

let total = 0;

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: VIEWPORT.pointer,
});

const stage = (page: Page) => page.locator('[data-stage="app"]');
const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const pageCanvas = (page: Page, index: number) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);
const pill = (page: Page) => page.locator('[data-piece="pill"] [data-cap]');

/** The file pickers fall back to the file input and the download, which Playwright drives. */
async function withoutPickers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
}

async function start(page: Page): Promise<void> {
  await withoutPickers(page);
  // Each test has a fresh context: no recents, no remembered zoom.
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
}

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return el?.inspect?.settled() === true;
  });
}

/** Drops a file on the window, as a drag from the desktop would. */
async function drop(page: Page, name: string, bytes: Buffer, type = 'application/pdf') {
  await page.evaluate(
    ({ name, data, type }) => {
      const array = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([array], name, { type }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64'), type },
  );
}

async function sharp(page: Page, index = 0): Promise<void> {
  await expect(pageCanvas(page, index)).toHaveAttribute('data-state', 'rendered', {
    timeout: 30_000,
  });
}

/** Scrolls until a page is mounted, then puts its top 40 below the viewport's top. */
async function scrollToPage(page: Page, index: number): Promise<void> {
  await viewport(page).evaluate(async (el, i) => {
    const sheet = () => el.querySelector<HTMLElement>(`[data-page-index="${i}"]`);
    while (!sheet() && el.scrollTop + el.clientHeight < el.scrollHeight) {
      el.scrollTop += el.clientHeight / 2;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    const found = sheet();
    if (found) el.scrollTop = found.offsetTop - 40;
  }, index);
}

const zoomOf = async (page: Page) => Number(await viewport(page).getAttribute('data-zoom'));
const percent = (zoom: number) =>
  new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 }).format(zoom);

/** Runs in the page: the reading frame on the app's stage, as rows. */
function measureFrame(): Row[] {
  interface Inspect {
    shapes(): Record<string, { cx: number; cy: number; hw: number; hh: number; r: number }>;
    optical: number;
    shadow: { y: number; blur: number; spread: number };
    mode(): string;
  }
  const stageEl = document.querySelector<HTMLElement & { inspect: Inspect }>('[data-stage="app"]');
  if (!stageEl) throw new Error('no app stage');
  const cs = getComputedStyle(stageEl);
  const C = Number.parseFloat(cs.getPropertyValue('--C'));
  const T = Number.parseFloat(cs.getPropertyValue('--T'));
  const st = stageEl.getBoundingClientRect();
  const rows: Row[] = [];
  const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  const add = (check: string, expected: unknown, measured: unknown, ok: boolean) =>
    rows.push([check, String(expected), String(measured), ok]);
  const R = (el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.left - st.left,
      y: r.top - st.top,
      w: r.width,
      h: r.height,
      r: r.right - st.left,
      b: r.bottom - st.top,
    };
  };
  type Box = ReturnType<typeof R>;
  const vis = (el: Element | null): el is HTMLElement =>
    el instanceof HTMLElement &&
    !el.closest('[inert]') &&
    el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility !== 'hidden';
  const radius = (el: Element, w: number) => {
    const br = getComputedStyle(el).borderTopLeftRadius;
    return br.endsWith('%') ? (Number.parseFloat(br) / 100) * w : Number.parseFloat(br);
  };
  const one = (sel: string): HTMLElement => {
    const el = stageEl.querySelector<HTMLElement>(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return el;
  };
  const pieces: Record<string, HTMLElement> = {};
  for (const el of stageEl.querySelectorAll<HTMLElement>('[data-piece]')) {
    if (vis(el) && el.dataset.piece) pieces[el.dataset.piece] = el;
  }
  const P: Record<string, Box> = Object.fromEntries(
    Object.entries(pieces).map(([k, el]) => [k, R(el)]),
  );
  const mode = P.mode as Box;
  const cluster = P.cluster as Box;
  const pill = P.pill as Box;
  const button = one('[data-button]');
  const exp = R(button);
  const brand = R(one('[data-brand]'));
  const W = st.width;
  const H = st.height;

  // Pieces: T thick, radius T/2; the solid button the same height and shadow.
  for (const id of ['mode', 'cluster', 'pill']) {
    const p = P[id];
    const el = pieces[id];
    if (!p || !el) {
      add(`${id}: present`, 'present', 'missing', false);
      continue;
    }
    add(`${id}: thickness = T`, T, f(p.h), near(p.h, T));
    add(`${id}: radius = T/2`, T / 2, f(radius(el, p.w)), near(radius(el, p.w), T / 2));
  }
  add('button: height = T (solid)', T, f(exp.h), near(exp.h, T));
  add('button: radius = T/2', T / 2, f(radius(button, exp.w)), near(radius(button, exp.w), T / 2));
  {
    const o = stageEl.inspect.shadow;
    const bs = getComputedStyle(button).boxShadow;
    const want = `0px ${o.y}px ${o.blur}px ${o.spread}px`;
    add('solid shadow = glass shadow recipe', want, bs, bs.includes(want));
  }
  add(
    'top right: glass cluster and solid button equal height, same top',
    `${T}, ${T}`,
    `${f(cluster.h)}, ${f(exp.h)} at ${f(cluster.y)}, ${f(exp.y)}`,
    near(cluster.h, exp.h) && near(cluster.y, exp.y),
  );
  add('brand block: height = T', T, f(brand.h), near(brand.h, T));

  // Controls: C by C, circles; selection fills circles of C on their control; icons 20 centred.
  const ctls = [...stageEl.querySelectorAll('[data-piece] [data-control]')].filter(vis);
  const bad = ctls.filter((c) => {
    const r = R(c);
    return !near(r.w, C) || !near(r.h, C) || !near(radius(c, r.w), C / 2);
  });
  add(
    `controls: C × C, radius C/2 (n=${ctls.length})`,
    `${C}×${C} r${C / 2}`,
    bad.length ? `${bad.length} off` : `all ${C}×${C} r${C / 2}`,
    bad.length === 0 && ctls.length > 0,
  );
  const pucks = [...stageEl.querySelectorAll('[data-puck]')].filter(
    (p) => vis(p) && getComputedStyle(p).opacity !== '0',
  );
  const offP = pucks.filter((p) => {
    const pr = R(p);
    const on = [...(p.parentElement?.querySelectorAll('[data-control]') ?? [])].some((c) => {
      const cr = R(c);
      return near(cr.x, pr.x, 0.05) && near(cr.y, pr.y, 0.05);
    });
    return !near(pr.w, C) || !near(pr.h, C) || !on;
  });
  add(
    `selection fills: circles of C on their control (n=${pucks.length})`,
    C,
    offP.length ? `${offP.length} off` : `all ${C}`,
    offP.length === 0 && pucks.length > 0,
  );
  const inset = (C - 20) / 2;
  const icons = ctls
    .map((c) => [c, c.querySelector('svg[data-icon]')] as const)
    .filter((pair): pair is readonly [HTMLElement, SVGSVGElement] => pair[1] !== null);
  const badI = icons.filter(([c, i]) => {
    const cr = R(c);
    const ir = R(i);
    return (
      !near(ir.w, 20) || !near(ir.h, 20) || !near(ir.x - cr.x, inset) || !near(ir.y - cr.y, inset)
    );
  });
  add(
    `icons: 20 box, centred in C (n=${icons.length})`,
    `20, inset ${inset}`,
    badI.length ? `${badI.length} off` : `all 20, inset ${inset}`,
    badI.length === 0 && icons.length > 0,
  );

  // Inside pieces: padding 4, items 4 apart, centred across.
  for (const id of ['mode', 'cluster', 'pill']) {
    const pr = P[id];
    const el = pieces[id];
    if (!pr || !el) continue;
    const items = [...el.children]
      .filter((c) => c.matches('[data-control], [data-divider], [data-cap]') && vis(c))
      .map((c) => R(c))
      .sort((a, b) => a.x - b.x);
    const gaps = items.map((it, i) => it.x - (i === 0 ? pr.x : (items[i - 1] as Box).r));
    gaps.push(pr.r - (items[items.length - 1]?.r ?? pr.x));
    add(
      `${id}: padding 4, gaps 4 (${items.length} items)`,
      '4 …',
      gaps.map(f).join(' '),
      items.length > 0 && gaps.every((g) => near(g, 4)),
    );
    const cross = items.map((it) => it.y + it.h / 2 - (pr.y + pr.h / 2));
    add(
      `${id}: items centred across`,
      '0',
      cross.map(f).join(' '),
      cross.every((c) => near(c, 0)),
    );
  }

  // Edges 16, pieces 8 apart, the mode pill on the stage's centre line.
  add(
    'brand: left 16, top 16',
    '16, 16',
    `${f(brand.x)}, ${f(brand.y)}`,
    near(brand.x, 16) && near(brand.y, 16),
  );
  add('mode pill: top 16', 16, f(mode.y), near(mode.y, 16));
  add(
    'mode pill: centred on the stage',
    W / 2,
    f(mode.x + mode.w / 2),
    near(mode.x + mode.w / 2, W / 2, 0.5),
  );
  add(
    'brand clear of the mode pill by 8 or more',
    '≥ 8',
    f(mode.x - brand.r),
    mode.x - brand.r >= 8 - 0.01,
  );
  add('cluster: top 16', 16, f(cluster.y), near(cluster.y, 16));
  add(
    'button: top 16, right 16',
    '16, 16',
    `${f(exp.y)}, ${f(W - exp.r)}`,
    near(exp.y, 16) && near(W - exp.r, 16),
  );
  add('cluster → button: 8', 8, f(exp.x - cluster.r), near(exp.x - cluster.r, 8));
  add(
    'page pill: right 16, bottom 16',
    '16, 16',
    `${f(W - pill.r)}, ${f(H - pill.b)}`,
    near(W - pill.r, 16) && near(H - pill.b, 16),
  );
  const all = [...Object.values(P), exp, brand];
  const closest = Math.min(...all.flatMap((b) => [b.x, b.y, W - b.r, H - b.b]));
  add('nothing closer than 16 to the stage edge', '≥ 16', f(closest), closest >= 16 - 0.01);

  // The more menu, when open: 8 under the cluster, flush right, one menu width, rows C.
  const menu = P.menu;
  const menuEl = pieces.menu;
  if (menu && menuEl) {
    add(
      'menu → cluster: 8 below, flush right',
      '8, 0',
      `${f(menu.y - cluster.b)}, ${f(menu.r - cluster.r)}`,
      near(menu.y - cluster.b, 8) && near(menu.r - cluster.r, 0),
    );
    add('menu: width 240', 240, f(menu.w), near(menu.w, 240));
    add('menu: radius T/2', T / 2, f(radius(menuEl, menu.w)), near(radius(menuEl, menu.w), T / 2));
    const rowsEl = [...menuEl.querySelectorAll('[data-row]')].filter(vis).map((r) => R(r));
    add(
      `menu rows: C tall, padding 4 (n=${rowsEl.length})`,
      `${C}, 4`,
      rowsEl.map((r) => `${f(r.h)}, ${f(r.y - menu.y)}, ${f(menu.b - r.b)}`).join(' / '),
      rowsEl.length > 0 &&
        rowsEl.every((r) => near(r.h, C) && near(r.y - menu.y, 4) && near(menu.b - r.b, 4)),
    );
  }

  // The glass: the shapes handed to the engine are the DOM's, inset as drawn.
  const shapes = stageEl.inspect.shapes();
  const k = stageEl.inspect.optical;
  for (const id of Object.keys(P)) {
    const s = shapes[id];
    const r = P[id] as Box;
    if (!s) {
      add(`engine shape for ${id}`, 'present', 'missing', false);
      continue;
    }
    add(
      `engine shape = DOM rect inset ${k}: ${id}`,
      `${f(r.x + k)},${f(r.y + k)} ${f(r.w - 2 * k)}×${f(r.h - 2 * k)} r${f(T / 2 - k)}`,
      `${f(s.cx - s.hw)},${f(s.cy - s.hh)} ${f(s.hw * 2)}×${f(s.hh * 2)} r${f(s.r)}`,
      near(s.cx, r.x + r.w / 2) &&
        near(s.cy, r.y + r.h / 2) &&
        near(s.hw, r.w / 2 - k) &&
        near(s.hh, r.h / 2 - k) &&
        near(s.r, T / 2 - k),
    );
  }
  add('glass mode', 'glass', stageEl.inspect.mode(), stageEl.inspect.mode() === 'glass');
  return rows;
}

/** Runs in the page: the opening screen on the app's stage, as rows. */
function measureOpening(): Row[] {
  const stageEl = document.querySelector<HTMLElement>('[data-stage="app"]');
  if (!stageEl) throw new Error('no app stage');
  const cs = getComputedStyle(stageEl);
  const C = Number.parseFloat(cs.getPropertyValue('--C'));
  const T = Number.parseFloat(cs.getPropertyValue('--T'));
  const st = stageEl.getBoundingClientRect();
  const rows: Row[] = [];
  const near = (a: number, b: number, tol = 0.01) => Math.abs(a - b) <= tol;
  const f = (n: number) => (Math.round(n * 100) / 100).toString();
  const add = (check: string, expected: unknown, measured: unknown, ok: boolean) =>
    rows.push([check, String(expected), String(measured), ok]);
  const R = (el: Element) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.left - st.left,
      y: r.top - st.top,
      w: r.width,
      h: r.height,
      r: r.right - st.left,
    };
  };
  const one = (sel: string) => {
    const el = stageEl.querySelector(sel);
    if (!el) throw new Error(`missing ${sel}`);
    return R(el);
  };
  const W = st.width;
  const button = one('[data-button]');
  const brand = one('[data-brand]');
  const card = one('[data-card]');
  add('open button: height T', T, f(button.h), near(button.h, T));
  add(
    'open button: top 16, right 16',
    '16, 16',
    `${f(button.y)}, ${f(W - button.r)}`,
    near(button.y, 16) && near(W - button.r, 16),
  );
  add(
    'brand: left 16, top 16, height T',
    `16, 16, ${T}`,
    `${f(brand.x)}, ${f(brand.y)}, ${f(brand.h)}`,
    near(brand.x, 16) && near(brand.y, 16) && near(brand.h, T),
  );
  add(
    'card: 560 wide, centred',
    `560, ${W / 2}`,
    `${f(card.w)}, ${f(card.x + card.w / 2)}`,
    near(card.w, 560) && near(card.x + card.w / 2, W / 2, 0.5),
  );
  const rows2 = [...stageEl.querySelectorAll('[data-card] [data-row]')].map(R);
  add(
    `card rows: C tall, 4 in from the sides (n=${rows2.length})`,
    `${C}, 4`,
    [...new Set(rows2.map((r) => `${f(r.h)}, ${f(r.x - card.x)}`))].join(' / '),
    rows2.length > 0 && rows2.every((r) => near(r.h, C) && near(r.x - card.x, 4)),
  );
  return rows;
}

function report(name: string, rows: Row[]): void {
  total += rows.length;
  const lines = rows.map(([c, e, m, ok]) => `${c} | ${e} | ${m} | ${ok ? 'ok' : 'MISS'}`);
  console.log(
    `\n== ${name}: ${rows.filter((r) => r[3]).length} / ${rows.length} ==\n${lines.join('\n')}`,
  );
}

test('the opening screen shows the wordmark, one action and the sample, no recents', async ({
  page,
}) => {
  await start(page);
  await expect(page.getByRole('heading', { level: 1, name: 'recto' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Recent files' })).toHaveCount(0);
  await settled(page);
  const rows = await page.evaluate(measureOpening);
  report('opening, 1440 × 900', rows);
  expect(rows.filter((r) => !r[3])).toEqual([]);
});

for (const size of ['pointer', 'touch'] as const) {
  test.describe(`${VIEWPORT[size].width} × ${VIEWPORT[size].height}`, () => {
    test.use({ viewport: VIEWPORT[size], hasTouch: size === 'touch' });

    test('the sample opens into the frame, which holds the proportions', async ({ page }) => {
      await start(page);
      await page.getByRole('button', { name: 'Open the sample' }).click();
      await sharp(page);
      await expect(stage(page)).toHaveAttribute('data-glass', 'glass');
      const title = page.locator('[data-title]');
      await expect(title).not.toHaveText('');
      await expect(title).not.toHaveText(/\.pdf$/);
      await expect(pill(page).first()).toHaveText(/^1 \/ \d+$/);
      await expect(pill(page).nth(1)).toHaveText(percent(await zoomOf(page)));
      // The first page starts below the top bar: the frame's top clearance at scroll top.
      const top = await page
        .locator('[data-page-index="0"]')
        .evaluate((el) => el.getBoundingClientRect().top);
      const T = size === 'touch' ? 52 : 48;
      expect(top).toBeGreaterThanOrEqual(16 + T + 16);

      await page.mouse.move(2, 2);
      await settled(page);
      const rows = await page.evaluate(measureFrame);
      report(`reading, ${size}`, rows);
      expect(rows.filter((r) => !r[3])).toEqual([]);

      await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
      await page.locator('[data-piece="menu"]').waitFor();
      await page.mouse.move(2, 2);
      await settled(page);
      const menuRows = await page.evaluate(measureFrame);
      report(`reading with the more menu, ${size}`, menuRows);
      expect(menuRows.filter((r) => !r[3])).toEqual([]);
      await expect(page.getByRole('menuitem')).toHaveText(['Close document']);
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-piece="menu"]')).toHaveCount(0);
    });
  });
}

test('scrolling, the zoom keys and the zoom capsule move the pill', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await sharp(page);
  await expect(pill(page).first()).toHaveText(/^1 \/ \d+$/);
  const pages = (await pill(page).first().innerText()).split(' / ')[1];
  await scrollToPage(page, 2);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '2');
  await expect(pill(page).first()).toHaveText(`3 / ${pages}`);

  const before = await zoomOf(page);
  await page.keyboard.press('Control+Equal');
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(before);
  await expect(pill(page).nth(1)).toHaveText(percent(await zoomOf(page)));
  await page.keyboard.press('Control+Minus');
  await page.keyboard.press('Control+Minus');
  await expect.poll(() => zoomOf(page)).toBeLessThan(before);
  await expect(pill(page).nth(1)).toHaveText(percent(await zoomOf(page)));
  // Mod+0 is the reader's: back to fit width.
  await page.keyboard.press('Control+0');
  await expect(viewport(page)).toHaveAttribute('data-fit', 'width');
  await expect(pill(page).nth(1)).toHaveText(percent(await zoomOf(page)));

  // The capsule steps 100 → 125 → 150 → 75 → 100, as the prototype's does; from a zoom off
  // those steps (fit width here) it goes to 100.
  for (const want of [1, 1.25, 1.5, 0.75, 1]) {
    await pill(page).nth(1).click();
    await expect.poll(() => zoomOf(page)).toBeCloseTo(want, 6);
    await expect(pill(page).nth(1)).toHaveText(percent(want));
  }
});

test('closing returns to the opening screen, the file in Recents; it reopens where it was', async ({
  page,
}) => {
  await start(page);
  await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
  await sharp(page);
  await expect(page.locator('[data-title]')).toHaveText('Long report');
  await page.keyboard.press('Control+Equal');
  const zoom = await zoomOf(page);
  await scrollToPage(page, 5);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '5');
  await expect(pill(page).first()).toHaveText('6 / 400');

  await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Recent files' })).toBeVisible();
  const recent = page.locator('[data-row="recent"]');
  await expect(recent).toHaveCount(1);
  await expect(recent).toContainText('Long report');
  await expect(recent).toContainText('400 pages');
  await expect(recent).toContainText(/Today/);

  // A dropped file has no stored handle: the file dialog finds it again.
  const chooser = page.waitForEvent('filechooser');
  await recent.click();
  await (await chooser).setFiles({
    name: 'Long report.pdf',
    mimeType: 'application/pdf',
    buffer: fixture('many-pages.pdf'),
  });
  await sharp(page, 5);
  await expect(viewport(page)).toHaveAttribute('data-current-page', '5');
  expect(await zoomOf(page)).toBeCloseTo(zoom, 6);
  await expect(pill(page).first()).toHaveText('6 / 400');
});

test('a long name ends in an ellipsis before the mode pill and shows whole in a tooltip', async ({
  page,
}) => {
  const name =
    'Service agreement 2026 between Northern Construction and the Studio of Architecture';
  await start(page);
  await drop(page, `${name}.pdf`, fixture('many-pages.pdf'));
  await sharp(page);
  const title = page.locator('[data-title]');
  const fit = await title.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(fit.scroll).toBeGreaterThan(fit.client);
  const gap = await page.evaluate(() => {
    const brand = document.querySelector('[data-brand]')?.getBoundingClientRect();
    const mode = document.querySelector('[data-piece="mode"]')?.getBoundingClientRect();
    return (mode?.left ?? 0) - (brand?.right ?? 0);
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  await title.hover();
  await expect(page.locator('[data-tip]')).toHaveText(name);
});

test('damaged, foreign and locked files show dressed states, reachable from the keyboard', async ({
  page,
}) => {
  await start(page);
  await drop(page, 'broken.pdf', Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog'));
  const line = page.locator('[data-notice]');
  await expect(line).toHaveAttribute('data-notice', 'broken');
  await expect(page.getByRole('alert')).toHaveText(
    'broken.pdf could not be opened: the file is damaged.',
  );
  const look = await line.evaluate((el) => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, shadow: s.boxShadow, h: el.getBoundingClientRect().height };
  });
  expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
  expect(look.shadow).toContain('0px 4px 16px -6px');
  expect(look.h).toBe(48);
  await page.keyboard.press('Escape');
  await expect(line).toHaveCount(0);

  await drop(page, 'notes.txt', Buffer.from('Just some notes'), 'text/plain');
  await expect(page.getByRole('alert')).toHaveText(
    'notes.txt is not a PDF. Recto opens PDF files only.',
  );
  await page.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(line).toHaveCount(0);

  await drop(page, 'locked.pdf', fixture('encrypted-aes-128.pdf'));
  const form = page.getByRole('form', { name: 'Password required' });
  await expect(form).toBeVisible();
  const field = form.getByLabel('Password');
  await expect(field).toBeFocused();
  await page.keyboard.type('wrong');
  await page.keyboard.press('Enter');
  await expect(form.getByRole('alert')).toHaveText(
    'That password did not open the file. Try again.',
  );
  await field.fill('user');
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Skip' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Open' })).toBeFocused();
  await page.keyboard.press('Enter');
  await sharp(page);
  await expect(form).toHaveCount(0);
});

test('Export hands back the unchanged file', async ({ page }) => {
  await start(page);
  const bytes = fixture('many-pages.pdf');
  await drop(page, 'Long report.pdf', bytes);
  await sharp(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/\.pdf$/);
  const path = await saved.path();
  expect(readFileSync(path).equals(bytes)).toBe(true);
});

test('Tab goes through the controls in visual order; Mod+O opens the picker', async ({ page }) => {
  await start(page);
  // The opening screen: the one action at the top right, then the card from top to bottom.
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeFocused();

  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Control+o');
  await (await chooser).setFiles({
    name: 'Report.pdf',
    mimeType: 'application/pdf',
    buffer: fixture('many-pages.pdf'),
  });
  await sharp(page);
  // The reader holds focus after an open (its pages scroll from the keyboard); then the frame
  // from left to right along the top, then the page pill at the bottom right.
  await expect(viewport(page)).toBeFocused();
  const order: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    order.push(
      await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        const piece = el?.closest<HTMLElement>('[data-piece]')?.dataset.piece;
        return piece ?? el?.textContent?.trim() ?? '';
      }),
    );
  }
  expect(order).toEqual(['mode', 'cluster', 'Export', 'pill']);
  // Disabled controls say what they are and are not reached.
  await expect(page.getByRole('button', { name: 'Find' })).toBeDisabled();
});

// Its own browser, launched without WebGL (launch options are per worker).
test('without WebGL the frame is solid from the same tokens, at the same rects', async ({
  playwright,
  baseURL,
}) => {
  const browser = await playwright.chromium.launch({
    ...chromiumLaunchOptions(),
    args: ['--disable-webgl', '--disable-3d-apis'],
  });
  try {
    const page = await browser.newPage({
      viewport: VIEWPORT.pointer,
      deviceScaleFactor: 1,
      locale: 'en-US',
      ...(baseURL ? { baseURL } : {}),
    });
    await page.goto('./');
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await sharp(page);
    await expect(stage(page)).toHaveAttribute('data-glass', 'solid');
    const look = await page.locator('[data-piece="mode"]').evaluate((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: s.backgroundColor, shadow: s.boxShadow, y: r.top, h: r.height };
    });
    expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(look.shadow).toContain('0px 4px 16px -6px');
    expect(look).toMatchObject({ y: 16, h: 48 });
  } finally {
    await browser.close();
  }
});

test.afterAll(() => {
  if (total) console.log(`\n${total} checks measured`);
});
