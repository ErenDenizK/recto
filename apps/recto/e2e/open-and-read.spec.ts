/**
 * Open and read (DSN-105), against the built app at its root: the opening screen, the sample and
 * dropped files opening into the reading frame, the page and zoom pill following the reader, the
 * frame measured against the proportion system at desktop and tablet size, closing back to the
 * opening screen with the file in Recents, reopening it where it was left, going home with the
 * document open and back, many files on the opening screen (DSN-137), the dressed states (the engine's own failure apart from
 * a damaged file), the solid fallback without WebGL, Save a copy handing the file back, and the Tab
 * order.
 *
 * The measuring is the system page's (`system-page.spec.ts`), on the app's own stage: every
 * check is a row, printed, and the count of rows is reported at the end.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { CHROMIUM } from './chromium';
import { touches } from './touch';
import { drawsGlass } from './webgl';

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

/** Drops files on the window, as a drag from the desktop would. */
async function dropAll(
  page: Page,
  files: readonly { name: string; bytes: Buffer; type?: string }[],
): Promise<void> {
  await page.evaluate(
    (files) => {
      const transfer = new DataTransfer();
      for (const { name, data, type } of files) {
        const array = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([array], name, { type }));
      }
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    files.map((f) => ({
      name: f.name,
      data: f.bytes.toString('base64'),
      type: f.type ?? 'application/pdf',
    })),
  );
}

const drop = (page: Page, name: string, bytes: Buffer, type = 'application/pdf') =>
  dropAll(page, [{ name, bytes, type }]);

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
    if (vis(el) && el.dataset.piece) {
      pieces[el.dataset.piece] = el;
    }
  }
  const P: Record<string, Box> = Object.fromEntries(
    Object.entries(pieces).map(([k, el]) => [k, R(el)]),
  );
  const mode = P.mode as Box;
  const cluster = P.cluster as Box;
  const pill = P.pill as Box;
  // Save, solid while there is something to save; saved, it lies on a glass piece in its place.
  const solid = stageEl.querySelector<HTMLElement>('[data-button]:not([data-saved])');
  const button = solid ?? pieces.saved ?? one('[data-button]');
  const exp = R(button);
  const brandEl = one('[data-piece="brand"]');
  const brand = R(brandEl);
  const W = st.width;
  const H = st.height;
  const ids = ['mode', 'cluster', 'pill', 'brand', ...(solid ? [] : ['saved'])];

  // Pieces: T thick, radius T/2; the solid button the same height and shadow.
  for (const id of ids) {
    const p = P[id];
    const el = pieces[id];
    if (!p || !el) {
      add(`${id}: present`, 'present', 'missing', false);
      continue;
    }
    add(`${id}: thickness = T`, T, f(p.h), near(p.h, T));
    add(`${id}: radius = T/2`, T / 2, f(radius(el, p.w)), near(radius(el, p.w), T / 2));
  }
  add('button: height = T', T, f(exp.h), near(exp.h, T));
  add('button: radius = T/2', T / 2, f(radius(button, exp.w)), near(radius(button, exp.w), T / 2));
  if (solid) {
    const o = stageEl.inspect.shadow;
    const bs = getComputedStyle(button).boxShadow;
    const want = `0px ${o.y}px ${o.blur}px ${o.spread}px`;
    add('solid shadow = glass shadow recipe', want, bs, bs.includes(want));
  }
  add(
    'top right: glass cluster and button equal height, same top',
    `${T}, ${T}`,
    `${f(cluster.h)}, ${f(exp.h)} at ${f(cluster.y)}, ${f(exp.y)}`,
    near(cluster.h, exp.h) && near(cluster.y, exp.y),
  );
  add('brand block: height = T', T, f(brand.h), near(brand.h, T));
  // Controls: C by C, circles; selection fills circles of C on their control; icons 22 centred.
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
  const inset = (C - 22) / 2;
  const icons = ctls
    .map((c) => [c, c.querySelector('svg[data-icon]')] as const)
    .filter((pair): pair is readonly [HTMLElement, SVGSVGElement] => pair[1] !== null);
  const badI = icons.filter(([c, i]) => {
    const cr = R(c);
    const ir = R(i);
    return (
      !near(ir.w, 22) || !near(ir.h, 22) || !near(ir.x - cr.x, inset) || !near(ir.y - cr.y, inset)
    );
  });
  add(
    `icons: 22 box, centred in C (n=${icons.length})`,
    `22, inset ${inset}`,
    badI.length ? `${badI.length} off` : `all 22, inset ${inset}`,
    badI.length === 0 && icons.length > 0,
  );

  // Saved, the word stands on the button, and the glass under it is the button's size (DSN-145).
  if (!solid && P.saved) {
    const [glass, over] = [P.saved, R(one('[data-button][data-saved]'))];
    add(
      'saved: its glass under the button, the same rect',
      `${f(over.x)}, ${f(over.y)}, ${f(over.w)}, ${f(over.h)}`,
      `${f(glass.x)}, ${f(glass.y)}, ${f(glass.w)}, ${f(glass.h)}`,
      near(glass.x, over.x) &&
        near(glass.y, over.y) &&
        near(glass.w, over.w) &&
        near(glass.h, over.h),
    );
  }

  // Inside pieces: padding 4, items 4 apart, centred across.
  const ITEM = '[data-control], [data-divider], [data-cap], [data-wordmark], [data-title]';
  for (const id of ids) {
    if (id === 'saved') continue;
    const pr = P[id];
    const el = pieces[id];
    if (!pr || !el) continue;
    // Its own items, in the row they stand in; not what one of them holds.
    const items = [...el.querySelectorAll(ITEM)]
      .filter((c) => vis(c) && !c.parentElement?.closest(ITEM))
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
    const firstRow = rowsEl[0];
    // The last child, not the last row: the build line closes the menu (DSN-121).
    const last = menuEl.lastElementChild ? R(menuEl.lastElementChild) : undefined;
    add(
      `menu rows: C tall, padding 4 (n=${rowsEl.length})`,
      `${C}, 4, 4`,
      `${rowsEl.map((r) => f(r.h)).join(' ')}, ${f((firstRow?.y ?? 0) - menu.y)}, ${f(menu.b - (last?.b ?? 0))}`,
      firstRow !== undefined &&
        last !== undefined &&
        rowsEl.every((r) => near(r.h, C)) &&
        near(firstRow.y - menu.y, 4) &&
        near(menu.b - last.b, 4),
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
  // Solid is right in a browser without WebGL (webgl.ts).
  const drawn = document.createElement('canvas').getContext('webgl2') ? 'glass' : 'solid';
  add('glass mode', drawn, stageEl.inspect.mode(), stageEl.inspect.mode() === drawn);
  return rows;
}

/** Runs in the page: the opening screen on the app's stage, as rows. */
function measureOpening(): Row[] {
  const stageEl = document.querySelector<HTMLElement>('[data-stage="app"]');
  if (!stageEl) throw new Error('no app stage');
  const cs = getComputedStyle(stageEl);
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
  const hint = one('[data-hint]');
  const device = one('[data-device]');
  const more = one('[data-piece="cluster"]');
  add('open button: height T', T, f(button.h), near(button.h, T));
  add(
    'more: T × T, top 16, 8 before the open button (as before Save while reading)',
    `${T} × ${T}, 16, 8`,
    `${f(more.w)} × ${f(more.h)}, ${f(more.y)}, ${f(button.x - more.r)}`,
    near(more.w, T) && near(more.h, T) && near(more.y, 16) && near(button.x - more.r, 8),
  );
  // Nothing is dropped with a finger: it is not shown there.
  if (hint.w > 0)
    add(
      'drop hint: 16 under the card, centred on it',
      `16, ${f(card.x + card.w / 2)}`,
      `${f(hint.y - (card.y + card.h))}, ${f(hint.x + hint.w / 2)}`,
      near(hint.y - (card.y + card.h), 16) && near(hint.x + hint.w / 2, card.x + card.w / 2, 0.5),
    );
  add(
    'stays on this device: right 16, bottom 16, height T',
    `16, 16, ${T}`,
    `${f(W - device.r)}, ${f(st.height - (device.y + device.h))}, ${f(device.h)}`,
    near(W - device.r, 16) && near(st.height - (device.y + device.h), 16) && near(device.h, T),
  );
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
  // The sheets (DSN-133): paper of one height on one line, 36 apart, centred on the stage.
  add(
    'sheets: centred on the stage',
    `${W / 2}`,
    f(card.x + card.w / 2),
    near(card.x + card.w / 2, W / 2, 1),
  );
  const papers = [...stageEl.querySelectorAll('[data-card] [data-paper]')].map(R);
  const apart = papers.slice(1).map((r, i) => r.x - (papers[i]?.r ?? 0));
  add(
    `sheets: one line, one height, 36 apart (n=${papers.length})`,
    '36',
    apart.map(f).join(' / '),
    papers.length > 1 &&
      papers.every((r) => near(r.y, card.y) && near(r.h, papers[0]?.h ?? 0)) &&
      apart.every((gap) => near(gap, 36)),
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
  hasTouch,
}) => {
  await start(page);
  await expect(page.getByRole('heading', { level: 1, name: 'recto' })).toBeVisible();
  // Nothing takes focus at start: no ring shows before a key is pressed.
  await expect(page.getByRole('button', { name: 'Open a PDF' })).not.toBeFocused();
  await expect(page.getByRole('heading', { name: 'Recent files' })).toHaveCount(0);
  // Nothing is dropped with a finger.
  await expect(page.getByText('You can also drop a PDF onto this window')).toBeVisible({
    visible: !hasTouch,
  });
  await expect(page.getByText('Stays on this device')).toBeVisible();
  await settled(page);
  const rows = await page.evaluate(measureOpening);
  report('opening, 1440 × 900', rows);
  expect(rows.filter((r) => !r[3])).toEqual([]);
});

test('the opening screen has the more menu without a document; each appearance is a row away', async ({
  page,
}) => {
  await start(page);
  const more = page.getByRole('button', { name: 'More' });
  const rows = page.getByRole('menuitem');
  await more.click();
  // The device is light and the appearance follows it: night is the one look offered.
  await expect(rows).toHaveText(['Türkçe', 'Night', 'Forget everything', 'Licences']);
  await rows.filter({ hasText: 'Night' }).click();
  await expect(stage(page)).toHaveAttribute('data-theme', 'night');
  await more.click();
  await expect(rows).toHaveText([
    'Türkçe',
    'Light',
    'Same as this device',
    'Forget everything',
    'Licences',
  ]);
  await rows.filter({ hasText: 'Same as this device' }).click();
  await expect(stage(page)).toHaveAttribute('data-theme', 'day');
  await more.click();
  await expect(rows).toHaveText(['Türkçe', 'Night', 'Forget everything', 'Licences']);
  // Forget asks in a card; the sheets stay where they are behind it, and its primary steps back.
  await rows.filter({ hasText: 'Forget everything' }).click();
  const card = page.getByRole('form', { name: 'Forget everything on this device?' });
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(page.locator('[inert] [data-card]')).toHaveCount(1);
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible();
});

for (const size of ['pointer', 'touch'] as const) {
  test.describe(`${VIEWPORT[size].width} × ${VIEWPORT[size].height}`, () => {
    test.use({ viewport: VIEWPORT[size], hasTouch: size === 'touch' });

    test('the sample opens into the frame, which holds the proportions', async ({ page }) => {
      await start(page);
      await page.getByRole('button', { name: 'Open the sample' }).click();
      await sharp(page);
      await expect(stage(page)).toHaveAttribute(
        'data-glass',
        (await drawsGlass(page)) ? 'glass' : 'solid',
      );
      const title = page.locator('[data-title]');
      await expect(title).not.toHaveText('');
      await expect(title).not.toHaveText(/\.pdf$/);
      await expect(pill(page).first()).toHaveText(/^1 \/ \d+$/);
      // A fresh document whose pages fit the window starts at 100 % (DSN-105).
      expect(await zoomOf(page)).toBe(1);
      await expect(viewport(page)).toHaveAttribute('data-fit', 'none');
      await expect(pill(page).nth(1)).toHaveText(percent(1));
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
      await expect(page.getByRole('menuitem')).toHaveText([
        'Recognize text',
        'Save a copy',
        'Save a smaller copy',
        'Print',
        'Türkçe',
        // The appearance follows the device, which is light: the menu offers night alone.
        'Night',
        'Forget everything',
        'Close document',
        'Licences',
      ]);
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
  // Back from a close, the document's sheet holds the focus the document held, and shows its
  // first page.
  await expect(page.locator('[data-row="recent"]')).toBeFocused();
  await expect
    .poll(() =>
      page
        .locator('[data-row="recent"] img')
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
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
    const brand = document.querySelector('[data-piece="brand"]')?.getBoundingClientRect();
    const mode = document.querySelector('[data-piece="mode"]')?.getBoundingClientRect();
    return (mode?.left ?? 0) - (brand?.right ?? 0);
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  await title.hover();
  await expect(page.locator('[data-tip]')).toHaveText(name);
});

test('damaged, foreign and locked files show dressed states, reachable from the keyboard', async ({
  page,
  hasTouch,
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
  expect(look.h).toBe(hasTouch ? 52 : 48);
  await page.keyboard.press('Escape');
  await expect(line).toHaveCount(0);

  await drop(page, 'notes.txt', Buffer.from('Just some notes'), 'text/plain');
  await expect(page.getByRole('alert')).toHaveText(
    'notes.txt is not a PDF or a photo. Recto opens only these.',
  );
  await page.getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(line).toHaveCount(0);

  await drop(page, 'locked.pdf', fixture('encrypted-aes-128.pdf'));
  const form = page.getByRole('form', { name: 'Password required' });
  await expect(form).toBeVisible();
  await expect(form).toContainText('locked.pdf is password-protected.');
  // One primary at a time: behind the card "Open a PDF" is quiet, where and as large as it was.
  const open = page.getByRole('button', { name: 'Open a PDF' });
  await expect(open).toHaveAttribute('data-quiet', '');
  expect(await open.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)',
  );
  // The buttons are at least two controls wide ("Open" is short).
  const narrowest = await form
    .getByRole('button')
    .evaluateAll((els) => Math.min(...els.map((el) => el.getBoundingClientRect().width)));
  expect(narrowest).toBeGreaterThanOrEqual(2 * 40 + 4);
  const field = form.getByLabel('Password');
  await expect(field).toBeFocused();
  await page.keyboard.type('wrong');
  await page.keyboard.press('Enter');
  // A wrong password is the field's error: under it and tied to it.
  const error = form.getByRole('alert');
  await expect(error).toHaveText('That password did not open the file. Try again.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(
    'That password did not open the file. Try again.',
  );
  const under = await error.evaluate(
    (el, input) => el.getBoundingClientRect().top >= (input?.getBoundingClientRect().bottom ?? 0),
    await field.elementHandle(),
  );
  expect(under).toBe(true);
  await field.fill('user');
  await page.keyboard.press('Tab');
  // One file waits: its card cancels; it skips only when more wait behind it.
  await expect(form.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(form.getByRole('button', { name: 'Open' })).toBeFocused();
  await page.keyboard.press('Enter');
  await sharp(page);
  await expect(form).toHaveCount(0);

  // Its first page does not lie open on the opening screen: the sheet has no cover (DSN-133).
  await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  const recent = page.locator('[data-row="recent"]').filter({ hasText: 'locked' });
  await expect(recent.locator('[data-paper] svg')).toBeVisible();
  await expect(recent.locator('[data-paper] img')).toHaveCount(0);
});

test('a window narrower than the page at 100 % starts at fit width', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 820 });
  await start(page);
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await sharp(page);
  await expect(viewport(page)).toHaveAttribute('data-fit', 'width');
  expect(await zoomOf(page)).toBeLessThan(1);
});

test("the engine's own failure is not called a damaged file, and trying again works", async ({
  page,
}) => {
  // The engine cannot start: its module does not load, neither ahead of the open (PF-37) nor for it.
  await page.route('**/*.wasm', (route) => route.abort());
  await start(page);
  await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
  const line = page.locator('[data-notice]');
  await expect(line).toHaveAttribute('data-notice', 'engine');
  await expect(page.getByRole('alert')).toHaveText(
    'The file could not be opened. The problem is on our side, not in the file.',
  );
  // The line takes the drop hint's place, 16 under the card.
  await expect(page.locator('[data-hint]')).toHaveCount(0);
  const gap = await page.evaluate(() => {
    const card = document.querySelector('[data-card]')?.getBoundingClientRect();
    const notice = document.querySelector('[data-notice]')?.getBoundingClientRect();
    return (notice?.top ?? 0) - (card?.bottom ?? 0);
  });
  expect(gap).toBe(16);
  // Trying again opens the same file without choosing it again.
  await page.unroute('**/*.wasm');
  await line.getByRole('button', { name: 'Try again' }).click();
  await sharp(page);
  await expect(page.locator('[data-title]')).toHaveText('Long report');
});

test('the sample that did not load is tried again from its line', async ({ page }) => {
  await start(page);
  await page.route('**/sample/*.pdf', (route) => route.abort());
  await page.getByRole('button', { name: 'Open the sample' }).click();
  const line = page.locator('[data-notice]');
  await expect(line).toHaveAttribute('data-notice', 'sample');
  await expect(page.getByRole('alert')).toHaveText('The sample could not be loaded.');
  await page.unroute('**/sample/*.pdf');
  await line.getByRole('button', { name: 'Try again' }).click();
  await sharp(page);
  await expect(page.locator('[data-title]')).not.toHaveText('');
});

test('a locked file among several skips; alone it cancels', async ({ page }) => {
  await start(page);
  const locked = fixture('encrypted-aes-128.pdf');
  await dropAll(page, [
    { name: 'first.pdf', bytes: locked },
    { name: 'second.pdf', bytes: locked },
  ]);
  const form = page.getByRole('form', { name: 'Password required' });
  await expect(form).toContainText('first.pdf');
  await expect(form.getByRole('button', { name: 'Skip' })).toBeVisible();
  await form.getByRole('button', { name: 'Skip' }).click();
  await expect(form).toContainText('second.pdf');
  await expect(form.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
});

test('Save a copy hands back the unchanged file', async ({ page }) => {
  await start(page);
  const bytes = fixture('many-pages.pdf');
  // Turkish letters are kept, characters no file system takes are replaced.
  await drop(page, 'Çeyrek: rapor?.pdf', bytes);
  await sharp(page);
  // Nothing to save: everything is in the file.
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Save a copy' }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('Çeyrek- rapor-.pdf');
  const path = await saved.path();
  expect(readFileSync(path).equals(bytes)).toBe(true);
});

test.describe('in Turkish', () => {
  test.use({ locale: 'tr-TR' });

  test('the sample saves and copies under its Turkish title', async ({ page }) => {
    await withoutPickers(page);
    await page.goto('./');
    await page.getByRole('button', { name: /^Örnek belge: / }).click();
    await sharp(page);
    // A change to save: the second page turned in the pages mode.
    await page.getByRole('button', { name: 'Sayfalar', exact: true }).click();
    await page.locator('[role="option"][aria-posinset="2"]').click();
    await page.getByRole('button', { name: 'Döndür', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Kaydet', exact: true })).toBeEnabled();

    const saving = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    expect((await saving).suggestedFilename()).toBe('Recto örnek belge.pdf');
    await expect(page.getByRole('button', { name: 'Kaydedildi' })).toBeDisabled();

    const copying = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Diğer' }).click();
    await page.getByRole('menuitem', { name: 'Kopya kaydet', exact: true }).click();
    expect((await copying).suggestedFilename()).toBe('Recto örnek belge.pdf');
  });
});

test('Tab goes through the controls in visual order; Mod+O opens the picker', async ({ page }) => {
  // Heard from the first moment: Playwright takes the picker over only some time after it is first
  // asked to, and a key pressed sooner opened the browser's own, which a headless one cancels.
  page.on('filechooser', () => undefined);
  await start(page);
  // The opening screen: the top right from left to right, then the sheets.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'More' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-row="blank"]')).toBeFocused();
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
  // The frame comes once the opening screen has gone (DSN-126); its pieces are reached then.
  await page.locator('[data-piece="mode"]').waitFor();
  // The reader holds focus after an open (its pages scroll from the keyboard); then the frame
  // from left to right along the top, then the page pill at the bottom right. It draws no ring:
  // a ring round the whole window marks nothing.
  await expect(viewport(page)).toBeFocused();
  expect(await viewport(page).evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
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
  // Save is disabled while everything is in the file (DSN-110).
  expect(order).toEqual(['brand', 'mode', 'cluster', 'pill']);
  // Disabled controls say what they are and are not reached.
  await expect(page.getByRole('button', { name: 'Find' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
});

// Its own browser, launched without WebGL (launch options are per worker).
test('without WebGL the frame is solid from the same tokens, at the same rects', async ({
  playwright,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'It starts a Chromium of its own.');
  const browser = await playwright.chromium.launch({
    ...CHROMIUM,
    args: ['--disable-webgl', '--disable-3d-apis'],
  });
  try {
    const page = await browser.newPage({
      viewport: VIEWPORT.pointer,
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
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

/**
 * One frame of the screen as the page sees it in a requestAnimationFrame callback (DSN-126):
 * what is pressed and pending, the opening card, the wordmark, the frame's pieces and the
 * leaving copies, the glass drawn, the reader's pages and the zoom readout.
 */
interface Frame {
  readonly t: number;
  /** The press (or the choice of a file) has happened by this frame. */
  readonly pressed: boolean;
  /** `data-row` of the busy rows, `button` for a busy solid button. */
  readonly busy: readonly string[];
  readonly card: { readonly o: number; readonly fading: boolean } | null;
  readonly wordmark: { readonly x: number; readonly y: number; readonly o: number } | null;
  /** The pieces on the stage by name (no leaving copies): their opacity and running fade. */
  readonly pieces: Readonly<Record<string, { readonly o: number; readonly fading: boolean }>>;
  readonly leaving: readonly string[];
  readonly shapes: readonly string[];
  /** The glass canvas's opacity and whether it is fading. */
  readonly glass: { readonly o: number; readonly fading: boolean };
  /** The reader's pages: whether each can be seen, and whether it is fading in or out. */
  readonly sheets: readonly {
    readonly i: number;
    readonly seen: boolean;
    readonly fading: boolean;
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  }[];
  readonly readout: string | null;
  /** The committed zoom (`data-zoom`) and the scale the column shows on top of it. */
  readonly zoom: number | null;
  readonly scale: number;
}

/** Samples every frame (`Frame`) until `stopFrames`; `press` names the event that is the press. */
async function sampleFrames(
  page: Page,
  press: 'click' | 'change' | 'drop' = 'click',
): Promise<void> {
  await page.evaluate((press) => {
    const w = window as unknown as { __frames: unknown[]; __sampling: boolean; __pressed: boolean };
    w.__frames = [];
    w.__sampling = true;
    w.__pressed = false;
    window.addEventListener(
      press,
      () => {
        w.__pressed = true;
      },
      { capture: true, once: true },
    );
    const opacity = (el: Element) => {
      let o = 1;
      for (let e: Element | null = el; e && !e.matches('[data-stage]'); e = e.parentElement)
        o *= Number(getComputedStyle(e).opacity);
      return Math.round(o * 1000) / 1000;
    };
    // A CSS animation on it, a parent, or a child (the name block fades its name, not its
    // wordmark).
    const animated = (e: Element) => e.getAnimations().some((a) => a instanceof CSSAnimation);
    const fading = (el: Element) => {
      for (let e: Element | null = el; e && !e.matches('[data-stage]'); e = e.parentElement)
        if (animated(e)) return true;
      return [...el.children].some(animated);
    };
    const frame = (t: number) => {
      const stage = document.querySelector<HTMLElement & { inspect?: { shapes(): object } }>(
        '[data-stage="app"]',
      );
      const card = document.querySelector('[data-card]');
      const word = document.querySelector('[data-wordmark]');
      const pieces: Record<string, { o: number; fading: boolean }> = {};
      for (const el of document.querySelectorAll<HTMLElement>('[data-piece]')) {
        pieces[el.dataset.piece ?? ''] = { o: opacity(el), fading: fading(el) };
      }
      // The glass that shows: a group's own canvas where WebGL runs in software (PF-35).
      const glass =
        document.querySelector('[data-glass-group]') ??
        document.querySelector('[data-glass-canvas]');
      const viewport = document.querySelector<HTMLElement>('[data-reader-viewport]');
      const layer = viewport?.querySelector<HTMLElement>(':scope > div > div');
      const scale = /scale\(([^)]+)\)/.exec(layer?.style.transform ?? '')?.[1];
      const box = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      };
      const wr = word?.getBoundingClientRect();
      w.__frames.push({
        t,
        pressed: w.__pressed,
        busy: [...document.querySelectorAll<HTMLElement>('[aria-busy="true"]')].map(
          (el) => el.dataset.row ?? (el.dataset.button === undefined ? el.tagName : 'button'),
        ),
        card: card ? { o: opacity(card), fading: fading(card) } : null,
        wordmark: word && wr ? { x: wr.x, y: wr.y, o: opacity(word) } : null,
        pieces,
        leaving: [...document.querySelectorAll<HTMLElement>('[data-leaving]')].map(
          (el) => el.dataset.leaving ?? '',
        ),
        shapes: Object.keys(stage?.inspect?.shapes() ?? {}),
        // On a solid stage its canvas is not shown, and the pieces fade by themselves.
        glass:
          stage?.dataset.glass === 'solid'
            ? { o: 0, fading: false }
            : glass
              ? { o: opacity(glass), fading: fading(glass) }
              : { o: 1, fading: false },
        sheets: [...(viewport?.querySelectorAll<HTMLElement>('[data-page-index]') ?? [])].map(
          (el) => ({
            i: Number(el.dataset.pageIndex),
            seen: el.checkVisibility({ visibilityProperty: true }),
            fading: fading(el),
            ...box(el),
          }),
        ),
        readout:
          document.querySelector('[data-piece="pill"] button[data-cap]')?.textContent ?? null,
        zoom: viewport ? Number(viewport.dataset.zoom) : null,
        scale: scale === undefined ? 1 : Number(scale),
      });
      if (w.__sampling) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, press);
}

async function stopFrames(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __sampling: boolean };
    w.__sampling = false;
    return w.__frames;
  });
}

/** How each page of the reader arrived: quiet before its first bitmap, fading in with it. */
interface PageArrival {
  readonly i: number;
  /** The sheet's opacity when it was laid without pixels. */
  readonly quiet?: number;
  /** At its first bitmap: whether the sheet and the bitmap began to fade in, or it was hidden. */
  readonly fading?: boolean;
  readonly hidden?: boolean;
}

/** Watches the reader's pages arrive (`PageArrival`), as each change happens, not by frame. */
async function watchArrivals(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __arrivals: PageArrival[]; __watch: MutationObserver };
    w.__arrivals = [];
    const pageOf = (canvas: Element) => Number(canvas.parentElement?.dataset.pageIndex);
    const laid = (sheet: HTMLElement) => {
      const canvas = sheet.querySelector('canvas[data-layer="page"]');
      if (canvas?.getAttribute('data-state') !== 'placeholder') return;
      w.__arrivals.push({
        i: Number(sheet.dataset.pageIndex),
        quiet: Number(getComputedStyle(sheet).opacity),
      });
    };
    w.__watch = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'childList') {
          for (const node of r.addedNodes) {
            if (node instanceof HTMLElement && node.dataset.pageIndex !== undefined) laid(node);
          }
          continue;
        }
        const canvas = r.target as HTMLElement;
        if (canvas.dataset.layer !== 'page' || r.oldValue !== 'placeholder') continue;
        if (canvas.dataset.state === 'placeholder') continue;
        const sheet = canvas.parentElement;
        w.__arrivals.push({
          i: pageOf(canvas),
          fading: canvas.getAnimations().length > 0 && (sheet?.getAnimations().length ?? 0) > 0,
          hidden: sheet?.checkVisibility({ visibilityProperty: true }) === false,
        });
      }
    });
    w.__watch.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-state'],
      attributeOldValue: true,
    });
  });
}

async function arrivals(page: Page): Promise<PageArrival[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __arrivals: PageArrival[]; __watch: MutationObserver };
    w.__watch.disconnect();
    return w.__arrivals;
  });
}

/** Waits until nothing moves on the stage: the glass at rest, no animation running. */
async function still(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return el?.inspect?.settled() === true && document.getAnimations().length === 0;
  });
}

/** The frames from the press on. */
const fromPress = (frames: readonly Frame[]) => frames.filter((f) => f.pressed);
/** The reading frame's pieces (the opening screen has only its more menu's cluster). */
const FRAME_PIECES = ['brand', 'mode', 'saved', 'pill'] as const;
const hasFrame = (f: Frame) => FRAME_PIECES.some((name) => name in f.pieces);

test.describe('arriving, leaving and zooming (DSN-126)', () => {
  test('the sample answers its press in the next frame; the screens hand over by fading', async ({
    page,
  }) => {
    await start(page);
    await settled(page);
    await sampleFrames(page);
    await watchArrivals(page);
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await sharp(page);
    await still(page);
    const frames = fromPress(await stopFrames(page));
    const pages = await arrivals(page);

    // Pressed: its row is busy from the first frame after the press until the screen has left.
    expect(frames[0]?.busy).toContain('sample');
    for (const f of frames.filter((f) => f.card !== null)) expect(f.busy).toContain('sample');

    // The opening screen leaves by fading, its glass with it, once the document is open; no page
    // is there yet.
    const leaving = frames.filter((f) => f.card?.fading === true);
    expect(leaving.length).toBeGreaterThan(0);
    for (const f of leaving) {
      expect(f.glass.fading || f.glass.o === 0).toBe(true);
      expect(f.sheets).toEqual([]);
    }
    // Then the frame and the pages come in, all together, fading, with the glass; never both
    // screens, and never a page without the frame.
    expect(frames.some((f) => f.card !== null && hasFrame(f))).toBe(false);
    for (const f of frames) if (f.sheets.some((s) => s.seen)) expect(hasFrame(f)).toBe(true);
    const first = frames.find(hasFrame);
    expect(first).toBeTruthy();
    for (const name of ['brand', 'mode', 'cluster', 'saved', 'pill']) {
      expect(first?.pieces[name], name).toBeTruthy();
      expect(first?.pieces[name]?.fading, name).toBe(true);
    }
    expect(first?.glass.fading).toBe(await drawsGlass(page));
    expect(first?.sheets.length).toBeGreaterThan(0);
    for (const sheet of first?.sheets ?? []) expect(sheet.fading, `page ${sheet.i}`).toBe(true);
    // The wordmark stands where it is, whole, in every frame.
    const word = frames[0]?.wordmark;
    for (const f of frames) {
      expect(Math.abs((f.wordmark?.x ?? 0) - (word?.x ?? 0))).toBeLessThanOrEqual(0.5);
      expect(Math.abs((f.wordmark?.y ?? 0) - (word?.y ?? 0))).toBeLessThanOrEqual(0.5);
      expect(f.wordmark?.o).toBe(1);
    }
    // The first page waits as quiet paper, and fades in with its first bitmap unless the sheet
    // pressed is still on its way over it (DSN-133).
    const laid = pages.find((a) => a.i === 0 && a.quiet !== undefined);
    if (laid) expect(laid.quiet).toBeLessThanOrEqual(0.5);
    const painted = pages.find((a) => a.i === 0 && a.fading !== undefined);
    expect(painted?.fading === true || painted?.hidden === true).toBe(true);
  });

  test('pages that arrive while scrolling fast fade in as they are painted', async ({ page }) => {
    await start(page);
    await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
    await sharp(page);
    await still(page);
    await watchArrivals(page);
    await viewport(page).evaluate(async (el) => {
      for (let i = 0; i < 40; i++) {
        el.scrollTop += el.clientHeight * 1.5;
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
    });
    await expect(
      viewport(page).locator('canvas[data-layer="page"][data-state="placeholder"]'),
    ).toHaveCount(0, {
      timeout: 30_000,
    });
    const painted = (await arrivals(page)).filter((a) => a.fading !== undefined);
    expect(painted.length).toBeGreaterThan(2);
    for (const a of painted)
      expect(a.fading === true || a.hidden === true, `page ${a.i}`).toBe(true);
  });

  test('a pressed sheet grows into the page, and the page goes back to its sheet (DSN-133)', async ({
    page,
  }) => {
    await start(page);
    // The boxes a copy of a sheet passes through, in either screen's flight layer.
    await page.evaluate(() => {
      const w = window as unknown as { __flown: number[] };
      w.__flown = [];
      const look = () => {
        const copy = document.querySelector('[data-landing] > *, [data-flight] > *');
        if (copy) w.__flown.push(copy.getBoundingClientRect().width);
        requestAnimationFrame(look);
      };
      look();
    });
    const flown = () =>
      page.evaluate(() => (window as unknown as { __flown: number[] }).__flown.splice(0));
    const sample = page.locator('[data-row="sample"] [data-paper]');
    const small = (await sample.boundingBox())?.width ?? 0;
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await sharp(page);
    await still(page);
    const up = await flown();
    expect(Math.abs((up[0] ?? 0) - small)).toBeLessThan(8);
    expect(Math.max(...up)).toBeGreaterThan(small * 1.5);
    await expect(page.locator('[data-flight] > *')).toHaveCount(0);

    await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.getByRole('button', { name: 'Open the sample' })).toBeFocused();
    await still(page);
    const down = await flown();
    expect(down[0] ?? 0).toBeGreaterThan(small * 1.5);
    expect(Math.abs((down.at(-1) ?? 0) - small)).toBeLessThan(8);
    await expect(page.locator('[data-landing] > *')).toHaveCount(0);
    await expect(sample).toBeVisible();
  });

  test('a file chosen, dropped or reopened keeps its control pressed until it is open', async ({
    page,
  }) => {
    await start(page);
    // Dropped: "Open a PDF" waits for it.
    await sampleFrames(page, 'drop');
    await drop(page, 'Report.pdf', fixture('markdown-source.pdf'));
    await sharp(page);
    let frames = fromPress(await stopFrames(page));
    const waited = frames.filter((f) => f.card !== null && f.busy.includes('button'));
    expect(waited.length).toBeGreaterThan(0);
    const from = frames.indexOf(waited[0] as Frame);
    for (const f of frames.slice(from).filter((f) => f.card !== null))
      expect(f.busy).toContain('button');

    // Reopened from Recents: its row, from the frame after the press.
    await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.locator('[data-row="recent"]')).toHaveCount(1);
    await still(page);
    await sampleFrames(page);
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-row="recent"]').click();
    await (await chooser).setFiles({
      name: 'Report.pdf',
      mimeType: 'application/pdf',
      buffer: fixture('markdown-source.pdf'),
    });
    await sharp(page);
    frames = fromPress(await stopFrames(page));
    expect(frames[0]?.busy).toContain('recent');
    for (const f of frames.filter((f) => f.card !== null)) expect(f.busy).toContain('recent');

    // Chosen through "Open a PDF": the button, from the frame after the choice.
    await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
    await still(page);
    await sampleFrames(page, 'change');
    const picker = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Open a PDF' }).click();
    await (await picker).setFiles({
      name: 'Other.pdf',
      mimeType: 'application/pdf',
      buffer: fixture('images.pdf'),
    });
    await sharp(page);
    frames = fromPress(await stopFrames(page));
    expect(frames[0]?.busy).toContain('button');
    for (const f of frames.filter((f) => f.card !== null)) expect(f.busy).toContain('button');
  });

  test('closing fades the pages, pieces and glass out together; nothing stays behind', async ({
    page,
  }) => {
    await start(page);
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await sharp(page);
    await still(page);
    await page.locator('[data-piece="cluster"] [aria-haspopup="menu"]').click();
    await page.locator('[data-piece="menu"]').waitFor();
    await still(page);
    await sampleFrames(page);
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.locator('[data-card]')).toBeVisible();
    await still(page);
    const frames = fromPress(await stopFrames(page));

    // The document leaves by fading: its pieces and pages in the same frames, the glass too.
    const going = frames.filter((f) => f.card === null && hasFrame(f));
    expect(going.length).toBeGreaterThan(0);
    for (const f of going) {
      for (const name of FRAME_PIECES) expect(f.pieces[name]?.fading, name).toBe(true);
      expect(f.sheets.length).toBeGreaterThan(0);
    }
    expect(frames.findLastIndex(hasFrame)).toBe(frames.findLastIndex((f) => f.sheets.length > 0));
    // Over the opening screen nothing of the document shows: no piece, copy, page or glass.
    // The glass is drawn after this sampler in a frame, so the shapes it lists are the last
    // frame's: in the card's first frame they may still be the document's, under a glass
    // canvas that has not begun to show.
    const card = frames.filter((f) => f.card !== null);
    for (const [i, f] of card.entries()) {
      expect(hasFrame(f)).toBe(false);
      expect(f.leaving).toEqual([]);
      expect(f.sheets).toEqual([]);
      if (i === 0) expect(f.glass.o).toBeLessThan(0.05);
      else expect(f.shapes.filter((name) => name !== 'cluster')).toEqual([]);
    }
  });

  /** Whether the readout says the zoom the pages show, clamped to the limits, in this frame. */
  const readsShown = (f: Frame) => {
    const shown = Math.min(5, Math.max(0.25, (f.zoom ?? 1) * f.scale));
    return f.readout === percent(shown);
  };

  test('the readout follows a wheel zoom and a pinch in every frame', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await sharp(page);
    await still(page);
    const box = await viewport(page).boundingBox();
    if (!box) throw new Error('no viewport');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.4);

    // Five notches of Mod and the wheel.
    await sampleFrames(page);
    await page.keyboard.down('Control');
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(() => zoomOf(page)).toBeGreaterThan(2);
    await still(page);
    let frames = await stopFrames(page);
    expect(frames.some((f) => f.scale > 1.2)).toBe(true);
    for (const f of frames)
      expect(readsShown(f), `${f.readout} at ${f.zoom} × ${f.scale}`).toBe(true);
    // A trackpad pinch out: small wheel deltas with Mod, followed as they come.
    await sampleFrames(page);
    await page.keyboard.down('Control');
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 6.5);
    await page.keyboard.up('Control');
    await still(page);
    frames = await stopFrames(page);
    expect(frames.some((f) => f.scale < 0.95)).toBe(true);
    for (const f of frames)
      expect(readsShown(f), `${f.readout} at ${f.zoom} × ${f.scale}`).toBe(true);
  });

  test('the zoom capsule glides to its zoom about the point in view', async ({ page }) => {
    await start(page);
    await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
    await sharp(page);
    // 150 %, in the middle of the file.
    await pill(page).nth(1).click();
    await pill(page).nth(1).click();
    await expect.poll(() => zoomOf(page)).toBeCloseTo(1.5, 6);
    await scrollToPage(page, 20);
    await still(page);
    const centre = () =>
      viewport(page).evaluate((el) => {
        const view = el.getBoundingClientRect();
        const x = view.left + view.width / 2;
        const y = view.top + view.height / 2;
        for (const sheet of el.querySelectorAll<HTMLElement>('[data-page-index]')) {
          const r = sheet.getBoundingClientRect();
          if (y >= r.top && y <= r.bottom)
            return {
              i: Number(sheet.dataset.pageIndex),
              x: (x - r.left) / r.width,
              y: (y - r.top) / r.height,
            };
        }
        return null;
      });
    const before = await centre();
    expect(before).toBeTruthy();

    await sampleFrames(page);
    await pill(page).nth(1).click();
    await expect.poll(() => zoomOf(page)).toBeCloseTo(0.75, 6);
    await still(page);
    const frames = fromPress(await stopFrames(page));
    // The zoom shown moves from 150 % to 75 % on the notch's spring, never by a jump.
    const track = frames.map((f) => ({ t: f.t, v: Math.log((f.zoom ?? 1) * f.scale) }));
    const distance = Math.log(1.5 / 0.75);
    expect(Math.abs((track[0]?.v ?? 0) - Math.log(1.5))).toBeLessThan(distance * 0.25);
    expect(new Set(track.map((p) => p.v.toFixed(3))).size).toBeGreaterThanOrEqual(4);
    const omega = (2 * Math.PI) / 0.28;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1] as { t: number; v: number };
      const b = track[i] as { t: number; v: number };
      const dt = (b.t - a.t) / 1000 + 1 / 60;
      expect(Math.abs(b.v - a.v)).toBeLessThanOrEqual(omega * distance * dt + 0.01);
    }
    for (const f of frames)
      expect(readsShown(f), `${f.readout} at ${f.zoom} × ${f.scale}`).toBe(true);
    // At rest the same point of the same page is at the centre.
    const after = await centre();
    expect(after?.i).toBe(before?.i);
    expect(after?.x ?? 0).toBeCloseTo(before?.x ?? 0, 2);
    expect(after?.y ?? 0).toBeCloseTo(before?.y ?? 0, 2);
  });
});

test.describe('home, with documents open (DSN-137)', () => {
  const sheets = (page: Page) => page.locator('[data-row="recent"]');
  const wordmark = (page: Page) => page.getByRole('button', { name: 'recto: Home' });
  const closeRow = async (page: Page) => {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Close document' }).click();
  };
  /** Turns the second page of the document on screen: a change to save. */
  const turnPage = async (page: Page) => {
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.locator('[role="option"][aria-posinset="2"]').click();
    await page.getByRole('button', { name: 'Rotate', exact: true }).click();
    await page.getByRole('button', { name: 'Read', exact: true }).click();
  };

  /** Lists `count` files as opened before, the newest first, without covers. */
  async function listFiles(page: Page, count: number): Promise<void> {
    await start(page);
    await page.evaluate(async (count) => {
      const open = indexedDB.open('recto2:recents:v1');
      await new Promise((resolve) => (open.onsuccess = resolve));
      const tx = open.result.transaction('entries', 'readwrite');
      for (let i = 0; i < count; i++) {
        const name = i === 7 ? 'Kira Sözleşmesi 2026.pdf' : `Document number ${i + 1}.pdf`;
        tx.objectStore('entries').put({
          id: `e${i}`,
          name,
          size: 1000 + i,
          pages: i + 1,
          openedAt: Date.now() - i * 3_600_000,
        });
      }
      await new Promise((resolve) => (tx.oncomplete = resolve));
      open.result.close();
    }, count);
    await page.reload();
    await expect(sheets(page)).toHaveCount(count);
  }

  test('the wordmark lays the document down open; its sheet brings it back as it was left', async ({
    page,
  }) => {
    await start(page);
    await drop(page, 'Long report.pdf', fixture('many-pages.pdf'));
    await sharp(page);
    await turnPage(page);
    await expect(viewport(page)).toBeVisible();
    await page.keyboard.press('Control+Equal');
    await scrollToPage(page, 5);
    await expect(pill(page).first()).toHaveText('6 / 400');
    await still(page);
    const zoom = await zoomOf(page);
    const word = await wordmark(page).locator('span').boundingBox();

    await wordmark(page).focus();
    await expect(page.locator('[data-tip]')).toHaveCount(0);
    await wordmark(page).click();
    const sheet = sheets(page);
    await expect(sheet).toBeFocused();
    await expect(sheet).toHaveAccessibleName('Long report, Not saved · 400 pages');
    await still(page);
    // The wordmark stands where it stood; the sample is a quiet line now.
    const plain = await page.locator('[data-wordmark] span').boundingBox();
    expect(Math.abs((plain?.x ?? 0) - (word?.x ?? 0))).toBeLessThanOrEqual(0.5);
    expect(Math.abs((plain?.y ?? 0) - (word?.y ?? 0))).toBeLessThanOrEqual(0.5);
    await expect(page.locator('[data-row="sample"] [data-paper]')).toHaveCount(0);

    await page.keyboard.press('Enter');
    await sharp(page, 5);
    await expect(pill(page).first()).toHaveText('6 / 400');
    expect(await zoomOf(page)).toBeCloseTo(zoom, 6);
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    // Its undo step is still there, and nothing under it.
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
    await page.keyboard.press('Control+z');
    await expect(page.locator('[role="option"]').first()).toBeVisible();
  });

  test("the browser's Back goes home and Forward returns; so does Escape", async ({ page }) => {
    await start(page);
    await drop(page, 'Report.pdf', fixture('markdown-source.pdf'));
    await sharp(page);
    await still(page);
    await page.goBack();
    await expect(sheets(page)).toBeFocused();
    await expect(sheets(page)).toHaveAccessibleName('Report, Open · 2 pages');
    await still(page);
    await page.goForward();
    await sharp(page);
    await still(page);
    await wordmark(page).click();
    await expect(sheets(page)).toBeFocused();
    await still(page);
    await page.keyboard.press('Escape');
    await sharp(page);
    await still(page);
    // Home is one step back however often a person has been there and back.
    await page.goBack();
    await expect(sheets(page)).toBeFocused();
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('several documents stay open; closing one with changes asks first', async ({
    page,
    hasTouch,
  }) => {
    await start(page);
    await dropAll(page, [
      { name: 'First.pdf', bytes: fixture('markdown-source.pdf') },
      { name: 'Second.pdf', bytes: fixture('images.pdf') },
    ]);
    await sharp(page);
    await expect(page.locator('[data-title]')).toHaveText('First');
    await turnPage(page);
    await still(page);
    await wordmark(page).click();
    await expect(sheets(page)).toHaveCount(2);
    // The one shown last is first; the other, never shown, has its cover too.
    await expect(sheets(page).nth(0)).toHaveAccessibleName('First, Not saved · 2 pages');
    await expect(sheets(page).nth(1)).toHaveAccessibleName(/^Second, Open/);
    await still(page);
    await sheets(page).nth(1).click();
    await expect(page.locator('[data-title]')).toHaveText('Second');
    await sharp(page);
    await still(page);
    // Its change is First's own: Second has nothing to save.
    await expect(page.getByRole('button', { name: 'Saved' })).toBeDisabled();
    await closeRow(page);
    await expect(sheets(page).filter({ hasText: 'Second' })).toBeFocused();
    await expect(sheets(page).nth(0)).toHaveAccessibleName('First, Not saved · 2 pages');
    await still(page);

    // Closing First from its corner (a finger holds the sheet for it: the key here) asks; Escape
    // keeps it.
    const card = page.getByRole('form', { name: 'Close First without saving?' });
    if (hasTouch) {
      await sheets(page).nth(0).focus();
      await page.keyboard.press('Delete');
    } else {
      await sheets(page).nth(0).hover();
      await page.getByRole('button', { name: 'Close First' }).click();
    }
    await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(sheets(page).nth(0)).toHaveAccessibleName('First, Not saved · 2 pages');
    // The sheet that asked has the focus again.
    await expect(sheets(page).nth(0)).toBeFocused();
    await page.keyboard.press('Delete');
    await card.getByRole('button', { name: 'Close', exact: true }).click();
    // Closed, both are files that were opened.
    await expect(page.locator('[data-open]')).toHaveCount(0);
    await expect(sheets(page)).toHaveCount(2);
  });

  test('a press on the wordmark counts while the document is still coming in', async ({ page }) => {
    await start(page);
    // Its way in held long: the press lands in the middle of it.
    await page.addStyleTag({
      content: '[data-phase="arriving"] * { animation-duration: 20s !important }',
    });
    await drop(page, 'Report.pdf', fixture('markdown-source.pdf'));
    await wordmark(page).click();
    await expect(sheets(page)).toBeFocused();
    await expect(sheets(page)).toHaveAccessibleName('Report, Open · 2 pages');
  });

  test('a file dropped while the document leaves is shown, not the opening screen', async ({
    page,
  }) => {
    await start(page);
    await drop(page, 'First.pdf', fixture('markdown-source.pdf'));
    await sharp(page);
    await still(page);
    // Its way out held still: the drop lands in the middle of it.
    await page.addStyleTag({
      content: '[data-phase="leaving"] * { animation-duration: 2s !important }',
    });
    await closeRow(page);
    await expect(page.locator('[inert][data-phase="leaving"]')).toHaveCount(1);
    await drop(page, 'Second.pdf', fixture('images.pdf'));
    await expect(page.locator('[data-title]')).toHaveText('Second');
    await expect(page.locator('[data-phase]')).toHaveCount(0);
    await sharp(page);
    await expect(page.locator('[data-title]')).toHaveText('Second');
    // First closed as asked: home has it as a file, and Second open.
    await wordmark(page).click();
    await expect(sheets(page)).toHaveCount(2);
    await expect(page.locator('[data-open]')).toHaveCount(1);
  });

  for (const size of ['pointer', 'touch'] as const) {
    for (const count of [3, 8, 20, 60]) {
      test(`${count} files at ${VIEWPORT[size].width}: one grid, clear of the bar`, async ({
        browser,
        baseURL,
      }) => {
        const context = await browser.newContext({
          viewport: VIEWPORT[size],
          hasTouch: size === 'touch',
          locale: 'en-US',
          ...(baseURL === undefined ? {} : { baseURL }),
        });
        const page = await context.newPage();
        await listFiles(page, count);
        await still(page);
        const at = await sheets(page).evaluateAll((els) =>
          els.map((el) => {
            const paper = el.querySelector('[data-paper]')?.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            return { x: r.left, y: r.top, w: r.width, h: r.height, foot: paper?.bottom ?? 0 };
          }),
        );
        const bar = await page.locator('[data-button]').boundingBox();
        const rows = [...new Set(at.map((a) => a.y))];
        const columns = at.filter((a) => a.y === at[0]?.y).length;
        expect(new Set(at.map((a) => `${a.w}×${a.h}`)).size).toBe(1);
        // Papers of a row on one line, rows as far apart as each other, and columns too.
        for (const y of rows) {
          expect(new Set(at.filter((a) => a.y === y).map((a) => a.foot)).size).toBe(1);
        }
        const gaps = (list: readonly number[]) =>
          new Set(list.slice(1).map((v, i) => Math.round(v - (list[i] ?? 0))));
        expect(gaps(rows).size).toBeLessThanOrEqual(1);
        expect(gaps(at.slice(0, columns).map((a) => a.x)).size).toBeLessThanOrEqual(1);
        expect(at[0]?.y ?? 0).toBeGreaterThanOrEqual((bar?.y ?? 0) + (bar?.height ?? 0) + 16);
        // The field to find one stands there once they are many.
        await expect(page.locator('[data-names-field]')).toHaveCount(count >= 13 ? 1 : 0);
        const scrolls = await page.locator('[data-shelf]').getAttribute('data-shelf');
        if (count === 60) expect(scrolls).toBe('scrolls');
        if (count <= 8) expect(scrolls).toBe('fits');
        // Scrolled to its end, the last sheet is whole, and so are the quiet lines after it.
        await page.locator('[data-shelf]').evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        await expect(sheets(page).last()).toBeInViewport({ ratio: 1 });
        await expect(page.getByText('Stays on this device')).toBeInViewport({ ratio: 1 });
        await context.close();
      });
    }
  }

  test('typing finds a file by its name; a file leaves the list and stays away', async ({
    page,
  }) => {
    await listFiles(page, 9);
    const field = page.locator('[data-names-field]');
    await expect(field).toHaveCount(0);
    const place = () =>
      sheets(page)
        .first()
        .evaluate((el) => el.getBoundingClientRect().toJSON() as object);
    const first = await place();
    await page.keyboard.type('sozles');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('sozles');
    await expect(sheets(page)).toHaveCount(1);
    await expect(sheets(page)).toHaveAccessibleName(/^Kira Sözleşmesi 2026/);
    // It stands where the first one stood, as large.
    expect(await place()).toEqual(first);
    await page.keyboard.type('x');
    await expect(page.getByRole('status').filter({ hasText: 'No file' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheets(page)).toHaveCount(9);
    await expect(field).toHaveCount(0);

    // The arrows go through the grid by its rows and columns.
    await sheets(page).first().focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(sheets(page).nth(6)).toBeFocused();
    await page.keyboard.press('Delete');
    await expect(sheets(page)).toHaveCount(8);
    await expect(page.locator('[data-entry="e6"]')).toHaveCount(0);
    // The one that takes its place has the focus.
    await expect(page.locator('[data-entry="e7"]')).toBeFocused();
    await page.reload();
    await expect(sheets(page)).toHaveCount(8);
  });

  test('a finger that holds a sheet shows its corner, and does not open it', async ({
    browser,
    browserName,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: VIEWPORT.touch,
      hasTouch: true,
      // Firefox has no such window.
      isMobile: browserName !== 'firefox',
      locale: 'en-US',
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const page = await context.newPage();
    await listFiles(page, 3);
    await still(page);
    const box = await sheets(page).nth(1).boundingBox();
    if (!box) throw new Error('no sheet');
    const touch = await touches(page);
    await touch('touchStart', [{ x: box.x + box.width / 2, y: box.y + 80 }]);
    const corner = page.getByRole('button', { name: 'Remove Document number 2 from the list' });
    await expect(corner).toHaveCSS('opacity', '1');
    await touch('touchEnd', []);
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
    await corner.tap();
    await expect(sheets(page)).toHaveCount(2);
    await context.close();
  });
});

test.afterAll(() => {
  if (total) console.log(`\n${total} checks measured`);
});
