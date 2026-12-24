/**
 * The image tool (DSN-112), against the built app: the rail's image tool outlines a page's
 * images; one is selected, moved, resized from a corner (its ratio kept) and a side, nudged,
 * deleted, each one undo step; while it moves the image alone moves, what lies over it stays
 * over it, and its old place shows the page without it (PF-34), sharp at 300 % mid-resize; a
 * picture is added centred on the part of the page in view, at its first size (DSN-120), and
 * selected, then given new pixels, which keep their proportions inside its box (DSN-160); a refused file is said in the pill and changes nothing; a
 * change comes back after a reload and is in the saved file; a page that keeps a text clip
 * offers no image (PF-29); a press on what the tool does not take (a drawing, an image in a form
 * drawn on two pages) says why, and one on empty paper says nothing (DSN-120); on a tablet a finger moves the selected image without scrolling, and
 * scrolls the page from one not selected, and a second finger puts it back and zooms.
 *
 * Listing, moving and writing images is the engine's work, so this spec runs it.
 */
import { readFileSync } from 'node:fs';

import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';
import { rawPdf } from './raw-pdf';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = new URL('../../../test/fixtures/images.pdf', import.meta.url);
/** Screenshots of the checks, for the lead to look at (not compared). */
const SHOTS = process.env.LIFT_SHOTS ?? 'test-results/lift';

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
const under = (page: Page) => page.locator('[data-lift-under]');
const thing = (page: Page) => page.locator('[data-lift-thing]');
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

/** The most engine edits a kept session holds on the device (-1: none kept). */
function keptEdits(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const db = open.result;
    const all = db
      .transaction('recto2:manifests', 'readonly')
      .objectStore('recto2:manifests')
      .getAll();
    await new Promise((resolve) => {
      all.onsuccess = all.onerror = resolve;
    });
    db.close();
    // A stored manifest record holds the manifest as JSON text.
    const kept = (all.result ?? []) as { text: string }[];
    return Math.max(
      -1,
      ...kept.map(
        (m) => (JSON.parse(m.text) as { history: { edits: unknown[] } }).history.edits.length,
      ),
    );
  });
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
  // While it moves, its old place shows the page without it and the image itself moves; both
  // go with the drop's paint.
  const from = await selection(page).boundingBox();
  if (!from) throw new Error('No box');
  const grip = await centreOf(selection(page));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x + 60, grip.y + 40, { steps: 8 });
  await expect(under(page)).toBeVisible();
  const old = await under(page).boundingBox();
  // On the page's pixel grid, a device pixel wider on each side.
  expect(old && Math.abs(old.x - from.x) <= 2 && Math.abs(old.width - from.width) <= 4).toBe(true);
  await expect(thing(page)).toHaveAttribute('data-drawn', '');
  expect(await thing(page).boundingBox()).toEqual({ ...from, x: from.x + 60, y: from.y + 40 });
  await expect(page.locator('[data-lift-veil]')).toHaveCount(0);
  await page.mouse.up();
  await expect(under(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(thing(page)).toHaveCount(0);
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
  // Added on the page in view, centred on its part on screen, at 150 dpi, selected (DSN-120).
  await expect(selection(page)).toBeVisible({ timeout: 20_000 });
  await expect(choices(page)).toHaveText(['Replace', 'Delete']);
  const added = await rectOf(page);
  expect(added[2]).toBeCloseTo(57.6, 1);
  expect(added[3]).toBeCloseTo(28.8, 1);
  const sheet = await canvasOf(page).boundingBox();
  const size = page.viewportSize();
  const placed = await selection(page).boundingBox();
  if (!sheet || !size || !placed) throw new Error('No page');
  const seen = {
    x: (Math.max(0, sheet.x) + Math.min(size.width, sheet.x + sheet.width)) / 2,
    y: (Math.max(0, sheet.y) + Math.min(size.height, sheet.y + sheet.height)) / 2,
  };
  expect(Math.abs(placed.x + placed.width / 2 - seen.x)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(placed.y + placed.height / 2 - seen.y)).toBeLessThanOrEqual(1.5);
  const at = await centreOf(selection(page));
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([255, 0, 0]);
  await expect(targets(page)).toHaveCount(1);

  // New pixels of its proportions fill its box; a square one keeps its own, as high as the box, on
  // its middle, and undo brings back pixels and box in one step (DSN-160).
  await pick(page, 'Replace', { name: 'green.png', buffer: await png(page, 40, 20, '#00ff00') });
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([0, 255, 0]);
  await expectRect(page, added);
  const [x = 0, y = 0, width = 0, height = 0] = added;
  const square = [x + (width - height) / 2, y, height, height];
  await pick(page, 'Replace', { name: 'blue.png', buffer: await png(page, 40, 40, '#0000ff') });
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([0, 0, 255]);
  await expectRect(page, square);

  // A file that is no image is refused in the pill, in one sentence; the image is as it was.
  await pick(page, 'Replace', { name: 'notes.txt', buffer: Buffer.from('not an image') });
  await expect(note(page)).toHaveText('This file cannot be read as an image.');
  await expect(choices(page)).toHaveText(['Replace', 'Delete']);
  await expectRect(page, square);
  expect(await colourAt(page, at)).toEqual([0, 0, 255]);

  // Undo takes the replacements back, then the picture.
  await undo(page).click();
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([0, 255, 0]);
  await expectRect(page, added);
  await undo(page).click();
  await expect.poll(() => colourAt(page, at), { timeout: 20_000 }).toEqual([255, 0, 0]);
  await undo(page).click();
  await expect(selection(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
});

test('the click that ends the press on an image keeps it selected, wherever the browser sends it', async ({
  page,
}) => {
  await imageTool(page);
  const at = await centreOf(targets(page));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect(selection(page)).toBeFocused();
  // The press took its own target away: Firefox sends the click to the layer around both.
  await page.locator('[data-image-layer]').first().dispatchEvent('click');
  await page.mouse.up();
  await expect(selection(page)).toBeFocused();
});

test('a moved image comes back after a reload, and the saved file holds it', async ({ page }) => {
  await imageTool(page);
  await targets(page).click();
  const start = await rectOf(page);
  await selection(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  const moved = [(start[0] ?? 0) + 10, start[1], start[2], start[3]] as number[];
  await expectRect(page, moved);

  // On the device first: a reload sooner can fall in PF-30's remaining window (a write still
  // running), where the app asks before leaving and leaving loses the change.
  await expect.poll(() => keptEdits(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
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
  await sampleIsIssueSeven(page);
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="image"]').click();
  await expect(note(page)).toHaveText('This page cannot be edited; its design would break.', {
    timeout: 30_000,
  });
  await expect(choices(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0);
});

/**
 * A Letter page with a red bar, a blue image over part of it (100..300 × 480..630 pt) and the
 * word OVER in black over the image: what lies under and over the image while it moves.
 */
function overlapPdf(): Buffer {
  const content = [
    'q 1 0 0 rg 80 470 300 40 re f Q',
    'q 200 0 0 150 100 480 cm /Im1 Do Q',
    'BT /F1 40 Tf 0 g 110 560 Td (OVER) Tj ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /XObject << /Im1 5 0 R >> /Font << /F1 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    BLUE_IMAGE,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  return rawPdf(objects);
}

/** A blue 2 × 2 image XObject. */
const BLUE_IMAGE =
  '<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB ' +
  '/BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 25 >>\nstream\n' +
  '0000FF0000FF0000FF0000FF>\nendstream';

/** Two Letter pages that both draw one form holding a blue image (100..300 × 480..630 pt). */
function sharedFormPdf(): Buffer {
  const page = 'q 1 0 0 1 100 480 cm /Fm1 Do Q';
  const form = 'q 200 0 0 150 0 0 cm /Im1 Do Q';
  const pageDict =
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R ' +
    '/Resources << /XObject << /Fm1 6 0 R >> >> >>';
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    pageDict,
    pageDict,
    `<< /Length ${page.length} >>\nstream\n${page}\nendstream`,
    '<< /Type /XObject /Subtype /Form /BBox [0 0 200 150] ' +
      `/Resources << /XObject << /Im1 7 0 R >> >> /Length ${form.length} >>\n` +
      `stream\n${form}\nendstream`,
    BLUE_IMAGE,
  ]);
}

/** Opens the overlap page (or `name`, made of `bytes`) and turns `tool` on. */
async function overlapTool(
  page: Page,
  tool: string,
  name = 'overlap.pdf',
  bytes = overlapPdf(),
): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, name, bytes);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator(`[data-tool="${tool}"]`).click();
}

/** RGBA pixels of a canvas: a lifted one, or the page's over a client rect. */
async function pixelsOf(
  locator: Locator,
  rect?: { x: number; y: number; width: number; height: number },
): Promise<{ width: number; height: number; data: number[] }> {
  return locator.evaluate((canvas: HTMLCanvasElement, r) => {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    if (!r) {
      const all = g.getImageData(0, 0, canvas.width, canvas.height);
      return { width: all.width, height: all.height, data: [...all.data] };
    }
    const at = canvas.getBoundingClientRect();
    const k = canvas.width / at.width;
    const x = Math.round((r.x - at.left) * k);
    const y = Math.round((r.y - at.top) * k);
    const part = g.getImageData(x, y, Math.round(r.width * k), Math.round(r.height * k));
    return { width: part.width, height: part.height, data: [...part.data] };
  }, rect);
}

/** How many pixels are dark ink, blue image and red bar (opaque ones only). */
function census(p: { data: number[] }) {
  let dark = 0;
  let blue = 0;
  let red = 0;
  let opaque = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    const [r = 0, g = 0, b = 0, a = 0] = p.data.slice(i, i + 4);
    if (a < 200) continue;
    opaque++;
    if (r < 90 && g < 90 && b < 90) dark++;
    else if (b > 200 && r < 60 && g < 60) blue++;
    else if (r > 200 && g < 60 && b < 60) red++;
  }
  return { dark, blue, red, opaque };
}

test('a press on what the image tool does not take says why; on empty paper, nothing (DSN-120)', async ({
  page,
}) => {
  await overlapTool(page, 'image');
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  const hint = 'Select an image to move or change it.';
  await expect(note(page)).toHaveText(hint);
  // The image is 200 pt wide; the red bar runs 80 pt past its right edge, 10 pt above its foot.
  const box = await targets(page).boundingBox();
  if (!box) throw new Error('No box');
  const k = box.width / 200;
  const foot = box.y + box.height - 10 * k;
  await page.mouse.click(box.x + box.width + 40 * k, foot);
  await expect(note(page)).toHaveText(
    'This is a drawing, not an image, so it cannot be changed here.',
  );
  await page.mouse.click(box.x + box.width + 150 * k, foot);
  await expect(note(page)).toHaveText(hint);
});

test('an image in a form both pages draw is outlined, never selected, and says why (DSN-120)', async ({
  page,
}) => {
  await overlapTool(page, 'image', 'shared.pdf', sharedFormPdf());
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await targets(page).click();
  await expect(note(page)).toHaveText(
    'This image is also drawn elsewhere in the document, so it is left as it is.',
  );
  await expect(selection(page)).toHaveCount(0);
});

test.describe('what moves is the image alone (PF-34)', () => {
  test('mid-drag the image moves without the text over it, and its old place is the page without it', async ({
    page,
  }) => {
    await overlapTool(page, 'image');
    await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
    await targets(page).click();
    const from = await selection(page).boundingBox();
    if (!from) throw new Error('No box');
    const grip = await centreOf(selection(page));
    // Press, move clear of the old place, hold.
    await page.mouse.move(grip.x, grip.y);
    await page.mouse.down();
    await page.mouse.move(grip.x + from.width + 20, grip.y, { steps: 8 });
    await expect(thing(page)).toHaveAttribute('data-drawn', '');
    await expect(under(page).locator('canvas')).toHaveCount(1);

    // The moving layer is the image's blue alone: the black word over it stays on the page.
    const moving = census(await pixelsOf(thing(page)));
    expect(moving.dark).toBe(0);
    expect(moving.blue / moving.opaque).toBeGreaterThan(0.98);
    const word = {
      x: from.x + from.width * 0.1,
      y: from.y + from.height * 0.25,
      width: 20,
      height: 12,
    };
    expect(census(await pixelsOf(canvasOf(page), word)).dark).toBeGreaterThan(10);

    // The old place shows the word and the bar, and no image.
    const old = await under(page).boundingBox();
    if (!old) throw new Error('No old place');
    const without = await pixelsOf(under(page).locator('canvas'));
    const shown = census(without);
    expect(shown.blue).toBe(0);
    expect(shown.dark).toBeGreaterThan(50);
    expect(shown.red).toBeGreaterThan(50);
    await page.screenshot({ path: shot('image-drag', page) });

    // Moved a little, the image stays under the word: what the page paints over it moves not.
    await page.mouse.move(grip.x + 15, grip.y + 10, { steps: 4 });
    await expect(page.locator('[data-lift-over] canvas')).toHaveCount(1);
    expect(census(await screenPixels(page, word)).dark).toBeGreaterThan(10);
    await page.mouse.move(grip.x + from.width + 20, grip.y, { steps: 4 });

    // Dropped and painted, the page at the old place is what the drag showed there.
    await page.mouse.up();
    await expect(under(page)).toHaveCount(0, { timeout: 20_000 });
    const painted = await pixelsOf(canvasOf(page), old);
    expect([painted.width, painted.height]).toEqual([without.width, without.height]);
    let off = 0;
    for (let i = 0; i < painted.data.length; i++) {
      if (Math.abs((painted.data[i] ?? 0) - (without.data[i] ?? 0)) > 2) off++;
    }
    expect(off).toBe(0);
  });

  test('press to first frame of a drag: the lift is ready within a few frames', async ({
    page,
  }) => {
    await overlapTool(page, 'image');
    await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      await expect(selection(page)).toHaveCount(0);
      const at = await centreOf(targets(page));
      // The first frame that shows the image itself and the page without it, after the press;
      // the watch is in place before the press is sent.
      await page.evaluate(() => {
        const w = window as { firstFrame?: number };
        delete w.firstFrame;
        let start = 0;
        window.addEventListener(
          'pointerdown',
          () => {
            start = performance.now();
          },
          { once: true, capture: true },
        );
        const tick = () => {
          const ready =
            document.querySelector('[data-lift-thing][data-drawn]') !== null &&
            document.querySelector('[data-lift-under] canvas') !== null;
          if (start > 0 && ready) w.firstFrame = performance.now() - start;
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const dx = i % 2 === 0 ? 30 : -30;
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + dx, at.y, { steps: 4 });
      const shown = await page.waitForFunction(
        () => (window as { firstFrame?: number }).firstFrame,
      );
      times.push(Number(await shown.jsonValue()));
      await page.mouse.up();
      await expect(under(page)).toHaveCount(0, { timeout: 20_000 });
      await page.keyboard.press('Escape');
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 0;
    const worst = times[times.length - 1] ?? 0;
    console.log(
      `press to first frame: median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms`,
    );
    test.info().annotations.push({
      type: 'press-to-first-frame',
      description: `median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms (${times.map((t) => t.toFixed(0)).join(', ')})`,
    });
    // A budget, not a timing wait: several frames even on a loaded machine.
    expect(median).toBeLessThan(500);
  });

  test('at 300 % mid-resize the image is as sharp as once it is dropped', async ({ page }) => {
    await overlapTool(page, 'image');
    await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
    const viewport = page.locator('[data-reader-viewport]');
    await viewport.click({ position: { x: 5, y: 5 } });
    while (Number(await viewport.getAttribute('data-zoom')) < 3) {
      const was = Number(await viewport.getAttribute('data-zoom'));
      await page.keyboard.press('Control+Equal');
      await expect
        .poll(async () => Number(await viewport.getAttribute('data-zoom')))
        .toBeGreaterThan(was);
    }
    await targets(page).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await targets(page).click();
    const se = await centreOf(selection(page).locator('[data-handle="se"]'));
    await page.mouse.move(se.x, se.y);
    await page.mouse.down();
    await page.mouse.move(se.x + 60, se.y + 45, { steps: 6 });
    await expect(thing(page)).toHaveAttribute('data-drawn', '');
    // Its source is at least as wide as it is drawn: the larger render has come.
    await expect
      .poll(() =>
        thing(page).evaluate((c: HTMLCanvasElement) => Number(c.dataset.source ?? 0) >= c.width),
      )
      .toBe(true);
    const box = await thing(page).boundingBox();
    if (!box) throw new Error('No box');
    const edge = { x: box.x + box.width - 12, y: box.y + box.height / 2 - 2, width: 24, height: 4 };
    const moving = edgeWidth(await page.screenshot({ clip: edge }), page);
    await page.mouse.up();
    await expect(under(page)).toHaveCount(0, { timeout: 20_000 });
    const dropped = edgeWidth(await page.screenshot({ clip: edge }), page);
    console.log(`edge at 300 %: moving ${await moving} px, dropped ${await dropped} px`);
    expect(await moving).toBeLessThanOrEqual((await dropped) + 1);
    expect(await moving).toBeLessThanOrEqual(2);
  });
});

/** RGBA pixels of the screen over a client rect, as shown. */
async function screenPixels(
  page: Page,
  rect: { x: number; y: number; width: number; height: number },
): Promise<{ data: number[] }> {
  const png = await page.screenshot({ clip: rect });
  return page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: 'image/png' }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const g = canvas.getContext('2d');
      if (!g) throw new Error('no 2d');
      g.drawImage(bitmap, 0, 0);
      return { data: [...g.getImageData(0, 0, bitmap.width, bitmap.height).data] };
    },
    [...png],
  );
}

/**
 * The image's right edge in a screenshot row: how many pixels lie between 15 % and 85 % of the
 * way from its blue to the paper (the gradient's step width; 1 or 2 is a sharp edge).
 */
async function edgeWidth(png: Buffer, page: Page): Promise<number> {
  return page.evaluate(
    async (data) => {
      // The page's policy refuses a data: fetch; the bytes come as numbers.
      const bitmap = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: 'image/png' }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const g = canvas.getContext('2d');
      if (!g) throw new Error('no 2d');
      g.drawImage(bitmap, 0, 0);
      const row = g.getImageData(0, Math.floor(bitmap.height / 2), bitmap.width, 1).data;
      // Blue's lightness against the paper's: the red channel goes from 0 to 255.
      let between = 0;
      for (let x = 0; x < bitmap.width; x++) {
        const r = row[x * 4] ?? 0;
        if (r > 0.15 * 255 && r < 0.85 * 255) between++;
      }
      return between;
    },
    [...png],
  );
}

/** Where a screenshot of this check goes. */
function shot(name: string, page: Page): string {
  const size = page.viewportSize();
  return `${SHOTS}/${name}-${size?.width ?? 0}x${size?.height ?? 0}.png`;
}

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

  test('a second finger puts the image back, writes nothing and zooms', async ({ page }) => {
    await imageTool(page);
    const viewport = page.locator('[data-reader-viewport]');
    const zoom = async () => Number(await viewport.getAttribute('data-zoom'));
    const cdp = await page.context().newCDPSession(page);
    // From the fitted zoom, which Mod+0 brings back after each pinch.
    await page.keyboard.press('ControlOrMeta+0');
    await expect.poll(zoom).toBeGreaterThan(1);
    const fit = await zoom();
    await targets(page).tap();
    await expect(selection(page)).toBeVisible();
    const start = await rectOf(page);
    const handle = selection(page).locator('[data-handle="nw"]');
    const beside = async () => {
      const box = await selection(page).boundingBox();
      if (!box) throw new Error('No box');
      return { x: box.x - 60, y: box.y + box.height / 2 };
    };
    // A pinch whose first finger is on the image, on a handle, or beside it with the second on it.
    for (const [first, other, moves] of [
      [() => centreOf(selection(page)), beside, true],
      [() => centreOf(handle), beside, true],
      [beside, () => centreOf(selection(page)), false],
    ] as const) {
      // The zoom has come to rest.
      await expect
        .poll(async () => (await selection(page).boundingBox())?.width)
        .toBeCloseTo((((start[2] ?? 0) * 96) / 72) * fit, 0);
      const a = await first();
      const second = await other();
      const before = await selection(page).boundingBox();
      const send = (type: 'touchStart' | 'touchMove', ...points: { x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: points.map((p, i) => ({ ...p, id: i + 1 })),
        });
      await send('touchStart', a);
      if (moves) {
        await send('touchMove', { x: a.x + 10, y: a.y + 10 });
        await send('touchMove', { x: a.x + 24, y: a.y + 24 });
        await expect.poll(() => selection(page).boundingBox()).not.toEqual(before);
      }
      const at = moves ? { x: a.x + 24, y: a.y + 24 } : a;
      await send('touchStart', at, second);
      await expect.poll(() => selection(page).boundingBox()).toEqual(before);
      // Apart, along the line between them.
      const [dx, dy] = [second.x - at.x, second.y - at.y];
      for (let i = 1; i <= 8; i++) {
        const k = i / 20;
        await send(
          'touchMove',
          { x: at.x - dx * k, y: at.y - dy * k },
          { x: second.x + dx * k, y: second.y + dy * k },
        );
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(zoom).toBeGreaterThan(fit * 1.2);
      await expect(thing(page)).toHaveCount(0);
      expect(await rectOf(page)).toEqual(start);
      await expect(undo(page)).toBeDisabled();
      await page.keyboard.press('ControlOrMeta+0');
      await expect.poll(zoom).toBe(fit);
    }
    // One finger moves it as before.
    await touch(cdp, await centreOf(selection(page)), 60);
    await expect
      .poll(async () => (await rectOf(page))[1], { timeout: 20_000 })
      .toBeLessThan((start[1] ?? 0) - 20);
  });

  test('a finger moves a small image by its middle and sizes it from outside it', async ({
    page,
  }) => {
    await imageTool(page);
    const cdp = await page.context().newCDPSession(page);
    for (const [name, side] of [
      ['tiny.png', 24],
      ['small.png', 72],
      ['wide.png', 150],
    ] as const) {
      await pick(page, 'Add image', { name, buffer: await png(page, side, side, '#ff0000') });
      await expect(selection(page)).toBeVisible({ timeout: 20_000 });
      const box = await selection(page).boundingBox();
      if (!box) throw new Error('No image');
      expect(box.width).toBeLessThan(100);
      const start = await rectOf(page);
      const [, y = 0, width = 0] = start;
      const k = box.width / width;
      // Half-way from its middle to its edge, where a fingertip lands.
      const at = await centreOf(selection(page));
      await touch(cdp, { x: at.x, y: at.y + box.height / 4 }, 40);
      await expectRect(page, [start[0] ?? 0, y - 40 / k, width, width]);
      // A corner's area takes a finger still, and sizes it.
      const se = await centreOf(selection(page).locator('[data-handle="se"]'));
      await touch(cdp, se, 30);
      await expect
        .poll(async () => (await rectOf(page))[2], { timeout: 20_000 })
        .toBeGreaterThan(width + 5);
      await choices(page).filter({ hasText: 'Delete' }).click();
      await expect(selection(page)).toHaveCount(0);
    }
  });
});
