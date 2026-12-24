/**
 * The way back (DSN-146), against the built app: a file taken off the opening screen comes back as
 * it was, or goes for good when the offer ends; pages deleted come back by the document's own undo,
 * which is offered only while it is that step's. The clock is the page's own, run by the test.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES)).toString('base64');

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

const sheets = (page: Page) => page.locator('[data-row="recent"]');
const line = (page: Page) => page.locator('[data-offer]');
const cells = (page: Page) => page.locator('[role="option"]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function start(page: Page): Promise<void> {
  await page.clock.install();
  await page.goto('./');
  await button(page, 'Open the sample: try everything on it').waitFor();
}

async function drop(page: Page, names: readonly string[]): Promise<void> {
  const data = fixture('markdown-source.pdf');
  await page.evaluate(
    ({ names, data }) => {
      const transfer = new DataTransfer();
      for (const name of names) {
        // Each its own file: the same bytes under another name would be the same source.
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        transfer.items.add(new File([bytes], name, { type: 'application/pdf' }));
      }
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { names, data },
  );
}

/** Three files the person opened before, "Lease" the second; a cover for it. */
async function listFiles(page: Page): Promise<void> {
  await start(page);
  await page.evaluate(async () => {
    const open = indexedDB.open('recto2:recents:v1');
    await new Promise((resolve) => (open.onsuccess = resolve));
    const tx = open.result.transaction(['entries'], 'readwrite');
    for (const [i, name] of ['Notes.pdf', 'Lease.pdf', 'Plan.pdf'].entries()) {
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
  });
  await page.reload();
  await expect(sheets(page)).toHaveCount(3);
}

const names = (page: Page) =>
  sheets(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-entry')));

async function remove(page: Page): Promise<void> {
  await sheets(page).nth(1).focus();
  await page.keyboard.press('Delete');
  await expect(line(page)).toHaveText(/^Lease removed from the list/);
}

test('a file taken off the list comes back to its place', async ({ page }) => {
  await listFiles(page);
  await remove(page);
  expect(await names(page)).toEqual(['e0', 'e2']);
  // It takes no focus: that is on the sheet that took the place.
  await expect(sheets(page).nth(1)).toBeFocused();
  await line(page).getByRole('button', { name: 'Undo' }).click();
  await expect(line(page)).toHaveCount(0);
  expect(await names(page)).toEqual(['e0', 'e1', 'e2']);
  await expect(page.locator('[data-entry="e1"]')).toBeFocused();
  // The keys' own way back.
  await remove(page);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(sheets(page)).toHaveCount(3);
  // Nothing of it was cleared on the device.
  await page.reload();
  await expect(sheets(page)).toHaveCount(3);
  expect(await names(page)).toEqual(['e0', 'e1', 'e2']);
});

test('the offer waits under the pointer and the focus, then ends, and the file is gone', async ({
  page,
}) => {
  await listFiles(page);
  await remove(page);
  await line(page).hover();
  await page.clock.fastForward(60_000);
  await expect(line(page)).toBeVisible();
  await line(page).getByRole('button', { name: 'Undo' }).focus();
  await page.mouse.move(700, 400);
  await page.clock.fastForward(60_000);
  await expect(line(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('recto2:removals:v1'))).not.toBeNull();
  await sheets(page).nth(0).focus();
  await page.clock.fastForward(6000);
  await expect(line(page)).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('recto2:removals:v1')))
    .toBeNull();
  await page.reload();
  await expect(sheets(page)).toHaveCount(2);

  // Closed by its button, it gives the focus back to where it came from.
  await sheets(page).nth(1).focus();
  await page.keyboard.press('Delete');
  await expect(sheets(page)).toHaveCount(1);
  await expect(sheets(page)).toBeFocused();
  await line(page).getByRole('button', { name: 'Close', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(line(page)).toHaveCount(0);
  await expect(sheets(page)).toBeFocused();
});

test('a tab closed meanwhile: the next one finishes it, one beside it does not', async ({
  page,
  context,
}) => {
  await listFiles(page);
  await remove(page);
  const beside = await context.newPage();
  await beside.goto('./');
  await expect(sheets(beside)).toHaveCount(3);
  await page.close();
  await beside.reload();
  await expect(sheets(beside)).toHaveCount(2);
  expect(await names(beside)).toEqual(['e0', 'e2']);
});

test('an open document closed from home comes back with its change and its undo', async ({
  page,
}) => {
  await start(page);
  await drop(page, ['Lease.pdf']);
  await page.locator('[data-reader-viewport]').waitFor();
  await button(page, 'Pages').click();
  await cells(page).first().click();
  await button(page, 'Rotate').click();
  await page.locator('[data-wordmark]').click();
  await expect(sheets(page)).toHaveAccessibleName('Lease, Not saved · 2 pages');
  await sheets(page).focus();
  await page.keyboard.press('Delete');
  const card = page.getByRole('form', { name: 'Close Lease without saving?' });
  await card.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(line(page)).toHaveText(/^Lease closed/);
  // Closed, it is a file that was opened.
  await expect(page.locator('[data-open]')).toHaveCount(0);
  await line(page).getByRole('button', { name: 'Undo' }).click();
  await expect(sheets(page)).toHaveAccessibleName('Lease, Not saved · 2 pages');
  await sheets(page).click();
  await button(page, 'Pages').click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(button(page, 'Saved')).toBeDisabled();
});

test('deleted pages come back; anything done since takes the offer away', async ({ page }) => {
  await start(page);
  await button(page, 'Open the sample: try everything on it').click();
  await button(page, 'Pages').click();
  await expect(cells(page).first()).toBeVisible();
  const all = await cells(page).count();
  await cells(page).nth(1).click();
  await cells(page)
    .nth(2)
    .click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await expect(line(page)).toHaveText(/^2 pages deleted/);
  await expect(cells(page)).toHaveCount(all - 2);
  await line(page).getByRole('button', { name: 'Undo' }).click();
  await expect(cells(page)).toHaveCount(all);
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator('[role="option"]:focus')).toHaveCount(1);

  // Something else since: Undo is the tools' again, and takes back the later step first.
  await page.keyboard.press('Delete');
  await expect(line(page)).toBeVisible();
  const left = await cells(page).count();
  await cells(page).first().click();
  await button(page, 'Rotate').click();
  await expect(line(page)).toHaveCount(0);
  await expect(cells(page)).toHaveCount(left);

  // It is the mode's: reading, there is none.
  await cells(page).nth(1).click();
  await page.keyboard.press('Delete');
  await expect(line(page)).toHaveText(/^1 page deleted/);
  await button(page, 'Read').click();
  await expect(line(page)).toHaveCount(0);
});

test('an error takes its place and stays until it is closed', async ({ page }) => {
  await listFiles(page);
  await remove(page);
  await page.route('**/sample/*.pdf', (route) => route.abort());
  await button(page, 'Open the sample').click();
  const error = page.locator('[data-notice="sample"]');
  await expect(error).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await page.clock.fastForward(600_000);
  await expect(error).toBeVisible();
  await error.getByRole('button', { name: 'Close' }).click();
  await expect(error).toHaveCount(0);
});

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`with ${motion} motion it arrives, and a finger pushes it away`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1180, height: 820 },
      hasTouch: true,
      locale: 'en-US',
      reducedMotion: motion,
      ...(baseURL === undefined ? {} : { baseURL }),
    });
    const page = await context.newPage();
    // What each motion of the line changes, as it starts.
    await page.addInitScript(() => {
      const seen: string[] = [];
      (window as unknown as { __moved: string[] }).__moved = seen;
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its own element below
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.closest('[data-offer]')) seen.push(JSON.stringify(frames));
        return animate.call(this, frames, options);
      };
    });
    await listFiles(page);
    await remove(page);
    const moved = () =>
      page.evaluate(() =>
        (window as unknown as { __moved: string[] }).__moved.some((f) => f.includes('transform')),
      );
    expect(await moved()).toBe(motion === 'no-preference');
    await expect
      .poll(() => line(page).evaluate((el) => el.getAnimations({ subtree: true }).length))
      .toBe(0);
    const box = await line(page).boundingBox();
    if (!box) throw new Error('no line');
    // 16 above the bottom edge or the quiet lines there, and in the middle.
    expect(Math.abs(box.x + box.width / 2 - 590)).toBeLessThanOrEqual(0.5);
    const cdp = await context.newCDPSession(page);
    const x = box.x + 40;
    const y = box.y + box.height / 2;
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy = 0) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }],
      });
    const at = async () => (await line(page).boundingBox())?.y ?? Number.NaN;

    // Pushed a little and held: it follows, and comes back when let go.
    await touch('touchStart');
    await touch('touchMove', 8);
    await touch('touchMove', 12);
    await expect.poll(at).toBe(box.y + 12);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const from = performance.timeOrigin + performance.now();
          const wait = () =>
            performance.timeOrigin + performance.now() - from > 80
              ? resolve(undefined)
              : requestAnimationFrame(wait);
          wait();
        }),
    );
    await touch('touchEnd');
    await expect.poll(at).toBe(box.y);
    // Past half its height it goes, and the file with it.
    await touch('touchStart');
    await touch('touchMove', 10);
    await touch('touchMove', 40);
    await touch('touchEnd');
    await expect(line(page)).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('recto2:removals:v1')))
      .toBeNull();
    await context.close();
  });
}
