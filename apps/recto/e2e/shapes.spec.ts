/**
 * The shapes tool (DSN-117), against the built app with the engine: each kind (rectangle,
 * ellipse, line, arrow) is drawn by a drag in the pen's ink and width, the committed shape lies
 * within a pixel of the live one, Shift makes a square, a circle or a line at 0/45/90 degrees, a
 * press without a drag makes nothing; each shape is one undo step, is selected, moved, resized
 * and deleted by the select tool, is not touched by the eraser, comes back after a reload and is
 * a /Square, /Circle or /Line (an arrow: /LE OpenArrow) of its colour, width and place in the
 * saved file.
 *
 * The layer lists the page's shapes in `data-shapes` (colour, width in points, and the outline
 * as drawn, CSS px of the page); the live shape carries its outline in `data-outline`.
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
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

interface Point {
  readonly x: number;
  readonly y: number;
}

type Kind = 'rectangle' | 'ellipse' | 'line' | 'arrow';

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const pill = (page: Page) => page.locator('[data-piece="shapes"]');
const layer = (page: Page) => page.locator('[data-shapes-layer="0"]');
const live = (page: Page) => page.locator('[data-shape-live]');
const selection = (page: Page) => page.locator('[data-selection-box]');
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

async function open(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', fixture('markdown-source.pdf'));
}

async function useTool(page: Page, tool: 'shapes' | 'select' | 'eraser'): Promise<void> {
  if ((await rail(page).count()) === 0) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  const button = rail(page).locator(`[data-tool="${tool}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

async function kind(page: Page, name: Kind): Promise<void> {
  const button = pill(page).locator(`[data-shape="${name}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** A point of the first page, at a share of its box, client px. */
async function onPage(page: Page, x: number, y: number): Promise<Point> {
  const box = await pageBox(page).boundingBox();
  if (!box) throw new Error('No page');
  return { x: box.x + box.width * x, y: box.y + box.height * y };
}

/** One listed shape: colour, width (pt), kind and the outline's numbers (CSS px). */
interface Listed {
  readonly color: string;
  readonly width: number;
  readonly kind: string;
  readonly numbers: number[];
}

const numbers = (outline: string) => (outline.match(/-?\d+\.\d+/g) ?? []).map(Number);

async function shapes(page: Page): Promise<Listed[]> {
  const value = (await layer(page).getAttribute('data-shapes')) ?? '';
  return value === ''
    ? []
    : value.split('; ').map((entry) => {
        const [color = '', width = '', kind = '', ...rest] = entry.split(' ');
        return { color, width: Number(width), kind, numbers: numbers(rest.join(' ')) };
      });
}

async function expectShapes(page: Page, count: number): Promise<void> {
  await expect.poll(async () => (await shapes(page)).length, { timeout: 20_000 }).toBe(count);
}

/**
 * Drags from `from` to `to` with the mouse (Shift held with `shift`) and returns the live
 * outline just before the release.
 */
async function draw(page: Page, from: Point, to: Point, shift = false): Promise<string> {
  await page.mouse.move(from.x, from.y);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  const outline = (await live(page).getAttribute('data-outline')) ?? '';
  await page.mouse.up();
  if (shift) await page.keyboard.up('Shift');
  return outline;
}

function expectNear(a: readonly number[], b: readonly number[], within = 1): void {
  expect(a.length).toBe(b.length);
  for (const [i, v] of a.entries())
    expect(Math.abs(v - (b[i] ?? Number.NaN))).toBeLessThanOrEqual(within);
}

/** The four kinds, side by side on the first page. */
const PLACES: Record<Kind, readonly [number, number, number, number]> = {
  rectangle: [0.1, 0.15, 0.4, 0.3],
  ellipse: [0.55, 0.15, 0.9, 0.3],
  line: [0.1, 0.4, 0.4, 0.5],
  arrow: [0.55, 0.5, 0.9, 0.4],
};

async function drawAll(page: Page): Promise<void> {
  for (const [i, name] of (Object.keys(PLACES) as Kind[]).entries()) {
    const [x1, y1, x2, y2] = PLACES[name];
    await kind(page, name);
    await draw(page, await onPage(page, x1, y1), await onPage(page, x2, y2));
    await expectShapes(page, i + 1);
  }
}

test('each kind is drawn by a drag and committed where it was shown, within a pixel', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  // Shapes on: the four kinds, then the pen's inks and widths; a rectangle, black, medium first.
  await expect(pill(page).getByRole('button')).toHaveCount(11);
  await expect(pill(page).getByRole('button', { name: 'Rectangle' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectShapes(page, 0);

  // A press without a drag makes nothing; the next drag makes one shape.
  const tap = await onPage(page, 0.2, 0.7);
  await page.mouse.click(tap.x, tap.y);
  await expect(live(page)).toHaveCount(0);

  for (const [i, name] of (Object.keys(PLACES) as Kind[]).entries()) {
    const [x1, y1, x2, y2] = PLACES[name];
    await kind(page, name);
    if (name === 'ellipse') await pill(page).getByRole('button', { name: 'Red' }).click();
    if (name === 'line') await pill(page).getByRole('button', { name: 'Thick' }).click();
    const shown = await draw(page, await onPage(page, x1, y1), await onPage(page, x2, y2));
    await expectShapes(page, i + 1);
    const made = (await shapes(page))[i];
    expect(made?.kind).toBe(name === 'arrow' ? 'line' : name);
    // The committed outline is the live one, within a pixel: the arrow's head included.
    expectNear(made?.numbers ?? [], numbers(shown));
    if (name === 'arrow') expect(made?.numbers).toHaveLength(10);
  }
  const listed = await shapes(page);
  expect(listed.map((s) => [s.color, s.width])).toEqual([
    ['#1A1A1A', 2],
    ['#DB1C22', 2],
    ['#DB1C22', 4],
    ['#DB1C22', 4],
  ]);
  // The tool stays on for the next shape and nothing is selected.
  await expect(rail(page).locator('[data-tool="shapes"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(selection(page)).toHaveCount(0);
});

test('Shift makes a square, a circle and a line at 0, 45 or 90 degrees', async ({ page }) => {
  await open(page);
  await useTool(page, 'shapes');
  const from = await onPage(page, 0.2, 0.2);

  await kind(page, 'rectangle');
  await draw(page, from, { x: from.x + 160, y: from.y + 60 }, true);
  await kind(page, 'ellipse');
  const at = await onPage(page, 0.6, 0.2);
  await draw(page, at, { x: at.x + 50, y: at.y + 120 }, true);
  await kind(page, 'line');
  const flat = await onPage(page, 0.2, 0.6);
  await draw(page, flat, { x: flat.x + 200, y: flat.y + 18 }, true);
  const slant = await onPage(page, 0.6, 0.6);
  await draw(page, slant, { x: slant.x + 120, y: slant.y + 100 }, true);
  await expectShapes(page, 4);

  const [square, circle, line, diagonal] = await shapes(page);
  const [, , sw = 0, sh = 0] = square?.numbers ?? [];
  expect(Math.abs(sw - sh)).toBeLessThanOrEqual(0.05);
  expect(sw).toBeGreaterThan(140);
  const [, , cw = 0, ch = 0] = circle?.numbers ?? [];
  expect(Math.abs(cw - ch)).toBeLessThanOrEqual(0.05);
  expect(ch).toBeGreaterThan(100);
  const [, y1 = 0, , y2 = 0] = line?.numbers ?? [];
  expect(Math.abs(y1 - y2)).toBeLessThanOrEqual(0.05);
  const [ax = 0, ay = 0, bx = 0, by = 0] = diagonal?.numbers ?? [];
  expect(Math.abs(bx - ax - (by - ay))).toBeLessThanOrEqual(0.05);
});

test('each shape is one undo step, and the eraser leaves shapes alone', async ({ page }) => {
  await open(page);
  await useTool(page, 'shapes');
  await drawAll(page);
  await undo(page).click();
  await expectShapes(page, 3);
  await undo(page).click();
  await expectShapes(page, 2);
  await redo(page).click();
  await expectShapes(page, 3);
  const before = await shapes(page);

  // An eraser drag right across them takes nothing: it takes ink only.
  await useTool(page, 'eraser');
  const a = await onPage(page, 0.05, 0.15);
  const b = await onPage(page, 0.95, 0.5);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 30 });
  await page.mouse.up();
  await expect(undo(page)).toBeEnabled();
  await useTool(page, 'shapes');
  await expectShapes(page, 3);
  expect(await shapes(page)).toEqual(before);
  // The eraser made no step: undo takes back the last shape.
  await undo(page).click();
  await expectShapes(page, 2);
});

test('the select tool moves, resizes and deletes a shape, each one step', async ({ page }) => {
  await open(page);
  await useTool(page, 'shapes');
  await drawAll(page);
  const original = (await shapes(page))[0];
  await useTool(page, 'select');

  // A rectangle is taken anywhere in its box; an arrow along its line only.
  const arrowMid = await onPage(page, 0.725, 0.45);
  const beside = await onPage(page, 0.6, 0.42);
  await page.mouse.click(beside.x, beside.y);
  await expect(selection(page)).toHaveCount(0);
  await page.mouse.click(arrowMid.x, arrowMid.y);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'shape');
  await page.keyboard.press('Escape');
  const inside = await onPage(page, 0.25, 0.22);
  await page.mouse.click(inside.x, inside.y);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'shape');
  await expect(selection(page).locator('[data-handle]:visible')).toHaveCount(4);
  const rect = async () =>
    ((await selection(page).getAttribute('data-mark-rect')) ?? '').split(' ').map(Number);
  const start = await rect();
  const scale = ((await selection(page).boundingBox())?.width ?? 0) / (start[2] ?? 1);

  // A drag of the body moves it.
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(centre.x, centre.y);
  await page.mouse.down();
  await page.mouse.move(centre.x + 30, centre.y + 20, { steps: 4 });
  await page.mouse.move(centre.x + 60, centre.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round(((await rect())[0] ?? 0) - (start[0] ?? 0)), { timeout: 20_000 })
    .toBe(Math.round(60 / scale));
  const moved = await rect();
  expect(moved[2]).toBeCloseTo(start[2] ?? 0, 1);

  // A corner resizes it.
  const after = await selection(page).boundingBox();
  if (!after) throw new Error('No box');
  const corner = { x: after.x + after.width, y: after.y + after.height };
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x + 20, corner.y + 20, { steps: 4 });
  await page.mouse.move(corner.x + 40, corner.y + 40, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => (await rect())[2] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((moved[2] ?? 0) + 10);
  // The outline is drawn from the moved and sized rect, its width unchanged.
  await useTool(page, 'shapes');
  const sized = (await shapes(page))[0];
  expect(sized?.width).toBe(2);
  await useTool(page, 'select');

  // Delete removes it; each change was one step.
  const shown = await onPage(page, 0.3, 0.27);
  await page.mouse.click(shown.x, shown.y);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'shape');
  await page.keyboard.press('Delete');
  await expect(selection(page)).toHaveCount(0, { timeout: 20_000 });
  await useTool(page, 'shapes');
  await expectShapes(page, 3);
  await undo(page).click();
  await expectShapes(page, 4);
  // Undo the resize and the move: the rectangle is where it was drawn.
  await undo(page).click();
  await undo(page).click();
  const rectangle = async () => (await shapes(page)).find((s) => s.kind === 'rectangle');
  await expect
    .poll(async () => (await rectangle())?.numbers.map(Math.round), { timeout: 20_000 })
    .toEqual(original?.numbers.map(Math.round));
});

test('shapes come back after a reload and are standard annotations in the saved file', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  await pill(page).getByRole('button', { name: 'Blue' }).click();
  await drawAll(page);
  const drawn = await shapes(page);

  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await useTool(page, 'shapes');
  await expectShapes(page, 4);
  expect(await shapes(page)).toEqual(drawn);
  // The kind and the ink are this device's.
  await expect(pill(page).getByRole('button', { name: 'Arrow' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(pill(page).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', saved);
  await useTool(page, 'shapes');
  await expectShapes(page, 4);
  const reopened = await shapes(page);
  expect(reopened.map((s) => [s.color, s.width, s.kind])).toEqual([
    ['#1760EE', 2, 'rectangle'],
    ['#1760EE', 2, 'ellipse'],
    ['#1760EE', 2, 'line'],
    ['#1760EE', 2, 'line'],
  ]);
  // The file's /Square, /Circle and /Line, read back by the engine: the arrow's head comes from
  // its /LE OpenArrow, the line has none.
  expect(reopened.map((s) => s.numbers.length)).toEqual([4, 4, 4, 10]);
  for (const [i, s] of reopened.entries()) expectNear(s.numbers, drawn[i]?.numbers ?? [], 0.5);
});
