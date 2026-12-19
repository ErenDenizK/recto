/**
 * The select tool (DSN-116), against the built app with the engine: every kind of mark the app
 * makes is a target (a pen stroke, a highlighter stroke, a text box, a placed signature, a
 * picture); a tap selects the topmost under it, a tap on empty paper or Escape deselects; the
 * pill holds one line, or Delete; a drag moves, a corner resizes keeping the ratio, a text box
 * is made wider from its side and its lines flow again; arrows nudge; Delete removes; each one
 * undo step. The sign tool takes only the signatures it placed, and the image tool only
 * pictures.
 *
 * The selection box says what it holds: `data-mark-kind` and `data-mark-rect` (points).
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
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

interface Point {
  readonly x: number;
  readonly y: number;
}

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const editPill = (page: Page) => page.locator('[data-piece="edit"]');
const note = (page: Page) => page.locator('[data-edit-note]');
const choices = (page: Page) => editPill(page).locator('[data-choice]');
const selection = (page: Page) => page.locator('[data-selection-box]');
const marksLayer = (page: Page) => page.locator('[data-marks-layer="0"]');
const pageBox = (page: Page) => page.locator('[data-page-index="0"]').first();
const canvasOf = (page: Page) => page.locator('[data-page-index="0"] canvas[data-layer="page"]');
const undo = (page: Page) => rail(page).getByRole('button', { name: 'Undo', exact: true });
const redo = (page: Page) => rail(page).getByRole('button', { name: 'Redo', exact: true });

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

async function useTool(page: Page, tool: string): Promise<void> {
  const button = rail(page).locator(`[data-tool="${tool}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** A point of the first page, at a share of its box, client px. */
async function onPage(page: Page, x: number, y: number): Promise<Point> {
  const box = await pageBox(page).boundingBox();
  if (!box) throw new Error('No page');
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

/** Draws through `points` with the mouse. */
async function stroke(page: Page, points: readonly Point[]): Promise<void> {
  const [first, ...rest] = points;
  if (!first) return;
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of rest) await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.up();
}

/** A press at `from`, a move by (dx, dy) in steps, and a release. */
async function drag(page: Page, from: Point, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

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

/** The selected mark's rect in user space, as the engine lists it. */
async function rectOf(page: Page): Promise<number[]> {
  const value = await selection(page).getAttribute('data-mark-rect');
  return (value ?? '').split(' ').map(Number);
}

/** Waits for the selected mark's rect to become `expected` (points, within `near`). */
async function expectRect(page: Page, expected: readonly number[], near = 0.6): Promise<void> {
  await expect
    .poll(
      async () => {
        const rect = await rectOf(page);
        const close = rect.every((v, i) => Math.abs(v - (expected[i] ?? 0)) <= near);
        return close ? 'there' : rect.join(' ');
      },
      { timeout: 20_000 },
    )
    .toBe('there');
}

async function centreOf(page: Page): Promise<Point> {
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No selection');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The places of the five marks on the first page, as shares of its box. */
const AT = {
  pen: [0.15, 0.42],
  highlighter: [0.55, 0.42],
  textbox: [0.15, 0.6],
  signature: [0.75, 0.62],
} as const;

/**
 * Opens a document and makes one mark of each kind on its first page: a pen stroke, a
 * highlighter stroke, a text box, a drawn signature and a picture (centred on the part of the
 * page on screen, DSN-120); returns the picture's centre.
 */
async function everyKind(page: Page): Promise<Point> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();

  await useTool(page, 'pen');
  const pen = await onPage(page, ...AT.pen);
  await stroke(page, [pen, { x: pen.x + 60, y: pen.y + 20 }, { x: pen.x + 120, y: pen.y }]);
  await useTool(page, 'highlighter');
  const tint = await onPage(page, ...AT.highlighter);
  await stroke(page, [tint, { x: tint.x + 140, y: tint.y }]);
  await expect(page.locator('[data-mark-layer="0"]')).toHaveAttribute('data-ink', /; .*multiply/, {
    timeout: 20_000,
  });

  await useTool(page, 'textbox');
  const text = await onPage(page, ...AT.textbox);
  await page.mouse.click(text.x, text.y);
  await expect(page.locator('[data-textbox-editor]')).toBeFocused();
  await page.keyboard.type('Kutu');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-textbox-editor]')).toHaveCount(0, { timeout: 20_000 });

  await useTool(page, 'sign');
  const pad = await page.locator('[data-sign-pad]').boundingBox();
  if (!pad) throw new Error('No pad');
  await stroke(page, [
    { x: pad.x + pad.width * 0.2, y: pad.y + pad.height * 0.7 },
    { x: pad.x + pad.width * 0.4, y: pad.y + pad.height * 0.3 },
    { x: pad.x + pad.width * 0.6, y: pad.y + pad.height * 0.7 },
    { x: pad.x + pad.width * 0.8, y: pad.y + pad.height * 0.3 },
  ]);
  await page.locator('[data-sign-card]').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('[data-sign-card]')).toHaveCount(0);
  await expect(note(page)).toHaveText('Choose where to sign.');
  const sign = await onPage(page, ...AT.signature);
  await page.mouse.click(sign.x, sign.y);
  await expect(selection(page)).toHaveAttribute('data-sign-kind', 'ink', { timeout: 20_000 });

  await useTool(page, 'image');
  const chooser = page.waitForEvent('filechooser');
  await choices(page).filter({ hasText: 'Add image' }).click();
  await (await chooser).setFiles({
    name: 'red.png',
    mimeType: 'image/png',
    buffer: await png(page, 120, 60, '#ff0000'),
  });
  await expect(selection(page)).toBeVisible({ timeout: 20_000 });
  const picture = await selection(page).boundingBox();
  if (!picture) throw new Error('No picture');

  await useTool(page, 'select');
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '5', { timeout: 20_000 });
  return { x: picture.x + picture.width / 2, y: picture.y + picture.height / 2 };
}

/** Taps the page at `at` and waits for the kind selected. */
async function tapSelects(page: Page, at: Point, kind: string): Promise<void> {
  await page.mouse.click(at.x, at.y);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', kind, { timeout: 20_000 });
}

test('every kind of mark is selected by a tap; the pill says one line or offers Delete', async ({
  page,
}) => {
  const picture = await everyKind(page);
  await expect(note(page)).toHaveText('Select a mark to move or remove it.');
  await expect(choices(page)).toHaveCount(0);

  // A tap beside a stroke, inside its box, selects nothing; a tap on the stroke selects it.
  const pen = await onPage(page, ...AT.pen);
  await page.mouse.click(pen.x + 60, pen.y + 2);
  await expect(selection(page)).toHaveCount(0);
  await tapSelects(page, pen, 'pen');
  await expect(selection(page).locator('[data-handle]:visible')).toHaveCount(4);
  await expect(note(page)).toHaveCount(0);
  await expect(choices(page)).toHaveText(['Delete']);

  await tapSelects(page, await onPage(page, ...AT.highlighter), 'highlighter');
  const text = await onPage(page, ...AT.textbox);
  await tapSelects(page, { x: text.x + 10, y: text.y }, 'textbox');
  // A text box is made wider or narrower from its two sides only.
  await expect(selection(page).locator('[data-handle]:visible')).toHaveCount(2);
  await tapSelects(page, await onPage(page, ...AT.signature), 'signature');
  await tapSelects(page, picture, 'picture');

  // Escape deselects; so does a tap on empty paper.
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  await tapSelects(page, pen, 'pen');
  const empty = await onPage(page, 0.1, 0.7);
  await page.mouse.click(empty.x, empty.y);
  await expect(selection(page)).toHaveCount(0);
  await expect(note(page)).toHaveText('Select a mark to move or remove it.');
});

test('a mark moves, resizes from a corner, nudges and is deleted, each one undo step', async ({
  page,
}) => {
  const picture = await everyKind(page);
  await tapSelects(page, await onPage(page, ...AT.pen), 'pen');
  const start = await rectOf(page);
  const scale = ((await selection(page).boundingBox())?.width ?? 0) / (start[2] ?? 1);

  // A drag of the body moves it.
  await drag(page, await centreOf(page), 60, 40);
  await expectRect(page, [
    (start[0] ?? 0) + 60 / scale,
    (start[1] ?? 0) - 40 / scale,
    start[2] ?? 0,
    start[3] ?? 0,
  ]);
  const moved = await rectOf(page);

  // A corner resizes keeping the ratio.
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await drag(page, { x: box.x + box.width, y: box.y + box.height }, 40, 40);
  await expect
    .poll(async () => (await rectOf(page))[2] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((moved[2] ?? 0) + 10);
  const sized = await rectOf(page);
  const ratio = (r: number[]) => (r[2] ?? 1) / (r[3] ?? 1);
  expect(Math.abs(ratio(sized) - ratio(moved)) / ratio(moved)).toBeLessThan(0.08);

  // Arrows nudge by a point, Shift by ten.
  await selection(page).focus();
  await page.keyboard.press('ArrowRight');
  await expectRect(page, [(sized[0] ?? 0) + 1, ...sized.slice(1)]);
  await page.keyboard.press('Shift+ArrowDown');
  await expectRect(page, [(sized[0] ?? 0) + 1, (sized[1] ?? 0) - 10, ...sized.slice(2)]);

  // Each was one step: undo walks back through them, redo forward.
  await undo(page).click();
  await expectRect(page, [(sized[0] ?? 0) + 1, ...sized.slice(1)]);
  await undo(page).click();
  await expectRect(page, sized);
  await undo(page).click();
  await expectRect(page, moved, 1);
  await redo(page).click();
  await expectRect(page, sized);

  // Delete removes it (the key, then the pill), and undo brings it back.
  await selection(page).focus();
  await page.keyboard.press('Delete');
  await expect(selection(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '4', { timeout: 20_000 });
  await undo(page).click();
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '5', { timeout: 20_000 });
  await tapSelects(page, picture, 'picture');
  await choices(page).filter({ hasText: 'Delete' }).click();
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '4', { timeout: 20_000 });
  await undo(page).click();
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '5', { timeout: 20_000 });
});

test('the Delete pill follows a mark moved or nudged into the bottom band', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await useTool(page, 'pen');
  const pen = await onPage(page, 0.3, 0.3);
  await stroke(page, [pen, { x: pen.x + 120, y: pen.y }]);
  await useTool(page, 'select');
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '1', { timeout: 20_000 });
  await tapSelects(page, pen, 'pen');
  // Where the pill rests: on the page pill's line, or under the top bar (16 + 48 + 8).
  const top = () => editPill(page).evaluate((el) => Number.parseFloat(el.style.top));
  await expect.poll(top).toBe(900 - 16 - 48);

  // Dragged down into the band, the mark sends the pill under the top bar while it moves.
  const from = await centreOf(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, 600, { steps: 4 });
  await page.mouse.move(from.x, 858, { steps: 4 });
  await expect.poll(top).toBe(16 + 48 + 8);
  await page.mouse.up();
  await expect.poll(top).toBe(16 + 48 + 8);

  // Nudged back up out of it, the pill goes back to its line.
  await selection(page).focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowUp');
  await expect.poll(top).toBe(900 - 16 - 48);
});

test('a text box is made wider from its side and its lines flow again', async ({ page }) => {
  await everyKind(page);
  const text = await onPage(page, ...AT.textbox);
  await tapSelects(page, { x: text.x + 10, y: text.y }, 'textbox');
  const one = await rectOf(page);
  // Narrower than its word: it wraps, and grows down.
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await drag(page, { x: box.x + box.width, y: box.y + box.height / 2 }, -box.width * 0.5, 0);
  await expect
    .poll(async () => (await rectOf(page))[3] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((one[3] ?? 0) * 1.5);
  const two = await rectOf(page);
  expect(two[2] ?? 0).toBeLessThan((one[2] ?? 0) * 0.6);
  // Its top stays where it was.
  expect(Math.abs((two[1] ?? 0) + (two[3] ?? 0) - ((one[1] ?? 0) + (one[3] ?? 0)))).toBeLessThan(
    0.6,
  );
  await undo(page).click();
  await expectRect(page, one);
});

test('the sign tool takes only its signatures, the image tool only pictures', async ({ page }) => {
  await everyKind(page);
  await useTool(page, 'sign');
  await expect(page.locator('[data-sign-layer="0"] [data-sign-target]')).toHaveCount(1, {
    timeout: 20_000,
  });
  await useTool(page, 'image');
  const images = page.locator('[data-image-layer="0"] [data-image-target]');
  await expect(images).toHaveCount(1, { timeout: 20_000 });
  const picture = await images.boundingBox();
  const centre = await onPage(page, 0.5, 0.5);
  if (!picture) throw new Error('No picture');
  expect(Math.abs(picture.x + picture.width / 2 - centre.x)).toBeLessThan(2);
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('a finger tap selects a mark; its handles take a finger', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Open the sample' }).waitFor();
    await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await useTool(page, 'pen');
    // The mouse draws (a finger scrolls until a stylus is seen).
    const pen = await onPage(page, 0.2, 0.4);
    await stroke(page, [pen, { x: pen.x + 120, y: pen.y }]);
    await useTool(page, 'select');
    await expect(marksLayer(page)).toHaveAttribute('data-marks', '1', { timeout: 20_000 });
    // A fingertip a little off the stroke still takes it.
    await page.touchscreen.tap(pen.x + 60, pen.y + 8);
    await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen', { timeout: 20_000 });
    const handle = await selection(page).locator('[data-handle="se"]').boundingBox();
    expect(handle?.width).toBe(44);
  });
});
