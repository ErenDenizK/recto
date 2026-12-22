/**
 * The sky behind the app (DSN-130), against the built app: drawn once off the main thread, again
 * for a new theme or a new size at rest, never the wrong one after two switches in a row, no frame
 * asked for at rest, and 4.5:1 for the words laid on it, read from its own px.
 */
import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
  colorScheme: 'light',
});

interface Watched {
  /** Sky drawings started, and frames the page asked for. */
  skies: number;
  frames: number;
}

/** The sky on the stage, once nothing is on its way: its theme and its size on the page. */
async function sky(page: Page): Promise<string> {
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLCanvasElement>('[data-ground] > canvas:not([hidden])')]
      .map((c) => `${c.dataset.sky} ${c.clientWidth}x${c.clientHeight}`)
      .join(),
  );
}
const drawings = (page: Page) => page.evaluate(() => (window as unknown as Watched).skies);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Watched & { Worker: typeof Worker };
    w.skies = 0;
    w.frames = 0;
    const Real = w.Worker;
    w.Worker = class extends Real {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        if (String(url).includes('sky')) w.skies++;
      }
    };
    const ask = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => {
      w.frames++;
      return ask(callback);
    };
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
});

test('is drawn once, and again for a new theme and a new size', async ({ page }) => {
  expect(await sky(page)).toBe('day 1440x900');
  expect(await drawings(page)).toBe(1);

  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('[data-stage="app"]')).toHaveAttribute('data-theme', 'night');
  expect(await sky(page)).toBe('night 1440x900');
  expect(await drawings(page)).toBe(2);

  await page.setViewportSize({ width: 1300, height: 860 });
  await expect(page.locator('[data-stage="app"]')).toHaveCSS('width', '1300px');
  expect(await sky(page)).toBe('night 1300x860');
  expect(await drawings(page)).toBe(3);

  // Two switches in a row, the second before the first's sky has come.
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('[data-stage="app"]')).toHaveAttribute('data-theme', 'day');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('[data-stage="app"]')).toHaveAttribute('data-theme', 'night');
  expect(await sky(page)).toBe('night 1300x860');
});

test('asks for no frame at rest', async ({ page }) => {
  await sky(page);
  const asked = await page.evaluate(async () => {
    const w = window as unknown as Watched;
    const before = w.frames;
    // Thirty frames of the test's own, one after the other.
    for (let i = 0; i < 30; i++) await new Promise((next) => requestAnimationFrame(next));
    return w.frames - before - 30;
  });
  expect(asked).toBe(0);
  expect(await drawings(page)).toBe(1);
});

for (const theme of ['day', 'night'] as const) {
  test(`keeps 4.5:1 for the words on it by ${theme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'day' ? 'light' : 'dark' });
    await expect(page.locator('[data-stage="app"]')).toHaveAttribute('data-theme', theme);
    for (const [width, height] of [
      [1440, 900],
      [1180, 820],
      [820, 1180],
      [2560, 1440],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.locator('[data-stage="app"]')).toHaveCSS('width', `${width}px`);
      expect(await sky(page)).toBe(`${theme} ${width}x${height}`);
      const lowest = await page.evaluate(() => {
        const shown = document.querySelector<HTMLCanvasElement>('[data-ground] > [data-sky]');
        if (!shown) return [];
        const copy = document.createElement('canvas');
        copy.width = shown.width;
        copy.height = shown.height;
        const g = copy.getContext('2d');
        if (!g) return [];
        g.drawImage(shown, 0, 0);
        const k = shown.width / shown.clientWidth;
        const luminance = (rgb: readonly number[]) => {
          const [r = 0, g = 0, b = 0] = rgb.map((v) => {
            const c = v / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        return ['[data-wordmark]', '[data-hint]', '[data-device]'].map((name) => {
          const el = document.querySelector(name);
          if (!el) return 0;
          const ink = luminance((getComputedStyle(el).color.match(/\d+/g) ?? []).map(Number));
          const words = document.createRange();
          words.selectNodeContents(el);
          const box = words.getBoundingClientRect();
          const { data } = g.getImageData(box.left * k, box.top * k, box.width * k, box.height * k);
          let low = Infinity;
          for (let i = 0; i < data.length; i += 4) {
            const under = luminance([...data.subarray(i, i + 3)]);
            const ratio = (Math.max(ink, under) + 0.05) / (Math.min(ink, under) + 0.05);
            low = Math.min(low, ratio);
          }
          return low;
        });
      });
      console.log(`${theme} ${width}x${height}`, lowest.map((n) => n.toFixed(2)).join(' '));
      expect(lowest).toHaveLength(3);
      for (const ratio of lowest) expect(ratio).toBeGreaterThan(4.5);
    }
  });
}
