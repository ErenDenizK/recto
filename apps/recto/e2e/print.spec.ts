/**
 * Print (PF-32, DSN-113), against the built app: the more menu's Print row and Mod+P each call
 * the browser's print once, with a print document of every page; on paper (Chromium's print to
 * PDF of that document) each page has its own size and orientation and nothing of the app is
 * there; Mod+P with no document open prints nothing.
 *
 * `window.print` is replaced by a recorder: the dialog is the browser's. The pages are rendered
 * by the engine, so this spec runs it.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = new URL('../../../test/fixtures/mixed-sizes.pdf', import.meta.url);

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

/** The fixture's pages as they show: A4, Letter, A4 turned a quarter, A4 landscape, a square. */
const SHOWN = [
  [595.28, 841.89],
  [612, 792],
  [841.89, 595.28],
  [841.89, 595.28],
  [200, 200],
];

declare global {
  interface Window {
    /** Each call of the stubbed `window.print`: the print document's pages at that moment. */
    printed?: number[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.printed = [];
    window.print = () => {
      window.printed?.push(document.querySelectorAll('[data-print-sheet] img').length);
    };
  });
});

const printed = (page: Page) => page.evaluate(() => window.printed ?? []);

/** Opens the mixed-size fixture by a drop and waits for its first page. */
async function openFixture(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([bytes], 'mixed-sizes.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, readFileSync(FIXTURE).toString('base64'));
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

test('Print in the more menu and Mod+P each print every page once', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Print', exact: true }).click();
  await expect.poll(() => printed(page), { timeout: 30_000 }).toEqual([5]);
  await page.keyboard.press('Control+P');
  await expect.poll(() => printed(page), { timeout: 30_000 }).toEqual([5, 5]);
  // The second print replaced what the first left.
  await expect(page.locator('[data-print-sheet]')).toHaveCount(1);
  // Nothing of it shows on screen.
  await expect(page.locator('[data-print-sheet]')).toBeHidden();
});

test('on paper each page has its own size and orientation, with the edit, and no app', async ({
  page,
}, testInfo) => {
  await openFixture(page);
  // One edit: the first page's line gains a word.
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const line = page.getByRole('button', { name: /^Edit text: PAGE 1 A4 PORTRAIT/ });
  await expect(line).toBeVisible({ timeout: 30_000 });
  const box = await line.boundingBox();
  if (!box) throw new Error('The line has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' EDITED');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-editor]')).toHaveCount(0, { timeout: 20_000 });
  await expect(line).toHaveAccessibleName('Edit text: PAGE 1 A4 PORTRAIT EDITED');
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  await page.keyboard.press('Control+P');
  await expect.poll(() => printed(page), { timeout: 30_000 }).toEqual([5]);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  // Kept beside the test's results, to be looked at.
  const file = testInfo.outputPath('print.pdf');
  writeFileSync(file, pdf);
  await testInfo.attach('print.pdf', { path: file, contentType: 'application/pdf' });
  const text = pdf.toString('latin1');
  const boxes = [...text.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)\s*\]/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
  expect(boxes).toHaveLength(SHOWN.length);
  boxes.forEach(([width, height], i) => {
    expect(width).toBeCloseTo(SHOWN[i]?.[0] ?? 0, 0);
    expect(height).toBeCloseTo(SHOWN[i]?.[1] ?? 0, 0);
  });
  // One image a page, nothing else drawn: the app's frame and its text are not on paper.
  expect(text.match(/\/Subtype\s*\/Image/g)).toHaveLength(SHOWN.length);
  expect(text).not.toMatch(/\/Font\b/);
});

/**
 * Holds the print's JPEG step from page `at` (0-based) until `window.go()`: the line can be seen
 * and pressed at a known count, whatever the machine's speed.
 */
async function holdAt(page: Page, at: number): Promise<void> {
  await page.evaluate((from) => {
    const { toBlob } = HTMLCanvasElement.prototype as { toBlob: (...args: unknown[]) => void };
    let calls = 0;
    let open: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (open = resolve));
    (window as unknown as { go: () => void }).go = () => open();
    HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, ...args) {
      const call = () => toBlob.apply(this, args as unknown[]);
      // The document's cover is taken the same way, and is no page of the print (DSN-133).
      if (args[1] === 'image/webp') return call();
      if (calls++ >= from) void gate.then(call);
      else call();
    };
  }, at);
}

test('while the pages are prepared a line counts them, and it has gone before the dialog', async ({
  page,
}) => {
  await openFixture(page);
  // What the print sees of the line: gone, or on its way out at no opacity.
  await page.evaluate(() => {
    const recorded = window.print.bind(window);
    window.print = () => {
      const line = document.querySelector('[data-print-line]');
      (window as unknown as { lineAtPrint: string }).lineAtPrint =
        line === null ? 'gone' : getComputedStyle(line).opacity;
      recorded();
    };
  });
  await holdAt(page, 3);
  await page.keyboard.press('Control+P');
  const line = page.locator('[data-print-line]');
  await expect(line).toHaveText('Preparing to print…3 / 5Cancel');
  await expect(line.getByRole('status')).toHaveText('Preparing to print…');
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await expect.poll(() => printed(page), { timeout: 30_000 }).toEqual([5]);
  expect(
    await page.evaluate(() => (window as unknown as { lineAtPrint: string }).lineAtPrint),
  ).toMatch(/^(gone|0)$/);
  await expect(line).toHaveCount(0);
});

test('Cancel while the pages are prepared prints nothing and leaves nothing behind', async ({
  page,
}) => {
  await openFixture(page);
  await holdAt(page, 1);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Print', exact: true }).click();
  const line = page.locator('[data-print-line]');
  await expect(line).toHaveText('Preparing to print…1 / 5Cancel');
  await line.getByRole('button', { name: 'Cancel' }).click();
  // The line leaves at once, while the page in hand is still being finished behind it.
  await expect(line).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { go: () => void }).go());
  await expect(page.locator('[data-print-sheet]')).toHaveCount(0);
  expect(await printed(page)).toEqual([]);
  // No failure is said for a print the person cancelled.
  await expect(page.locator('[data-notice]')).toHaveCount(0);
});

test('Mod+P with no document open prints nothing', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.keyboard.press('Control+P');
  await page.getByRole('button', { name: 'More' }).click();
  await expect(page.getByRole('menuitem', { name: 'Print', exact: true })).toHaveCount(0);
  expect(await printed(page)).toEqual([]);
});
