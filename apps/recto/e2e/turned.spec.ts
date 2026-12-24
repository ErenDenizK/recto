/**
 * Upright here (DSN-159), against the built app: on a page turned by its file, in Pages, or by
 * both, a text box opens where the page is tapped and is committed as it was typed, a picture and
 * a signature (drawn, or an image) stand upright where they are put, and all of it is there and
 * upright in the saved file. A box whose page is turned after it turns with the page, and is
 * typed in and made narrower along its own lines.
 *
 * Each test leaves `screen.png` and `saved.pdf` in its output folder, to hold beside another
 * reader's render of the file. Placing is the engine's work, so this spec runs it.
 */
import { readFileSync, writeFileSync } from 'node:fs';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { NEAR, strays } from './near';

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  page.on('dialog', (dialog) => void dialog.accept());
});

/**
 * Text as typed and as the page draws it differ by their smoothing alone, up to 8.4 when turned;
 * a pixel aside it is over 19.
 */
const SAME = 12;

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Area extends Point {
  readonly width: number;
  readonly height: number;
}

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const choice = (page: Page, text: string) =>
  page.locator('[data-piece="edit"] [data-choice]').filter({ hasText: text });
const card = (page: Page) => page.locator('[data-sign-card]');
const editor = (page: Page) => page.locator('[data-textbox-editor]');
const selection = (page: Page) => page.locator('[data-selection-box]');
const sheet = (page: Page, index: number) => page.locator(`[data-page-index="${index}"]`).first();
const canvasOf = (page: Page, index: number) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);

async function boxOf(locator: Locator): Promise<Area> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('No box');
  return box;
}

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
  await expect(canvasOf(page, 0)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

/** Turns page `index` by `turns` quarters in Pages and goes to it in Edit. */
async function turnTo(page: Page, index: number, turns: number): Promise<void> {
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  const tile = page.getByRole('option').nth(index);
  await tile.click();
  await expect(tile).toHaveAttribute('aria-selected', 'true');
  for (let i = 0; i < turns; i++) {
    await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  }
  await tile.dblclick();
  await expect(page.getByRole('option')).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(canvasOf(page, index)).toHaveAttribute('data-state', 'rendered', {
    timeout: 30_000,
  });
}

async function choose(page: Page, tool: 'textbox' | 'image' | 'sign'): Promise<void> {
  const button = rail(page).locator(`[data-tool="${tool}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Nothing selected and the page painted. */
async function letGo(page: Page, index: number): Promise<void> {
  await expect(selection(page)).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  await expect(canvasOf(page, index)).toHaveAttribute('data-state', 'rendered');
}

/** `clip` of the screen, without the caret. */
function shot(page: Page, clip: Area): Promise<Buffer> {
  return page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
}

/** Page `index` as it is painted, whatever of it is on screen. */
async function painted(page: Page, index: number): Promise<Buffer> {
  await expect(canvasOf(page, index)).toHaveAttribute('data-state', 'rendered');
  const data = await canvasOf(page, index).evaluate(
    (canvas: HTMLCanvasElement) => canvas.toDataURL('image/png').split(',')[1] ?? '',
  );
  return Buffer.from(data, 'base64');
}

/** The mean difference of two pictures' values, 0 to 255; 255 when they differ in size. */
function apart(page: Page, a: Buffer, b: Buffer): Promise<number> {
  return page.evaluate(
    async (both) => {
      const [one, other] = await Promise.all(
        both.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const g = canvas.getContext('2d');
          if (!g) throw new Error('no 2d');
          g.drawImage(image, 0, 0);
          return g.getImageData(0, 0, canvas.width, canvas.height);
        }),
      );
      if (one?.width !== other?.width || one?.height !== other?.height) return 255;
      if (!one || !other) return 255;
      let sum = 0;
      for (let i = 0; i < one.data.length; i++) {
        sum += Math.abs((one.data[i] ?? 0) - (other.data[i] ?? 0));
      }
      return sum / one.data.length;
    },
    [a.toString('base64'), b.toString('base64')],
  );
}

/** The pixels of `clip` on screen. */
async function pixels(page: Page, clip: Area) {
  const png = await shot(page, clip);
  const read = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.drawImage(image, 0, 0);
    const { width, height } = canvas;
    const { data: rgba } = g.getImageData(0, 0, width, height);
    // As one string: a list of a million numbers takes seconds to come over.
    let bytes = '';
    for (let i = 0; i < rgba.length; i += 8192) {
      bytes += String.fromCharCode(...rgba.subarray(i, i + 8192));
    }
    return { width, height, data: btoa(bytes) };
  }, png.toString('base64'));
  return { ...read, data: Buffer.from(read.data, 'base64') };
}
type Pixels = Awaited<ReturnType<typeof pixels>>;

/** The grey levels of `image`. */
function greyOf({ width, height, data }: Pixels) {
  const level = (at: number) =>
    ((data[at] ?? 255) + (data[at + 1] ?? 255) + (data[at + 2] ?? 255)) / 3;
  return { width, height, grey: Array.from({ length: width * height }, (_, i) => level(i * 4)) };
}

/** The share of dark pixels in the part of `image` from (x, y), `w` by `h`, all in shares of it. */
function dark(image: Pixels, x: number, y: number, w: number, h: number): number {
  let count = 0;
  let all = 0;
  for (let j = Math.floor(y * image.height); j < Math.floor((y + h) * image.height); j++) {
    for (let i = Math.floor(x * image.width); i < Math.floor((x + w) * image.width); i++) {
      const at = (j * image.width + i) * 4;
      if (
        (image.data[at] ?? 255) + (image.data[at + 1] ?? 255) + (image.data[at + 2] ?? 255) <
        480
      ) {
        count++;
      }
      all++;
    }
  }
  return count / all;
}

/** An L reads upright: ink in its upper left and lower right, none in its upper right. */
function expectUprightL(image: Pixels): void {
  expect(dark(image, 0, 0, 0.3, 0.5)).toBeGreaterThan(0.03);
  expect(dark(image, 0.6, 0.6, 0.4, 0.4)).toBeGreaterThan(0.03);
  expect(dark(image, 0.45, 0, 0.55, 0.5)).toBe(0);
}

/** A PNG of 400 by 200 px: red above blue, or a black L on white. */
async function png(page: Page, kind: 'halves' | 'L'): Promise<Buffer> {
  const data = await page.evaluate((kind) => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.fillStyle = kind === 'halves' ? '#e00000' : '#ffffff';
    g.fillRect(0, 0, 400, 200);
    g.fillStyle = kind === 'halves' ? '#0000e0' : '#101010';
    if (kind === 'halves') g.fillRect(0, 100, 400, 100);
    else {
      g.fillRect(40, 20, 24, 160);
      g.fillRect(40, 156, 320, 24);
    }
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  }, kind);
  return Buffer.from(data, 'base64');
}

/** The part of page `index` on screen, clear of the pieces over it. */
async function shownPart(page: Page, index: number): Promise<Area> {
  const box = await boxOf(sheet(page, index));
  const top = Math.max(box.y, 90);
  const foot = Math.min(box.y + box.height, 780);
  return { x: box.x, y: top, width: box.width, height: foot - top };
}

/** An empty spot of the page at least `width` by `height`, its top left; else a failure. */
async function emptySpot(page: Page, index: number, width: number, height: number): Promise<Point> {
  const part = await shownPart(page, index);
  const image = await pixels(page, part);
  for (let y = 30; y + height < image.height; y += 20) {
    for (let x = 60; x + width < image.width - 60; x += 20) {
      const share = dark(
        image,
        x / image.width,
        y / image.height,
        width / image.width,
        height / image.height,
      );
      if (share === 0) return { x: part.x + x, y: part.y + y };
    }
  }
  throw new Error('No empty spot');
}

/** `area` inside page `index`, for a rect that must not leave it. */
async function expectOnPage(page: Page, index: number, area: Area): Promise<void> {
  const box = await boxOf(sheet(page, index));
  expect(area.x).toBeGreaterThanOrEqual(box.x - 1);
  expect(area.y).toBeGreaterThanOrEqual(box.y - 1);
  expect(area.x + area.width).toBeLessThanOrEqual(box.x + box.width + 1);
  expect(area.y + area.height).toBeLessThanOrEqual(box.y + box.height + 1);
}

const CASES = [
  { by: 'the file', name: 'rotated-pages.pdf', index: 1, turns: 0, shown: 90 },
  { by: 'the file', name: 'rotated-pages.pdf', index: 2, turns: 0, shown: 180 },
  { by: 'the file', name: 'rotated-pages.pdf', index: 3, turns: 0, shown: 270 },
  { by: 'the app', name: 'simple-text.pdf', index: 0, turns: 1, shown: 90 },
  { by: 'the app', name: 'simple-text.pdf', index: 0, turns: 2, shown: 180 },
  { by: 'the app', name: 'simple-text.pdf', index: 0, turns: 3, shown: 270 },
  { by: 'both', name: 'rotated-pages.pdf', index: 3, turns: 2, shown: 90 },
  { by: 'both', name: 'rotated-pages.pdf', index: 1, turns: 1, shown: 180 },
  { by: 'both', name: 'rotated-pages.pdf', index: 2, turns: 1, shown: 270 },
  { by: 'both', name: 'rotated-pages.pdf', index: 1, turns: 3, shown: 0 },
] as const;

for (const { by, name, index, turns, shown } of CASES) {
  test(`what is put on a page turned ${shown} by ${by} stands upright, there and in the file`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto('./');
    await page.getByRole('button', { name: 'Open the sample' }).waitFor();
    await drop(
      page,
      name,
      readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url)),
    );
    await turnTo(page, index, turns);

    // A picture, in the middle of what is seen: its red half above its blue one.
    await choose(page, 'image');
    let chooser = page.waitForEvent('filechooser');
    await choice(page, 'Add image').click();
    await (await chooser).setFiles({
      name: 'halves.png',
      mimeType: 'image/png',
      buffer: await png(page, 'halves'),
    });
    await expect(selection(page)).toBeVisible({ timeout: 20_000 });
    const picture = await boxOf(selection(page));
    expect(picture.width / picture.height).toBeCloseTo(2, 1);
    await letGo(page, index);
    const halves = async () => {
      const image = await pixels(page, picture);
      const colour = (y: number) => {
        const at = (Math.floor(y * image.height) * image.width + (image.width >> 1)) * 4;
        return [image.data[at] ?? 0, image.data[at + 1] ?? 0, image.data[at + 2] ?? 0].map((v) =>
          v > 128 ? 1 : 0,
        );
      };
      return [colour(0.25), colour(0.75)];
    };
    await expect.poll(halves).toEqual([
      [1, 0, 0],
      [0, 0, 1],
    ]);

    // A text box: where the tap was, along the page as seen, and committed as it was typed.
    await choose(page, 'textbox');
    const spot = await emptySpot(page, index, 220, 60);
    const tap = { x: spot.x + 10, y: spot.y + 20 };
    await page.mouse.click(tap.x, tap.y);
    await expect(editor(page)).toBeFocused();
    const empty = await boxOf(editor(page));
    expect(Math.abs(empty.x - tap.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(empty.y + empty.height / 2 - tap.y)).toBeLessThanOrEqual(1.5);
    await page.keyboard.type('Merhaba ışık');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Son');
    const typed = await boxOf(editor(page));
    expect(typed.width).toBeGreaterThan(typed.height * 1.5);
    await expectOnPage(page, index, typed);
    const before = await shot(page, typed);
    expect(dark(await pixels(page, typed), 0, 0, 1, 1)).toBeGreaterThan(0.05);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
    const box = await boxOf(selection(page));
    for (const side of ['x', 'y', 'width', 'height'] as const) {
      expect(Math.abs(box[side] - typed[side]), side).toBeLessThanOrEqual(1.5);
    }
    await letGo(page, index);
    await expect.poll(async () => apart(page, before, await shot(page, typed))).toBeLessThan(SAME);

    // Two signatures, an L each: one drawn, one an image.
    await choose(page, 'sign');
    await expect(card(page)).toHaveAttribute('data-sign-card', 'new');
    const pad = await boxOf(page.locator('[data-sign-pad]'));
    const on = (x: number, y: number) => [pad.x + pad.width * x, pad.y + pad.height * y] as const;
    await page.mouse.move(...on(0.25, 0.2));
    await page.mouse.down();
    await page.mouse.move(...on(0.25, 0.8), { steps: 10 });
    await page.mouse.move(...on(0.7, 0.8), { steps: 10 });
    await page.mouse.up();
    await card(page).getByRole('button', { name: 'Save', exact: true }).click();
    for (const way of ['drawn', 'image']) {
      if (way === 'image') {
        await choice(page, 'Signatures').click();
        await card(page).getByRole('button', { name: 'New signature' }).click();
        chooser = page.waitForEvent('filechooser');
        await card(page).locator('[data-sign-way="upload"]').click();
        await (await chooser).setFiles({
          name: 'l.png',
          mimeType: 'image/png',
          buffer: await png(page, 'L'),
        });
        await card(page).getByRole('button', { name: 'Save', exact: true }).click();
      }
      await expect(card(page)).toHaveCount(0);
      const free = await emptySpot(page, index, 180, 130);
      await page.mouse.click(free.x + 90, free.y + 65);
      await expect(selection(page)).toBeVisible({ timeout: 20_000 });
      const area = await boxOf(selection(page));
      expect(area.width).toBeGreaterThan(area.height);
      expect(Math.abs(area.x + area.width / 2 - free.x - 90)).toBeLessThanOrEqual(3);
      expect(Math.abs(area.y + area.height / 2 - free.y - 65)).toBeLessThanOrEqual(3);
      await letGo(page, index);
      await expect.poll(async () => dark(await pixels(page, area), 0, 0, 1, 1)).toBeGreaterThan(0);
      expectUprightL(await pixels(page, area));
    }

    // The saved file, opened again, shows the same.
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    const seen = await painted(page, index);
    writeFileSync(test.info().outputPath('screen.png'), seen);
    const download = page.waitForEvent('download');
    await page.keyboard.press('Control+s');
    const path = test.info().outputPath('saved.pdf');
    await (await download).saveAs(path);
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
    await drop(page, 'saved.pdf', readFileSync(path));
    await turnTo(page, index, 0);
    await choose(page, 'textbox');
    const target = page.locator(`[data-marks-layer="${index}"] [data-mark-target="textbox"]`);
    await expect(target).toHaveCount(1, { timeout: 30_000 });

    // And its box takes text again, along the page as seen.
    const kept = await boxOf(target);
    expect(kept.width).toBeGreaterThan(kept.height * 1.5);
    await page.mouse.click(kept.x + kept.width / 2, kept.y + kept.height / 2);
    await expect(editor(page)).toHaveValue('Merhaba ışık\nSon');
    const again = await boxOf(editor(page));
    expect(Math.abs(again.x - kept.x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(again.y - kept.y)).toBeLessThanOrEqual(1.5);
    await page.keyboard.press('Escape');
    await letGo(page, index);
    await page.getByRole('button', { name: 'Read', exact: true }).click();
    await expect.poll(async () => apart(page, seen, await painted(page, index))).toBeLessThan(1);
  });
}

test('a box turns with its page, and is typed in and made narrower along its own lines', async ({
  page,
  browserName,
}) => {
  test.setTimeout(120_000);
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  const bytes = readFileSync(new URL('../../../test/fixtures/simple-text.pdf', import.meta.url));
  await drop(page, 'simple-text.pdf', bytes);
  await turnTo(page, 0, 0);
  await choose(page, 'textbox');
  const spot = await emptySpot(page, 0, 300, 80);
  await page.mouse.click(spot.x + 10, spot.y + 20);
  await page.keyboard.type('one two three four');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
  const straight = await boxOf(selection(page));
  await letGo(page, 0);

  await turnTo(page, 0, 1);
  await choose(page, 'textbox');
  const target = page.locator('[data-marks-layer="0"] [data-mark-target="textbox"]');
  await expect(target).toHaveCount(1, { timeout: 30_000 });
  const down = await boxOf(target);
  expect(down.height / down.width).toBeCloseTo(straight.width / straight.height, 0);

  // Typed in, its field lies where its text does, turned with the page.
  await page.mouse.click(down.x + down.width / 2, down.y + down.height / 2);
  await expect(editor(page)).toBeFocused();
  const field = await boxOf(editor(page));
  for (const side of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(field[side] - down[side]), side).toBeLessThanOrEqual(1.5);
  }
  await page.keyboard.press('End');
  await page.keyboard.type(' five');
  const typed = await boxOf(editor(page));
  expect(typed.height).toBeGreaterThan(field.height + 10);
  const before = await shot(page, typed);
  const letters = greyOf(await pixels(page, typed));
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(selection(page)).toHaveAttribute('data-mark-text', 'one two three four five');

  // Its sides are above and below: the lower one drawn up, its lines flow again.
  await expect(selection(page).locator('[data-handle="e"]')).toBeHidden();
  const handle = await boxOf(selection(page).locator('[data-handle="s"]'));
  const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - typed.height * 0.4, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await boxOf(selection(page))).width, { timeout: 20_000 })
    .toBeGreaterThan(typed.width * 1.8);
  const narrow = await boxOf(selection(page));
  // Its first line stays: the right edge is where it was.
  expect(Math.abs(narrow.x + narrow.width - typed.x - typed.width)).toBeLessThanOrEqual(1.5);
  expect(narrow.height).toBeLessThan(typed.height * 0.7);
  await page.screenshot({ path: test.info().outputPath('narrow.png') });
  await letGo(page, 0);
  await rail(page).getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(async () => strays(letters, greyOf(await pixels(page, typed))), { timeout: 20_000 })
    // Firefox sets the field's turned letters up to half a pixel along their line besides, which
    // makes the same letters score 2.6; without its last word the line scores 7.6.
    .toBeLessThan(browserName === 'firefox' ? 3 : NEAR);
  if (browserName !== 'chromium') return;
  expect(await apart(page, before, await shot(page, typed))).toBeLessThan(SAME);
});
