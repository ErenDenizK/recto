/**
 * The image tool (DSN-112), against the built app: the rail's image tool outlines a page's
 * images; one is selected, moved, resized from a corner (its ratio kept) and a side, nudged,
 * deleted, each one undo step, its old place veiled while it moves; a picture is added centred on the page in view and selected,
 * then given new pixels; a refused file is said in the pill and changes nothing; a change comes
 * back after a reload and is in the saved file; a page that keeps a text clip offers no image
 * (PF-29); on a tablet a finger moves the selected image without scrolling, and scrolls the page
 * from one not selected.
 *
 * Listing, moving and writing images is the engine's work, so this spec runs it.
 */
import { readFileSync } from 'node:fs';

import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = new URL('../../../test/fixtures/images.pdf', import.meta.url);

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const pill = (page: Page) => page.locator('[data-piece="edit"]');
const note = (page: Page) => page.locator('[data-edit-note]');
const choices = (page: Page) => pill(page).locator('[data-choice]');
const targets = (page: Page, index = 0) =>
  page.locator(`[data-image-layer="${index}"] [data-image-target]`);
const selection = (page: Page) => page.locator('[data-selection-box]');
const undo = (page: Page) => rail(page).getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => rail(page).getByRole('button', { name: 'Redo', exact: true });
const canvasOf = (page: Page, index = 0) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);

/** Drops `bytes` on the window as `name`, as a drag from the desktop would. */
async function drop(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([raw], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: bytes.toString('base64') },
  );
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

/** Opens the fixture (one image a page) and turns the image tool on. */
async function imageTool(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'images.pdf', readFileSync(FIXTURE));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const tool = rail(page).locator('[data-tool="image"]');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
}

/** The selected image's rect in user space, as the engine lists it. */
async function rectOf(page: Page): Promise<number[]> {
  const value = await selection(page).getAttribute('data-image-rect');
  return (value ?? '').split(' ').map(Number);
}

/** Waits for the selected image's rect to become `expected` (points, within half of one). */
async function expectRect(page: Page, expected: readonly number[]): Promise<void> {
  await expect
    .poll(
      async () => {
        const rect = await rectOf(page);
        const near = rect.every((v, i) => Math.abs(v - (expected[i] ?? 0)) <= 0.5);
        // The rect itself when it is not there yet, so a failure shows it.
        return near ? 'there' : rect.join(' ');
      },
      { timeout: 20_000 },
    )
    .toBe('there');
}

async function centreOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('No box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A press at `from`, a move by (dx, dy) in steps, and a release. */
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

/** A solid PNG of `width` × `height` in `color`, made by the page's canvas. */
async function png(page: Page, width: number, height: number, color: string): Promise<Buffer> {
  const data = await page.evaluate(
    ({ width, height, color }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('no 2d');
      g.fillStyle = color;
      g.fillRect(0, 0, width, height);
      return canvas.toDataURL('image/png').split(',')[1] ?? '';
    },
    { width, height, color },
  );
  return Buffer.from(data, 'base64');
}

/** Picks `file` in the picker that `action` (a pill choice) opens. */
async function pick(page: Page, action: string, file: { name: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser');
  await choices(page).filter({ hasText: action }).click();
  await (await chooser).setFiles({
    name: file.name,
    mimeType: file.name.endsWith('.png') ? 'image/png' : 'text/plain',
    buffer: file.buffer,
  });
}

/** The colour of the painted page at a point of the window. */
async function colourAt(page: Page, at: { x: number; y: number }): Promise<number[]> {
  return canvasOf(page).evaluate((canvas: HTMLCanvasElement, p) => {
    const r = canvas.getBoundingClientRect();
    const x = Math.round(((p.x - r.left) * canvas.width) / r.width);
    const y = Math.round(((p.y - r.top) * canvas.height) / r.height);
    const pixel = canvas.getContext('2d')?.getImageData(x, y, 1, 1).data ?? [];
    return [...pixel].slice(0, 3);
  }, at);
}

test('an image is selected, moved, resized, nudged and deleted, each one undo step', async ({
  page,
}) => {
  await imageTool(page);
  // Nothing selected: one line and Add image, in the bottom band.
  await expect(note(page)).toHaveText('Select an image to move or change it.');
  await expect(choices(page)).toHaveText(['Add image']);
  // The pill rises into place (DSN-119): read it once the stage is still.
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
  const band = await pill(page).boundingBox();
  expect(band && band.y + band.height).toBe(900 - 16);
  await expect(undo(page)).toBeDisabled();

  // A press selects: the box, and exactly Replace and Delete in the pill.
  await targets(page).click();
  await expect(selection(page)).toBeFocused();
  await expect(selection(page).locator('[data-handle]')).toHaveCount(8);
  await expect(note(page)).toHaveCount(0);
  await expect(choices(page)).toHaveText(['Replace', 'Delete']);
  const start = await rectOf(page);

  // The body moves it (screen down is user space down).
  const scale = await page.evaluate(() => {
    const box = document.querySelector('[data-selection-box]')?.getBoundingClientRect();
    const rect = document.querySelector('[data-selection-box]')?.getAttribute('data-image-rect');
    return (box?.width ?? 0) / Number(rect?.split(' ')[2] ?? 1);
  });
  // While it moves, its old place is veiled with the paper; the veil goes with the drop's paint.
  const from = await selection(page).boundingBox();
  if (!from) throw new Error('No box');
  const grip = await centreOf(selection(page));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 60, grip.y + 40, { steps: 8 });
  const veil = page.locator('[data-image-veil]');
  await expect(veil).toBeVisible();
  expect(await veil.boundingBox()).toEqual(from);
  await page.mouse.up();
  await expect(veil).toHaveCount(0, { timeout: 20_000 });
  const moved = [
    (start[0] ?? 0) + 60 / scale,
    (start[1] ?? 0) - 40 / scale,
    start[2] ?? 0,
    start[3] ?? 0,
  ];
  await expectRect(page, moved);
  await expect(undo(page)).toBeEnabled();

  // A corner keeps the ratio.
  const se = await centreOf(selection(page).locator('[data-handle="se"]'));
  await drag(page, se, 40, 0);
  const wider = (moved[2] ?? 0) + 40 / scale;
  const ratio = (start[2] ?? 0) / (start[3] ?? 1);
  const cornered = [
    moved[0],
    (moved[1] ?? 0) - (wider / ratio - (moved[3] ?? 0)),
    wider,
    wider / ratio,
  ];
  await expectRect(page, cornered as number[]);

  // A side stretches: the width alone.
  const e = await centreOf(selection(page).locator('[data-handle="e"]'));
  await drag(page, e, 30, 0);
  const stretched = [cornered[0], cornered[1], (cornered[2] ?? 0) + 30 / scale, cornered[3]];
  await expectRect(page, stretched as number[]);

  // Arrow keys nudge by a point, Shift by ten; each press is one change.
  await selection(page).focus();
  await page.keyboard.press('ArrowRight');
  const nudged = [(stretched[0] ?? 0) + 1, stretched[1], stretched[2], stretched[3]] as number[];
  await expectRect(page, nudged);
  await page.keyboard.press('Shift+ArrowDown');
  const lower = [nudged[0], (nudged[1] ?? 0) - 10, nudged[2], nudged[3]] as number[];
  await expectRect(page, lower);

  // Undo walks back one change at a time; redo brings the last back.
  await undo(page).click();
  await expectRect(page, nudged);
  await undo(page).click();
  await expectRect(page, stretched as number[]);
  await redo(page).click();
  await expectRect(page, nudged);

  // Delete takes it away; undo brings it back. Escape deselects.
  await selection(page).focus();
  await page.keyboard.press('Delete');
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0, { timeout: 20_000 });
  await undo(page).click();
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
  await targets(page).click();
  await expect(selection(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  await expect(choices(page)).toHaveText(['Add image']);
});

test('a picture is added centred and selected, replaced, and a refused file changes nothing', async ({
  page,
}) => {
  await imageTool(page);
  await pick(page, 'Add image', { name: 'red.png', buffer: await png(page, 120, 60, '#ff0000') });
  // Added on the page in view, centred, at 72 dpi, selected.
  await expect(selection(page)).toBeVisible({ timeout: 20_000 });
  await expect(choices(page)).toHaveText(['Replace', 'Delete']);
  const added = await rectOf(page);
  expect(added[2]).toBeCloseTo(120, 0);
  expect(added[3]).toBeCloseTo(60, 0);
  expect((added[0] ?? 0) + (added[2] ?? 0) / 2).toBeCloseTo(306, 0);
  expect((added[1] ?? 0) + (added[3] ?? 0) / 2).toBeCloseTo(396, 0);
  const at = await centreOf(selection(page));
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([255, 0, 0]);
  await expect(targets(page)).toHaveCount(1);

  // Replace gives it new pixels in the same box.
  await pick(page, 'Replace', { name: 'blue.png', buffer: await png(page, 40, 40, '#0000ff') });
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([0, 0, 255]);
  await expectRect(page, added);

  // A file that is no image is refused in the pill, in one sentence; the image is as it was.
  await pick(page, 'Replace', { name: 'notes.txt', buffer: Buffer.from('not an image') });
  await expect(note(page)).toHaveText('This file cannot be read as an image.');
  await expect(choices(page)).toHaveText(['Replace', 'Delete']);
  await expectRect(page, added);
  expect(await colourAt(page, at)).toEqual([0, 0, 255]);

  // Undo takes the replacement back, then the picture.
  await undo(page).click();
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([255, 0, 0]);
  await undo(page).click();
  await expect(selection(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
});

test('a moved image comes back after a reload, and the saved file holds it', async ({ page }) => {
  await imageTool(page);
  await targets(page).click();
  const start = await rectOf(page);
  await selection(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  const moved = [(start[0] ?? 0) + 10, start[1], start[2], start[3]] as number[];
  await expectRect(page, moved);

  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="image"]').click();
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await targets(page).click();
  await expectRect(page, moved);
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', saved);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="image"]').click();
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await targets(page).click();
  await expectRect(page, moved);
});

test('a page that keeps a text clip offers no image and says why (PF-29)', async ({ page }) => {
  // The sample's cover paints its title through a text clip.
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="image"]').click();
  await expect(note(page)).toHaveText(
    "This page's design cannot be kept if its text changes, so it is left as it is.",
    { timeout: 30_000 },
  );
  await expect(choices(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0);
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  async function touch(cdp: CDPSession, from: { x: number; y: number }, dy: number) {
    const at = (y: number) => [{ x: from.x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(from.y) });
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: at(from.y + (dy * i) / 8),
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('a finger moves the selected image and scrolls from one not selected', async ({ page }) => {
    await imageTool(page);
    const viewport = page.locator('[data-reader-viewport]');
    const cdp = await page.context().newCDPSession(page);

    // A finger dragged on an image not selected scrolls the page.
    const before = await viewport.evaluate((el) => el.scrollTop);
    await touch(cdp, await centreOf(targets(page)), -120);
    await expect.poll(() => viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 40);
    await expect(selection(page)).toHaveCount(0);

    // A tap selects; the handles take a finger (44 px).
    await targets(page).tap();
    await expect(selection(page)).toBeVisible();
    const hit = await selection(page).locator('[data-handle="se"]').boundingBox();
    expect(hit?.width).toBe(44);
    const start = await rectOf(page);
    const top = await viewport.evaluate((el) => el.scrollTop);
    await touch(cdp, await centreOf(selection(page)), 60);
    await expect
      .poll(async () => (await rectOf(page))[1], { timeout: 20_000 })
      .toBeLessThan((start[1] ?? 0) - 20);
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(top);
  });
});
