// The system page measured against the proportion system (DSN-101, DSN-103): every piece, control,
// gap and glass shape on the built app, at desktop and tablet size and in each dock, plus the
// state sheet and the glass's fallbacks. A port of the shell prototype's measuring script.
import { expect, type Page, test } from '@playwright/test';

import { CHROMIUM } from './chromium';
import { drawsGlass, NO_WEBGL } from './webgl';

type Size = 'pointer' | 'touch';
type Dock = 'left' | 'bottom' | 'right';
type Row = [check: string, expected: string, measured: string, ok: boolean];

interface Scenario {
  name: string;
  size: Size;
  dock: Dock;
  menu?: boolean;
}

const VIEWPORT: Record<Size, { width: number; height: number }> = {
  pointer: { width: 1500, height: 1000 },
  touch: { width: 1240, height: 920 },
};

const SCENARIOS: Scenario[] = (['pointer', 'touch'] as const).flatMap((size) => [
  ...(['left', 'bottom', 'right'] as const).map((dock) => ({
    name: `${size}, rail ${dock}, pen flyout`,
    size,
    dock,
  })),
  { name: `${size}, more menu`, size, dock: 'left' as const, menu: true },
]);

let total = 0;

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
});

/** Opens the system page at a size and dock and waits for every spring to rest. */
async function open(page: Page, size: Size, dock: Dock): Promise<void> {
  await page.addInitScript((d) => localStorage.setItem('recto2:rail-dock', d), dock);
  await page.goto('./#system');
  await page.locator('[data-stage="frame"]').waitFor();
  if (size === 'touch') await page.click('[data-switch="touch"]');
  await expect(page.locator('[data-stage="frame"]')).toHaveAttribute('data-size', size);
  await settled(page);
}

async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="frame"]',
    );
    return el?.inspect?.settled() === true;
  });
}

/** Runs in the page: reads the frame stage and returns its rows. */
function measure(): Row[] {
  interface Inspect {
    shapes(): Record<string, { cx: number; cy: number; hw: number; hh: number; r: number }>;
    optical: number;
    shadow: { y: number; blur: number; spread: number };
    mode(): string;
  }
  const stageEl = document.querySelector<HTMLElement & { inspect: Inspect }>(
    '[data-stage="frame"]',
  );
  if (!stageEl) throw new Error('no frame stage');
  const cs = getComputedStyle(stageEl);
  const C = Number.parseFloat(cs.getPropertyValue('--C'));
  const T = Number.parseFloat(cs.getPropertyValue('--T'));
  const D = Number.parseFloat(cs.getPropertyValue('--D'));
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
  const railBox = P.rail as Box;
  const button = one('[data-button]');
  const exp = R(button);
  const brand = R(one('[data-brand]'));

  // 1. Thickness and radius of every piece.
  for (const id of ['mode', 'cluster', 'pill', 'rail', 'flyout']) {
    const p = P[id];
    const el = pieces[id];
    if (!p || !el) continue;
    const t = Math.min(p.w, p.h);
    add(`${id}: thickness = T`, T, f(t), near(t, T));
    const br = radius(el, p.w);
    add(`${id}: radius = T/2`, T / 2, f(br), near(br, T / 2));
  }
  add('button: height = T (solid, not glass)', T, f(exp.h), near(exp.h, T));
  const bbr = radius(button, exp.w);
  add('button: radius = T/2', T / 2, f(bbr), near(bbr, T / 2));
  // One shadow recipe for glass and solid pieces: the solid button's CSS shadow is the engine's.
  {
    const o = stageEl.inspect.shadow;
    const bs = getComputedStyle(button).boxShadow;
    const want = `0px ${o.y}px ${o.blur}px ${o.spread}px`;
    add(
      'solid shadow = glass shadow recipe',
      want,
      bs.replace(/rgba?\([^)]*\)\s*/, '').trim(),
      bs.includes(want),
    );
  }
  add('brand block: height = T', T, f(brand.h), near(brand.h, T));
  const same = [railBox.w < railBox.h ? railBox.w : railBox.h, mode.h, pill.h, cluster.h];
  if (P.flyout) same.push(P.flyout.h);
  add(
    'rail width = mode h = flyout h = page pill h = cluster h',
    T,
    same.map(f).join(' / '),
    same.every((v) => near(v, T)),
  );

  // 2. Every control: C by C, radius C/2; icons 22 centred; swatches 24; width samples.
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
  const badP = pucks.filter((p) => !near(R(p).w, C) || !near(R(p).h, C));
  add(
    `selection fills: circles of C (n=${pucks.length})`,
    C,
    badP.length ? `${badP.length} off` : `all ${C}`,
    badP.length === 0 && pucks.length > 0,
  );
  let puckOff = 0;
  for (const p of pucks) {
    const pr = R(p);
    const host = p.parentElement;
    const on = [...(host?.querySelectorAll('[data-control]') ?? [])].filter(vis).some((c) => {
      const cr = R(c);
      return near(cr.x, pr.x, 0.05) && near(cr.y, pr.y, 0.05);
    });
    if (!on) puckOff++;
  }
  add(
    'selection fills: concentric with their control',
    '0 px',
    puckOff ? `${puckOff} off` : '0 px',
    puckOff === 0,
  );
  const icons = ctls
    .map((c) => [c, c.querySelector('svg[data-icon]')] as const)
    .filter((pair): pair is readonly [HTMLElement, SVGSVGElement] => pair[1] !== null);
  const inset = (C - 22) / 2;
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
  const firstIcon = icons[0]?.[1];
  const strokePx = firstIcon
    ? (Number.parseFloat(getComputedStyle(firstIcon).strokeWidth) * 22) / 24
    : 0;
  add('icon stroke (rendered)', '2 px', `${f(strokePx)} px`, near(strokePx, 2));
  if (pieces.flyout) {
    const dots = [...pieces.flyout.querySelectorAll('[data-swatch]')];
    add(
      'swatches: 24 px discs',
      '24×24 ×4',
      dots.map((d) => `${f(R(d).w)}×${f(R(d).h)}`).join(' '),
      dots.length === 4 && dots.every((d) => near(R(d).w, 24) && near(R(d).h, 24)),
    );
    const lns = [...pieces.flyout.querySelectorAll('[data-width-sample]')];
    add(
      'width samples: 22 long, 2/4/7 thick',
      '22×2 22×4 22×7',
      lns.map((d) => `${f(R(d).w)}×${f(R(d).h)}`).join(' '),
      lns.length === 3 && lns.every((d, i) => near(R(d).w, 22) && near(R(d).h, [2, 4, 7][i] ?? 0)),
    );
  }

  // 3. Inside pieces: padding 4, items 4 apart, dividers in 4 + 1 + 4 slots, centred across.
  for (const id of ['mode', 'cluster', 'pill', 'rail', 'flyout']) {
    const pr = P[id];
    const el = pieces[id];
    if (!pr || !el) continue;
    const vertical = pr.h > pr.w;
    // The laid-out items: controls, dividers and capsules (not the selection fills, nor a
    // popup's focus guards).
    const items = [...el.children]
      .filter((c) => c.matches('[data-control], [data-divider], [data-cap]') && vis(c))
      .map((c) => ({ el: c as HTMLElement, r: R(c) }));
    items.sort((a, b) => (vertical ? a.r.y - b.r.y : a.r.x - b.r.x));
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) continue;
    const a0 = (it: { r: Box }) => (vertical ? it.r.y : it.r.x);
    const a1 = (it: { r: Box }) => (vertical ? it.r.b : it.r.r);
    const gaps = [a0(first) - (vertical ? pr.y : pr.x)];
    for (let i = 1; i < items.length; i++) {
      gaps.push(a0(items[i] as { r: Box }) - a1(items[i - 1] as { r: Box }));
    }
    gaps.push((vertical ? pr.b : pr.r) - a1(last));
    add(
      `${id}: padding 4, gaps 4 along (${items.length} items)`,
      '4 …',
      gaps.map(f).join(' '),
      gaps.every((g) => near(g, 4)),
    );
    const cross = items.map((it) =>
      vertical ? it.r.x + it.r.w / 2 - (pr.x + pr.w / 2) : it.r.y + it.r.h / 2 - (pr.y + pr.h / 2),
    );
    add(
      `${id}: items centred across`,
      '0',
      cross.every((c) => near(c, 0)) ? '0' : cross.map(f).join(' '),
      cross.every((c) => near(c, 0)),
    );
    for (const it of items.filter((x) => x.el.dataset.divider !== undefined)) {
      const len = vertical ? it.r.w : it.r.h;
      const th = vertical ? it.r.h : it.r.w;
      add(
        `${id}: divider length C−16, 1 px`,
        `${D} × 1`,
        `${f(len)} × ${f(th)}`,
        near(len, D) && near(th, 1),
      );
      const bg = getComputedStyle(it.el).backgroundColor;
      const alpha = Number.parseFloat(/[\d.]+\)$/.exec(bg)?.[0] ?? '1');
      add(`${id}: divider ink at 12 %`, '0.12', f(alpha), near(alpha, 0.12));
    }
  }

  // 4. Between pieces 8, to the stage edge 16.
  const W = st.width;
  const H = st.height;
  add('mode pill: top 16', 16, f(mode.y), near(mode.y, 16));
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
  add(
    'brand: left 16, top 16',
    '16, 16',
    `${f(brand.x)}, ${f(brand.y)}`,
    near(brand.x, 16) && near(brand.y, 16),
  );
  const dock = railBox.h > railBox.w ? (railBox.x < W / 2 ? 'left' : 'right') : 'bottom';
  const railEdge = dock === 'left' ? railBox.x : dock === 'right' ? W - railBox.r : H - railBox.b;
  add(`rail (${dock}): to its edge 16`, 16, f(railEdge), near(railEdge, 16));
  const off = dock === 'bottom' ? railBox.x : railBox.y;
  add(`rail (${dock}): offset on the u grid`, 'multiple of 4', f(off), near(off % 4, 0));
  const all = [...Object.values(P), exp, brand];
  const closest = Math.min(...all.flatMap((b) => [b.x, b.y, W - b.r, H - b.b]));
  add('nothing closer than 16 to the stage edge', '≥ 16', f(closest), closest >= 16 - 0.01);

  const fly = P.flyout;
  if (fly) {
    const g =
      dock === 'left'
        ? fly.x - railBox.r
        : dock === 'right'
          ? railBox.x - fly.r
          : railBox.y - fly.b;
    add('flyout → rail: 8', 8, f(g), near(g, 8));
    const opener = R(one('[data-piece="rail"] [aria-expanded="true"]'));
    if (dock === 'bottom') {
      if (fly.w >= railBox.w) {
        const d = fly.x + fly.w / 2 - (railBox.x + railBox.w / 2);
        add(
          'flyout centred on rail (longer than rail)',
          '≤ 0.5',
          f(Math.abs(d)),
          Math.abs(d) <= 0.5,
        );
      } else {
        const a = fly.x - railBox.x;
        const b = railBox.r - fly.r;
        add(
          'flyout within rail ends (start, end inset)',
          '≥ 0, ≥ 0',
          `${f(a)}, ${f(b)}`,
          a >= -0.01 && b >= -0.01,
        );
      }
      const e = Math.min(fly.x, W - fly.r);
      add('flyout ≥ 16 from stage edges', '≥ 16', f(e), e >= 16 - 0.01);
    } else {
      const d = fly.y + fly.h / 2 - (opener.y + opener.h / 2);
      add('flyout centre line = opener centre line', '≤ 0.5', f(Math.abs(d)), Math.abs(d) <= 0.5);
    }
    const hitAny = [mode, cluster, pill].some(
      (o) => !(o.r <= fly.x || o.x >= fly.r || o.b <= fly.y || o.y >= fly.b),
    );
    add('flyout clear of other pieces', 'no overlap', hitAny ? 'overlap' : 'clear', !hitAny);
  }

  const m = P.menu;
  const menuEl = pieces.menu;
  if (m && menuEl) {
    add(
      'menu → cluster: 8 below, flush right',
      '8, 0',
      `${f(m.y - cluster.b)}, ${f(m.r - cluster.r)}`,
      near(m.y - cluster.b, 8) && near(m.r - cluster.r, 0),
    );
    add('menu: width (one menu width, multiple of u)', '240', f(m.w), near(m.w, 240));
    const br = radius(menuEl, m.w);
    add('menu: radius T/2', T / 2, f(br), near(br, T / 2));
    const kids = [...menuEl.children]
      .filter(vis)
      .map((c) => ({ el: c, r: R(c) }))
      .sort((a, b) => a.r.y - b.r.y);
    const rowsEl = kids.filter((k) => k.el.dataset.row !== undefined);
    add(
      `menu rows: height C (n=${rowsEl.length})`,
      C,
      [...new Set(rowsEl.map((k) => f(k.r.h)))].join(' '),
      rowsEl.length > 0 && rowsEl.every((k) => near(k.r.h, C)),
    );
    add(
      'menu rows: padding 4 each side',
      '4, 4',
      [...new Set(rowsEl.map((k) => `${f(k.r.x - m.x)}, ${f(m.r - k.r.r)}`))].join(' / '),
      rowsEl.every((k) => near(k.r.x - m.x, 4) && near(m.r - k.r.r, 4)),
    );
    const firstKid = kids[0];
    const lastKid = kids[kids.length - 1];
    if (firstKid && lastKid) {
      const gaps = [firstKid.r.y - m.y];
      for (let i = 1; i < kids.length; i++) {
        gaps.push((kids[i] as { r: Box }).r.y - (kids[i - 1] as { r: Box }).r.b);
      }
      gaps.push(m.b - lastKid.r.b);
      add(
        'menu: padding 4, rows 4 apart, divider 4 + 1 + 4',
        '4 …',
        gaps.map(f).join(' '),
        gaps.every((g) => near(g, 4)),
      );
    }
    for (const k of kids.filter((x) => x.el.dataset.divider !== undefined)) {
      add(
        'menu divider: 1 px, inset 12',
        '1, 12, 12',
        `${f(k.r.h)}, ${f(k.r.x - m.x)}, ${f(m.r - k.r.r)}`,
        near(k.r.h, 1) && near(k.r.x - m.x, 12) && near(m.r - k.r.r, 12),
      );
    }
    const icol = rowsEl.map((k) => {
      const svg = k.el.querySelector('svg');
      if (!svg) return Number.NaN;
      const i = R(svg);
      return i.x + i.w / 2 - k.r.x;
    });
    add(
      'menu: icon column C wide (icon centred in it)',
      C / 2,
      [...new Set(icol.map(f))].join(' '),
      icol.every((v) => near(v, C / 2)),
    );
    const name = menuEl.querySelector('[data-row] span');
    const ns = name ? getComputedStyle(name) : null;
    add(
      'menu text: 16/20, 500',
      '16/20 500',
      ns
        ? `${Number.parseFloat(ns.fontSize)}/${Number.parseFloat(ns.lineHeight)} ${ns.fontWeight}`
        : '-',
      ns?.fontSize === '16px' && ns.lineHeight === '20px' && ns.fontWeight === '500',
    );
  }

  // 5. Chrome type.
  for (const [label, sel] of [
    ['page pill', '[data-piece="pill"] [data-cap]'],
    ['title', '[data-title]'],
    ['button', '[data-button]'],
  ] as const) {
    const ts = getComputedStyle(one(sel));
    add(
      `${label} text: Funnel Sans 16/20 500`,
      '16/20 500',
      `${Number.parseFloat(ts.fontSize)}/${Number.parseFloat(ts.lineHeight)} ${ts.fontWeight}`,
      ts.fontSize === '16px' &&
        ts.lineHeight === '20px' &&
        ts.fontWeight === '500' &&
        ts.fontFamily.includes('Funnel Sans'),
    );
  }
  const wm = getComputedStyle(one('[data-wordmark]'));
  add(
    'wordmark: Funnel Display 600, −0.03em',
    '600, -0.72px',
    `${wm.fontWeight}, ${wm.letterSpacing}`,
    wm.fontWeight === '600' &&
      wm.fontFamily.includes('Funnel Display') &&
      near(Number.parseFloat(wm.letterSpacing), -0.72),
  );
  const num = getComputedStyle(one('[data-piece="pill"] [data-cap]'));
  add(
    'numerals tabular',
    'tabular-nums',
    num.fontVariantNumeric,
    num.fontVariantNumeric.includes('tabular-nums'),
  );
  const faces = ['500 16px "Funnel Sans"', '600 24px "Funnel Display"'];
  add(
    'faces loaded (self-hosted)',
    faces.join(', '),
    faces.filter((x) => document.fonts.check(x, 'ğşİ')).join(', '),
    faces.every((x) => document.fonts.check(x, 'ğşİ')),
  );

  // 6. The glass: the shapes handed to the engine are the DOM's shapes, inset as drawn.
  const shapes = stageEl.inspect.shapes();
  const k = stageEl.inspect.optical;
  for (const id of Object.keys(P)) {
    const s = shapes[id];
    const r = P[id] as Box;
    if (!s) {
      add(`engine shape for ${id}`, 'present', 'missing', false);
      continue;
    }
    const ok =
      near(s.cx, r.x + r.w / 2) &&
      near(s.cy, r.y + r.h / 2) &&
      near(s.hw, r.w / 2 - k) &&
      near(s.hh, r.h / 2 - k) &&
      near(s.r, T / 2 - k);
    add(
      `engine shape = DOM rect inset ${k}: ${id}`,
      `${f(r.x + k)},${f(r.y + k)} ${f(r.w - 2 * k)}×${f(r.h - 2 * k)} r${f(T / 2 - k)}`,
      `${f(s.cx - s.hw)},${f(s.cy - s.hh)} ${f(s.hw * 2)}×${f(s.hh * 2)} r${f(s.r)}`,
      ok,
    );
  }
  add('optical inset', '0', f(k), near(k, 0));
  // Solid is right in a browser without WebGL (webgl.ts).
  const drawn = document.createElement('canvas').getContext('webgl2') ? 'glass' : 'solid';
  add('glass mode', drawn, stageEl.inspect.mode(), stageEl.inspect.mode() === drawn);
  return rows;
}

function report(name: string, rows: Row[]): void {
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => String(r[i]).length)));
  const lines = rows.map(
    ([c, e, m, ok]) =>
      `${c.padEnd(w[0] ?? 0)} | ${e.padEnd(w[1] ?? 0)} | ${m.padEnd(w[2] ?? 0)} | ${ok ? 'ok' : 'MISS'}`,
  );
  total += rows.length;
  console.log(
    `\n== ${name}: ${rows.filter((r) => r[3]).length} / ${rows.length} ==\n${lines.join('\n')}`,
  );
}

for (const sc of SCENARIOS) {
  test.describe(sc.name, () => {
    test.use({ viewport: VIEWPORT[sc.size], hasTouch: sc.size === 'touch' });

    test('the frame holds the proportions', async ({ page }) => {
      await open(page, sc.size, sc.dock);
      if (sc.menu) {
        await page.click('[data-stage="frame"] [data-piece="cluster"] [aria-haspopup="menu"]');
        await page.locator('[data-stage="frame"] [data-piece="menu"]').waitFor();
        await settled(page);
      }
      await page.mouse.move(2, 2);
      const scale = await page.evaluate(() => {
        const el = document.querySelector('[data-stage="frame"]') as HTMLElement;
        return el.getBoundingClientRect().width / el.offsetWidth;
      });
      expect(scale, 'the stage is at scale 1').toBe(1);
      const rows = await page.evaluate(measure);
      report(sc.name, rows);
      expect(rows.filter((r) => !r[3])).toEqual([]);
    });
  });
}

test('the state sheet shows every state', async ({ page }) => {
  await page.setViewportSize(VIEWPORT.pointer);
  await open(page, 'pointer', 'left');
  // The tooltip shown at rest has come in (DSN-123).
  await page.waitForFunction(() => document.getAnimations().length === 0);
  const rows = await page.evaluate((): Row[] => {
    const stage = document.querySelector('[data-stage="states"]');
    if (!stage) throw new Error('no states stage');
    const ctl = (state: string) =>
      stage.querySelector<HTMLElement>(`[data-piece="state-${state}"] [data-control]`);
    const out: Row[] = [];
    const add = (c: string, e: string, m: string, ok: boolean) => out.push([c, e, m, ok]);
    const states = ['rest', 'hover', 'pressed', 'selected', 'disabled', 'focus', 'tooltip'];
    const found = states.filter((s) => ctl(s));
    add('control specimens', states.join(' '), found.join(' '), found.length === states.length);
    const bg = (el: HTMLElement | null) => (el ? getComputedStyle(el).backgroundColor : '');
    add(
      'hover fills',
      'not transparent',
      bg(ctl('hover')),
      !bg(ctl('hover')).includes('rgba(0, 0, 0, 0)'),
    );
    // A press is its own look, deeper than a hover (DSN-123).
    add(
      'pressed differs from hover',
      `not ${bg(ctl('hover'))}`,
      bg(ctl('pressed')),
      !bg(ctl('pressed')).includes('rgba(0, 0, 0, 0)') && bg(ctl('pressed')) !== bg(ctl('hover')),
    );
    add(
      'rest is clear',
      'transparent',
      bg(ctl('rest')),
      bg(ctl('rest')).includes('rgba(0, 0, 0, 0)'),
    );
    add(
      'selected is pressed',
      'true',
      String(ctl('selected')?.ariaPressed),
      ctl('selected')?.ariaPressed === 'true',
    );
    const disabled = ctl('disabled');
    // A disabled control is drawn in --ink-off, which keeps 3:1 over the glass (GLS-31).
    const probe = document.createElement('span');
    probe.style.color = 'var(--ink-off)';
    stage.append(probe);
    const off = getComputedStyle(probe).color;
    probe.remove();
    add(
      'disabled is in --ink-off and unavailable',
      `${off}, disabled`,
      `${disabled ? getComputedStyle(disabled).color : '-'}, ${disabled?.hasAttribute('data-disabled') || disabled?.hasAttribute('disabled') ? 'disabled' : 'enabled'}`,
      !!disabled &&
        getComputedStyle(disabled).color === off &&
        (disabled.hasAttribute('data-disabled') || disabled.hasAttribute('disabled')),
    );
    const focus = ctl('focus');
    add(
      'focus ring',
      'solid 2px',
      focus
        ? `${getComputedStyle(focus).outlineStyle} ${getComputedStyle(focus).outlineWidth}`
        : '-',
      !!focus &&
        getComputedStyle(focus).outlineStyle === 'solid' &&
        getComputedStyle(focus).outlineWidth === '2px',
    );
    const tip = stage.querySelector<HTMLElement>('[data-tip]');
    add(
      'tooltip shown, 28 tall',
      '28',
      tip ? String(tip.getBoundingClientRect().height) : 'none',
      tip?.getBoundingClientRect().height === 28,
    );
    const pressed = stage.querySelector<HTMLElement>('[data-piece="state-pressed"]');
    const rest = stage.querySelector<HTMLElement>('[data-piece="state-rest"]');
    const pw = pressed?.getBoundingClientRect().width ?? 0;
    const rw = rest?.getBoundingClientRect().width ?? 0;
    add('pressed swells', `> ${rw}`, String(pw), pw > rw);
    const buttons = [...stage.querySelectorAll<HTMLElement>('[data-button]')];
    add('button specimens', '4', String(buttons.length), buttons.length === 4);
    return out;
  });
  report('state sheet', rows);
  expect(rows.filter((r) => !r[3])).toEqual([]);
});

// The legibility floor (GLS-31): the glass behind a piece's text, icon and disabled icon,
// measured from the drawn pixels over the darkest page and over white paper in both themes,
// with the labels hidden; and the solid fallback's surface from its token.
test('the legibility floor holds over the darkest page and white paper', async ({ page }) => {
  await page.setViewportSize(VIEWPORT.pointer);
  await open(page, 'pointer', 'left');
  await page.mouse.move(2, 2);
  const rows: Row[] = [];
  const f = (v: number) => v.toFixed(2);
  for (const night of [false, true]) {
    if (night) await page.click('[data-switch="night"]');
    const theme = night ? 'night' : 'day';
    const stage = page.locator('[data-stage="states"]');
    await expect(stage).toHaveAttribute('data-theme', theme);
    await page.waitForFunction(() => {
      const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
        '[data-stage="states"]',
      );
      return el?.inspect?.settled() === true;
    });
    const inks = await stage.evaluate((el) => {
      const s = getComputedStyle(el);
      const v = (n: string) => s.getPropertyValue(n).trim();
      return { ink: v('--ink'), ink2: v('--ink-2'), off: v('--ink-off'), solid: v('--solid') };
    });
    // The selected control: its ink against its fill, its fill against the ground (DSN-138).
    const chosen = await stage.evaluate((el) => {
      const s = getComputedStyle(el);
      const lum = (n: string) => {
        const code = s.getPropertyValue(n).trim().slice(1);
        // The build writes #ffffff as #fff.
        const hex = Number.parseInt(code.length === 3 ? code.replace(/./g, '$&$&') : code, 16);
        const lin = [16, 8, 0].map((at) => {
          const v = ((hex >> at) & 255) / 255;
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * (lin[0] ?? 0) + 0.7152 * (lin[1] ?? 0) + 0.0722 * (lin[2] ?? 0);
      };
      const ratio = (a: string, b: string) =>
        (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
      return {
        ink: ratio('--puck-ink', '--puck'),
        fill: ratio('--puck', '--glass-floor'),
        words: ratio('--accent-ink', '--ground'),
      };
    });
    rows.push([`${theme}: selected ink on its fill`, '≥ 4.5', f(chosen.ink), chosen.ink >= 4.5]);
    rows.push([`${theme}: selected fill on the glass`, '≥ 3', f(chosen.fill), chosen.fill >= 3]);
    rows.push([
      `${theme}: accent words on the ground`,
      '≥ 4.5',
      f(chosen.words),
      chosen.words >= 4.5,
    ]);
    for (const name of ['floor-dark', 'floor-white']) {
      const piece = stage.locator(`[data-piece="${name}"]`);
      await piece.scrollIntoViewIfNeeded();
      const boxes = await piece.evaluate((el) => {
        const p = el.getBoundingClientRect();
        return [...el.children].map((c) => {
          const r = c.getBoundingClientRect();
          // The label's own box: the text line or the icon, 10 in from the item's edge.
          return { x: r.x - p.x + 10, y: r.y - p.y + 10, w: r.width - 20, h: r.height - 20 };
        });
      });
      await piece.evaluate((el) => {
        for (const c of el.children) (c as HTMLElement).style.visibility = 'hidden';
      });
      const png = (await piece.screenshot()).toString('base64');
      await piece.evaluate((el) => {
        for (const c of el.children) (c as HTMLElement).style.visibility = '';
      });
      const measured = await page.evaluate(
        async ({ png, boxes, inks }) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const ctx = c.getContext('2d');
          if (!ctx) throw new Error('no 2d');
          ctx.drawImage(img, 0, 0);
          const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          const lum = (r: number, g: number, b: number) =>
            0.2126 * lin(r / 255) + 0.7152 * lin(g / 255) + 0.0722 * lin(b / 255);
          const hex = (h: string) => {
            const n = Number.parseInt(h.slice(1), 16);
            return lum((n >> 16) & 255, (n >> 8) & 255, n & 255);
          };
          const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          const worst = (box: { x: number; y: number; w: number; h: number }, ink: string) => {
            const d = ctx.getImageData(
              Math.round(box.x),
              Math.round(box.y),
              Math.round(box.w),
              Math.round(box.h),
            ).data;
            let least = Number.POSITIVE_INFINITY;
            for (let i = 0; i < d.length; i += 4) {
              least = Math.min(
                least,
                ratio(lum(d[i] ?? 0, d[i + 1] ?? 0, d[i + 2] ?? 0), hex(ink)),
              );
            }
            return least;
          };
          const [text, icon, disabled] = boxes;
          if (!text || !icon || !disabled) throw new Error('three items');
          return {
            text: worst(text, inks.ink),
            text2: worst(text, inks.ink2),
            icon: worst(icon, inks.ink),
            disabled: worst(disabled, inks.off),
            apart: ratio(hex(inks.ink), hex(inks.off)),
            solid: [
              ratio(hex(inks.solid), hex(inks.ink)),
              ratio(hex(inks.solid), hex(inks.ink2)),
              ratio(hex(inks.solid), hex(inks.off)),
            ],
          };
        },
        { png, boxes, inks },
      );
      const at = `${theme}, ${name}`;
      rows.push([`${at}: text (--ink)`, '≥ 4.5', f(measured.text), measured.text >= 4.5]);
      rows.push([`${at}: text (--ink-2)`, '≥ 4.5', f(measured.text2), measured.text2 >= 4.5]);
      rows.push([`${at}: icon`, '≥ 3', f(measured.icon), measured.icon >= 3]);
      rows.push([`${at}: disabled icon`, '≥ 3', f(measured.disabled), measured.disabled >= 3]);
      if (name === 'floor-dark') {
        rows.push([
          `${theme}: disabled apart from active`,
          '≥ 2',
          f(measured.apart),
          measured.apart >= 2,
        ]);
        const [s1 = 0, s2 = 0, s3 = 0] = measured.solid;
        rows.push([
          `${theme}: solid, text / second / disabled`,
          '≥ 4.5 / 4.5 / 3',
          `${f(s1)} / ${f(s2)} / ${f(s3)}`,
          s1 >= 4.5 && s2 >= 4.5 && s3 >= 3,
        ]);
      }
    }
  }
  report('legibility floor', rows);
  expect(rows.filter((r) => !r[3])).toEqual([]);
});

test('the dock switch moves the rail and is remembered', async ({ page }) => {
  await page.setViewportSize(VIEWPORT.pointer);
  await open(page, 'pointer', 'left');
  await page.click('[data-switch="bottom"]');
  await settled(page);
  expect(await page.evaluate(() => localStorage.getItem('recto2:rail-dock'))).toBe('bottom');
  const rail = await page.locator('[data-stage="frame"] [data-piece="rail"]').boundingBox();
  expect(rail && rail.width > rail.height).toBe(true);
});

test('Escape closes the pen flyout and returns focus to its opener', async ({ page }) => {
  await page.setViewportSize(VIEWPORT.pointer);
  await open(page, 'pointer', 'left');
  const flyout = page.locator('[data-stage="frame"] [data-piece="flyout"]');
  // A tooltip opens for focus that follows a key that moves it (DSN-129).
  await page.keyboard.press('Tab');
  await flyout.locator('[data-control]').first().focus();
  // Escape closes the top layer first: the focused control's tooltip, then the flyout.
  const tip = page.locator('[data-stage="frame"] [data-tip]');
  await expect(tip).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();
  await expect(flyout).not.toHaveAttribute('inert');
  await page.keyboard.press('Escape');
  await expect(flyout).toHaveAttribute('inert', '');
  await expect(
    page.locator('[data-stage="frame"] [data-piece="rail"] [aria-controls]'),
  ).toBeFocused();
});

test('a lost context turns the glass solid', async ({ page }) => {
  await page.setViewportSize(VIEWPORT.pointer);
  await open(page, 'pointer', 'left');
  test.skip(!(await drawsGlass(page)), NO_WEBGL);
  const stage = page.locator('[data-stage="frame"]');
  await expect(stage).toHaveAttribute('data-glass', 'glass');
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      '[data-stage="frame"] [data-glass-canvas]',
    );
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  await expect(stage).toHaveAttribute('data-glass', 'solid');
  const bg = await stage
    .locator('[data-piece="rail"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
});

// Its own browser, launched without WebGL (launch options are per worker).
test('without WebGL the pieces are solid from the same tokens, at the same rects', async ({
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
      ...(baseURL ? { baseURL } : {}),
    });
    await open(page, 'pointer', 'left');
    const stage = page.locator('[data-stage="frame"]');
    await expect(stage).toHaveAttribute('data-glass', 'solid');
    const look = await stage.locator('[data-piece="mode"]').evaluate((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { bg: s.backgroundColor, shadow: s.boxShadow, h: r.height };
    });
    expect(look.bg).not.toBe('rgba(0, 0, 0, 0)');
    expect(look.shadow).toContain('0px 4px 16px -6px');
    expect(look.h).toBe(48);
  } finally {
    await browser.close();
  }
});

test.afterAll(() => {
  if (total) console.log(`\n${total} checks measured`);
});
