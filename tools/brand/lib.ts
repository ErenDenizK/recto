/**
 * What the brand scripts share: the built app served on one port, opened in Chromium with a
 * drawn pointer. Nothing here changes the app; the pictures are of the app itself.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type Browser, chromium, type Page } from '@playwright/test';

import { chromiumLaunchOptions } from '../../tooling/playwright-chromium.ts';
import { withPointer } from './hand.ts';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
/** Where the pictures go: `BRAND_OUT`, else a folder git ignores. */
export const OUT = process.env.BRAND_OUT ?? join(ROOT, 'test-results/brand');
/** The built app to film. */
const DIST = process.env.BRAND_DIST ?? 'dist';
const PORT = Number(process.env.BRAND_PORT ?? 4401);
export const URL_APP = `http://localhost:${PORT}/`;

export type Locale = 'en' | 'tr';
export type Theme = 'light' | 'night';
export interface Point {
  x: number;
  y: number;
}

export function out(...path: string[]): string {
  const file = join(OUT, ...path);
  mkdirSync(join(file, '..'), { recursive: true });
  return file;
}

/** Serves `apps/recto/dist` (build it first, without `VITE_BASE_PATH`); stops with the script. */
export async function serve(): Promise<() => void> {
  const server: ChildProcess = spawn(
    process.execPath,
    [
      join(ROOT, 'node_modules/vite/bin/vite.js'),
      'preview',
      '--port',
      String(PORT),
      '--strictPort',
      '--outDir',
      DIST,
    ],
    { cwd: join(ROOT, 'apps/recto'), stdio: 'ignore' },
  );
  const stop = () => server.kill();
  process.on('exit', stop);
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`port ${PORT} is taken, or dist is missing`);
    if (
      await fetch(URL_APP).then(
        (r) => r.ok,
        () => false,
      )
    )
      return stop;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the preview server did not start');
}

export const launch = (): Promise<Browser> =>
  chromium.launch({
    ...chromiumLaunchOptions(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

export interface Look {
  locale: Locale;
  theme: Theme;
  width?: number;
  height?: number;
  scale?: number;
  /** The page is to be filmed: its clocks can be slowed (`runAt`). */
  filmed?: boolean;
  /** Draws the pointer, which a picture of a page leaves out. */
  pointer?: boolean;
}

/** A fresh page on the opening screen, its sky drawn and its fonts in. */
export async function openApp(browser: Browser, look: Look): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: look.width ?? 1440, height: look.height ?? 900 },
    deviceScaleFactor: look.scale ?? 2,
    locale: look.locale === 'tr' ? 'tr-TR' : 'en-US',
    timezoneId: 'Europe/Istanbul',
    colorScheme: look.theme === 'night' ? 'dark' : 'light',
  });
  const page = await context.newPage();
  page.on('dialog', (dialog) => void dialog.accept());
  // Where a file is saved is asked by the browser, in a window of its own.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showSaveFilePicker'));
  if (look.pointer) await withPointer(page);
  if (look.filmed) await ownClock(page);
  await page.goto(URL_APP);
  await page
    .getByRole('button', { name: look.locale === 'tr' ? 'Örnek belgeyi aç' : 'Open the sample' })
    .waitFor();
  await page.evaluate(() => document.fonts.ready);
  await settled(page);
  return page;
}

/**
 * The page's clocks can run slower than life: scripts, frames and timers here, CSS through the
 * browser's playback rate. They start at life's speed; `runAt` changes it, and a timer that is
 * already waiting keeps to the page's own time.
 */
async function ownClock(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = performance.now.bind(performance);
    const born = Date.now() - real();
    const later = window.setTimeout.bind(window);
    const forget = window.clearTimeout.bind(window);
    const frame = window.requestAnimationFrame.bind(window);
    let k = 1;
    let since = { real: 0, own: 0 };
    const own = (t: number) => since.own + (t - since.real) / k;
    performance.now = () => own(real());
    Date.now = () => born + performance.now();
    window.requestAnimationFrame = (f) => frame(() => f(performance.now()));
    const waiting = new Map<number, number>();
    let last = 1e6;
    window.setTimeout = ((f: () => void, ms = 0, ...rest: []) => {
      const id = ++last;
      const due = performance.now() + ms;
      const look = () => {
        const left = (due - performance.now()) * k;
        if (left > 1) waiting.set(id, later(look, Math.min(left, 200)));
        else {
          waiting.delete(id);
          f(...rest);
        }
      };
      waiting.set(id, later(look, Math.min(ms * k, 200)));
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = (id) => {
      forget(waiting.get(Number(id)) ?? id);
      waiting.delete(Number(id));
    };
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called on the event below
    const stamp = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')?.get;
    Object.defineProperty(Event.prototype, 'timeStamp', {
      get(this: Event) {
        return own(stamp?.call(this) as number);
      },
    });
    Object.assign(window, {
      runAt(factor: number) {
        const t = real();
        since = { real: t, own: own(t) };
        k = factor;
      },
    });
  });
}

/** Runs the page `factor` times slower than life from here on. */
export async function runAt(page: Page, factor: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / factor });
  await page.evaluate((k) => (window as unknown as { runAt(k: number): void }).runAt(k), factor);
}

/** Waits until the stage's glass and pieces hold still. */
export const settled = (page: Page) =>
  page.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return (
      stage?.inspect?.settled() === true &&
      document.querySelector('[data-flight] > *, [data-leaving]') === null &&
      document.querySelector('[data-ground] > canvas:not([hidden])') !== null
    );
  });

export const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function openSample(page: Page, locale: Locale): Promise<void> {
  await page
    .getByRole('button', { name: locale === 'tr' ? 'Örnek belgeyi aç' : 'Open the sample' })
    .click();
  await page
    .locator('[data-page-index="0"] canvas[data-layer="page"][data-state="rendered"]')
    .waitFor({ timeout: 30_000 });
  await settled(page);
}

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const tool = (page: Page, id: string) =>
  page.locator(`[data-piece="rail"] [data-tool="${id}"]`);
export const MODES = {
  en: { edit: 'Edit', pages: 'Pages', read: 'Read' },
  tr: { edit: 'Düzenleme', pages: 'Sayfalar', read: 'Okuma' },
} as const;

/** A place on a page: its index, then points from its top left. */
export type Place = readonly [index: number, x: number, y: number];
const PAGE = 595.28;
const sheet = (page: Page, index: number) => page.locator(`[data-page-index="${index}"]`);

/** `place` in window px. */
export async function onPage(page: Page, [index, x, y]: Place): Promise<Point> {
  const box = await sheet(page, index).boundingBox();
  if (!box) throw new Error(`page ${index} is not shown`);
  const k = box.width / PAGE;
  return { x: box.x + x * k, y: box.y + y * k };
}

/** Zooms in by `notches` of the wheel (out, below nought) and scrolls until `place` stands at `at`, drawn sharp. */
export async function frame(page: Page, place: Place, at: Point, notches: number): Promise<void> {
  const [index, x, y] = place;
  // The middle of the window, clear of the pieces, takes the wheel.
  const { width, height } = page.viewportSize() ?? { width: 900, height: 900 };
  await page.mouse.move(width / 2, height / 2);
  await page.keyboard.down('Control');
  for (let left = Math.abs(notches); left > 0; left--) {
    await page.mouse.wheel(0, notches > 0 ? -100 : 100);
    await pause(250);
  }
  await page.keyboard.up('Control');
  await pause(1500);
  // Pages far from the window are not in the document yet.
  for (let i = 0; i < 60 && (await sheet(page, index).count()) === 0; i++) {
    // From the page in the middle: others may be kept in the document, wherever they are.
    await page.locator('[data-reader-viewport]').evaluate((view, index) => {
      const middle = innerHeight / 2;
      const pages = [...view.querySelectorAll<HTMLElement>('[data-page-index]')].map((el) => {
        const { top, height } = el.getBoundingClientRect();
        return { index: Number(el.dataset.pageIndex), top, height };
      });
      const off = (p: { top: number; height: number }) => Math.abs(p.top + p.height / 2 - middle);
      const near = pages.sort((a, b) => off(a) - off(b))[0];
      if (near) view.scrollBy(0, near.top + (index - near.index) * near.height);
    }, index);
    await pause(150);
  }
  // Until it holds still there: a zoom that lands late scrolls once more.
  for (let held = 0; held < 3; ) {
    const off = await sheet(page, index).evaluate(
      (el, { x, y, at, width }) => {
        const box = el.getBoundingClientRect();
        const view = el.closest('[data-reader-viewport]');
        const k = box.width / width;
        const from = [view?.scrollLeft ?? 0, view?.scrollTop ?? 0] as const;
        view?.scrollBy(box.left + x * k - at.x, box.top + y * k - at.y);
        // What it moved by: nothing, too, where the paper ends.
        return Math.hypot((view?.scrollLeft ?? 0) - from[0], (view?.scrollTop ?? 0) - from[1]);
      },
      { x, y, at, width: PAGE },
    );
    held = off < 1 ? held + 1 : 0;
    await pause(1500);
  }
  await page
    .locator(`[data-page-index="${index}"] canvas[data-layer="page"][data-state="rendered"]`)
    .waitFor({ timeout: 30_000 });
  await settled(page);
}
