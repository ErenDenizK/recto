/**
 * The shapes tool (DSN-117), against the built app with the engine: each kind (rectangle,
 * ellipse, line, arrow) is drawn by a drag in the pen's ink and width, the committed shape lies
 * within a pixel of the live one, Shift makes a square, a circle or a line at 0/45/90 degrees, a
 * press without a drag makes nothing; each shape is one undo step, is selected, moved, resized
 * (a rectangle or an ellipse freely from its corners, DSN-131, a line or an arrow by its ends, DSN-122)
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

/** Waits until no piece of the stage moves. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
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
    // An ink chosen with a shape selected is that shape's: let the last one go first.
    await page.keyboard.press('Escape');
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
  // The tool stays on for the next shape, and the last one can be moved at once (DSN-131).
  await expect(rail(page).locator('[data-tool="shapes"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(selection(page)).toHaveAttribute('data-sizing', 'ends');
});

test('a drawn shape is moved by its line, styled and deleted without another tool', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  await kind(page, 'ellipse');
  const from = await onPage(page, 0.3, 0.3);
  await draw(page, from, { x: from.x + 160, y: from.y + 120 });
  await expectShapes(page, 1);
  await expect(selection(page)).toHaveAttribute('data-sizing', 'free');
  // Just drawn: no pill comes up between one shape and the next.
  await expect(page.locator('[data-piece="edit"]')).toHaveCount(0);
  const [x = 0, y = 0, w = 0, h = 0] = (await shapes(page))[0]?.numbers ?? [];
  const at = async () => (await shapes(page))[0]?.numbers.map(Math.round);

  // The top of an ellipse moves it, and never squashes it.
  await drag(page, { x: from.x + 80, y: from.y + 1 }, 40, 30);
  await expect.poll(at, { timeout: 20_000 }).toEqual([x + 40, y + 30, w, h].map(Math.round));

  // Let go, a press inside it draws; a press on its line takes it again.
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  const middle = { x: from.x + 120, y: from.y + 90 };
  await draw(page, { x: middle.x - 20, y: middle.y - 15 }, { x: middle.x + 20, y: middle.y + 15 });
  await expectShapes(page, 2);
  await drag(page, { x: from.x + 120, y: from.y + 31 }, 0, -30);
  await expect.poll(at, { timeout: 20_000 }).toEqual([x + 40, y, w, h].map(Math.round));

  // An ink is the selected shape's, and Delete stands beside it.
  await pill(page).getByRole('button', { name: 'Red' }).click();
  await expect
    .poll(async () => (await shapes(page)).map((s) => s.color), { timeout: 20_000 })
    .toEqual(['#DB1C22', '#1A1A1A']);
  await page.locator('[data-piece="edit"]').getByRole('button', { name: 'Delete' }).click();
  await expectShapes(page, 1);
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
  // Its corners, and nothing on its sides, whose edge moves it (DSN-131).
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

/** A press on `from`, a move by (dx, dy) in steps, and a release. */
async function drag(page: Page, from: Point, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
}

async function centreOf(page: Page, handle: string): Promise<Point> {
  const box = await selection(page).locator(`[data-handle="${handle}"]`).boundingBox();
  if (!box) throw new Error(`No handle ${handle}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('a line and an arrow are sized by their ends, a rectangle freely from its corners', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  await drawAll(page);
  const [rectangle, , line, arrow] = await shapes(page);
  await useTool(page, 'select');
  const sheet = await pageBox(page).boundingBox();
  if (!sheet) throw new Error('No page');
  const listed = async (i: number) => (await shapes(page))[i]?.numbers.map(Math.round);

  // A line: a handle on each end and none on its box; a drag of its end moves that end alone.
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = line?.numbers ?? [];
  await page.mouse.click(sheet.x + (x1 + x2) / 2, sheet.y + (y1 + y2) / 2);
  await expect(selection(page)).toHaveAttribute('data-sizing', 'ends');
  await expect(selection(page).locator('[data-handle]:visible')).toHaveCount(2);
  const end = await centreOf(page, 'end');
  expect(Math.abs(end.x - (sheet.x + x2))).toBeLessThanOrEqual(1);
  expect(Math.abs(end.y - (sheet.y + y2))).toBeLessThanOrEqual(1);
  await drag(page, end, 40, -60);
  await useTool(page, 'shapes');
  await expect
    .poll(() => listed(2), { timeout: 20_000 })
    .toEqual([x1, y1, x2 + 40, y2 - 60].map(Math.round));
  await useTool(page, 'select');

  // An arrow: its start moved, its head stays where it points.
  const [a1 = 0, b1 = 0, a2 = 0, b2 = 0] = arrow?.numbers ?? [];
  await page.mouse.click(sheet.x + (a1 + a2) / 2, sheet.y + (b1 + b2) / 2);
  await expect(selection(page)).toHaveAttribute('data-sizing', 'ends');
  await drag(page, await centreOf(page, 'start'), -30, 30);
  await useTool(page, 'shapes');
  await expect
    .poll(async () => (await listed(3))?.slice(0, 4), { timeout: 20_000 })
    .toEqual([a1 - 30, b1 + 30, a2, b2].map(Math.round));
  // The head's tip is still the end.
  const [, , , , , , tipX = 0, tipY = 0] = (await shapes(page))[3]?.numbers ?? [];
  expect(Math.abs(tipX - a2)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(tipY - b2)).toBeLessThanOrEqual(0.5);
  await useTool(page, 'select');

  // A rectangle: a corner dragged across makes it wider alone, its left side and height kept.
  const [left = 0, top = 0, width = 0, height = 0] = rectangle?.numbers ?? [];
  await page.mouse.click(sheet.x + left + width / 2, sheet.y + top + height / 2);
  await expect(selection(page)).toHaveAttribute('data-sizing', 'free');
  await drag(page, await centreOf(page, 'se'), 50, 0);
  await useTool(page, 'shapes');
  await expect
    .poll(() => listed(0), { timeout: 20_000 })
    .toEqual([left, top, width + 50, height].map(Math.round));

  // Each was one step.
  await undo(page).click();
  await expect
    .poll(() => listed(0), { timeout: 20_000 })
    .toEqual(rectangle?.numbers.map(Math.round));
});

test('a shape is kept on its page while it is moved or sized, so its frame and its line agree', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  await kind(page, 'rectangle');
  await draw(page, await onPage(page, 0.7, 0.7), await onPage(page, 0.85, 0.8));
  await kind(page, 'line');
  await draw(page, await onPage(page, 0.2, 0.2), await onPage(page, 0.35, 0.25));
  await expectShapes(page, 2);
  await useTool(page, 'select');
  const sheet = await pageBox(page).boundingBox();
  if (!sheet) throw new Error('No page');
  /** The selection box against the page: how far past each edge it reaches (px, 0 within). */
  const past = async () => {
    const box = await selection(page).boundingBox();
    if (!box) throw new Error('No box');
    return [
      sheet.x - box.x,
      sheet.y - box.y,
      box.x + box.width - (sheet.x + sheet.width),
      box.y + box.height - (sheet.y + sheet.height),
    ].map((v) => Math.max(0, Math.round(v)));
  };

  // A corner dragged far past the page's corner: the box stops at the page's edges.
  await page.mouse.click(...(Object.values(await onPage(page, 0.77, 0.75)) as [number, number]));
  await expect(selection(page)).toHaveAttribute('data-sizing', 'free');
  const se = await centreOf(page, 'se');
  await page.mouse.move(se.x, se.y);
  await page.mouse.down();
  await page.mouse.move(se.x + 400, se.y + 600, { steps: 6 });
  expect(await past()).toEqual([0, 0, 0, 0]);
  await page.mouse.up();
  await expect(page.locator('[data-lift-under]')).toHaveCount(0, { timeout: 20_000 });
  expect(await past()).toEqual([0, 0, 0, 0]);
  // The whole of it kept on the page when its body is dragged past an edge, not only its centre.
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 900, box.y + box.height / 2, { steps: 6 });
  expect(await past()).toEqual([0, 0, 0, 0]);
  await page.mouse.up();
  await expect(page.locator('[data-lift-under]')).toHaveCount(0, { timeout: 20_000 });
  expect(await past()).toEqual([0, 0, 0, 0]);
  await useTool(page, 'shapes');
  const [left = 0, top = 0, width = 0, height = 0] =
    (await shapes(page)).find((s) => s.kind === 'rectangle')?.numbers ?? [];
  // Its outline (the stroke's centre line, CSS px of the page) lies on the page.
  expect(left).toBeGreaterThan(0);
  expect(top).toBeGreaterThan(0);
  expect(left + width).toBeLessThanOrEqual(sheet.width);
  expect(top + height).toBeLessThanOrEqual(sheet.height);

  // A line's ends stay on the page when its body is dragged past the page's left edge.
  await useTool(page, 'select');
  const mid = await onPage(page, 0.275, 0.225);
  await page.mouse.click(mid.x, mid.y);
  await expect(selection(page)).toHaveAttribute('data-sizing', 'ends');
  await page.mouse.move(mid.x, mid.y);
  await page.mouse.down();
  await page.mouse.move(mid.x - 900, mid.y, { steps: 6 });
  const start = await centreOf(page, 'start');
  expect(Math.round(start.x)).toBeGreaterThanOrEqual(Math.round(sheet.x));
  await page.mouse.up();
  await useTool(page, 'shapes');
  await expect
    .poll(async () => (await shapes(page)).find((s) => s.kind === 'line')?.numbers[0] ?? -1, {
      timeout: 20_000,
    })
    .toBeLessThan(1);
  const [x1 = -1] = (await shapes(page)).find((s) => s.kind === 'line')?.numbers ?? [];
  expect(x1).toBeGreaterThanOrEqual(-0.5);
});

/**
 * Records, in every animation frame from now on, the selection box's left edge, the left of
 * what is drawn for the mark while it moves (`data-lift-*`, a shape's outline), whether the page
 * is held (`data-lift-hold`), and whether the page's canvas has painted since it began.
 */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { frames: unknown[]; painted: boolean; recording: boolean };
    w.frames = [];
    w.painted = false;
    w.recording = true;
    const canvas = document.querySelector('[data-page-index="0"] canvas[data-layer="page"]');
    if (canvas) {
      new MutationObserver(() => {
        if ((canvas as HTMLElement).dataset.state === 'rendered') w.painted = true;
      }).observe(canvas, { attributes: true, attributeFilter: ['data-state'] });
    }
    const frame = () => {
      if (!w.recording) return;
      const box = document.querySelector('[data-selection-box]')?.getBoundingClientRect();
      const moving = document.querySelector('[data-shape-moved], [data-lift-thing]');
      const drawn = moving?.getBoundingClientRect();
      w.frames.push({
        box: box ? Math.round(box.left * 10) / 10 : null,
        drawn: drawn ? Math.round(drawn.left * 10) / 10 : null,
        held: document.querySelector('[data-lift-hold]') !== null,
        painted: w.painted,
      });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

interface FrameRecord {
  readonly box: number | null;
  readonly drawn: number | null;
  readonly held: boolean;
  readonly painted: boolean;
}

async function stopFrames(page: Page): Promise<FrameRecord[]> {
  return page.evaluate(() => {
    const w = window as unknown as { frames: FrameRecord[]; recording: boolean };
    w.recording = false;
    return w.frames;
  });
}

test('undo and redo of a move carry the shape between its places, never shown in both', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'shapes');
  await kind(page, 'rectangle');
  await draw(page, await onPage(page, 0.2, 0.2), await onPage(page, 0.4, 0.3));
  await expectShapes(page, 1);
  await useTool(page, 'select');
  const inside = await onPage(page, 0.3, 0.25);
  await page.mouse.click(inside.x, inside.y);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'shape');
  const first = await selection(page).boundingBox();
  if (!first) throw new Error('No box');
  await drag(page, inside, 200, 120);
  await expect(page.locator('[data-lift-under]')).toHaveCount(0, { timeout: 20_000 });
  const second = await selection(page).boundingBox();
  if (!second) throw new Error('No box');
  expect(Math.round(second.x - first.x)).toBe(200);

  for (const [step, at, to] of [
    ['Control+z', second.x, first.x],
    ['Control+Shift+z', first.x, second.x],
  ] as const) {
    // The mark's page renders, prepared as it is selected, have come.
    await expect(selection(page)).toHaveAttribute('data-lifted', '', { timeout: 20_000 });
    await recordFrames(page);
    await page.keyboard.press(step);
    await expect
      .poll(async () => Math.round((await selection(page).boundingBox())?.x ?? 0), {
        timeout: 20_000,
      })
      .toBe(Math.round(to));
    await expect(page.locator('[data-lift-hold]')).toHaveCount(0, { timeout: 20_000 });
    const frames = await stopFrames(page);
    const lefts = frames.map((f) => f.box ?? Number.NaN);
    // It travels: frames between its two places, each a little nearer the new one.
    const between = lefts.filter((x) => Math.abs(x - at) > 1 && Math.abs(x - to) > 1);
    expect(between.length).toBeGreaterThanOrEqual(4);
    // The frame travels with what is drawn for the mark (its outline lies a stroke inside it).
    const apart = frames.flatMap((f) =>
      f.drawn !== null && f.box !== null ? [f.drawn - f.box] : [],
    );
    expect(apart.length).toBeGreaterThanOrEqual(between.length);
    expect(Math.max(...apart) - Math.min(...apart)).toBeLessThanOrEqual(1);
    // No frame shows the mark in both places: once the page has painted it at its new place,
    // the page is held under the moving mark until it arrives there.
    for (const f of frames) {
      if (f.painted && !f.held) expect(Math.abs((f.box ?? 0) - to)).toBeLessThanOrEqual(1);
    }
  }
});

test.describe('by night', () => {
  test.use({ colorScheme: 'dark' });

  test('each ink in the pill keeps an edge that reads on its ground', async ({ page }) => {
    await open(page);
    await useTool(page, 'shapes');
    await settled(page);
    // The chosen ink, black, sits on the selection's fill: the edge between them holds 3:1.
    const black = pill(page).locator('[data-colour="#1A1A1A"] span').first();
    const at = await black.boundingBox();
    if (!at) throw new Error('No swatch');
    const shot = await page.screenshot({
      clip: { x: Math.floor(at.x) - 8, y: Math.floor(at.y + at.height / 2), width: 16, height: 1 },
    });
    const row = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = 1;
      const g = c.getContext('2d');
      g?.drawImage(image, 0, 0);
      return [...(g?.getImageData(0, 0, image.width, 1).data ?? [])];
    }, shot.toString('base64'));
    const lum = (i: number) => {
      const lin = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return (
        0.2126 * lin(row[i * 4] ?? 0) +
        0.7152 * lin(row[i * 4 + 1] ?? 0) +
        0.0722 * lin(row[i * 4 + 2] ?? 0)
      );
    };
    const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    // The fill 6 px out from the swatch; the edge within 2 px either side of its boundary.
    const ground = lum(2);
    const edge = Math.max(...[6, 7, 8, 9, 10].map((i) => contrast(lum(i), ground)));
    expect(edge).toBeGreaterThanOrEqual(3);
  });
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('a line’s end handles take a finger', async ({ page }) => {
    await open(page);
    await useTool(page, 'shapes');
    await kind(page, 'line');
    const from = await onPage(page, 0.2, 0.3);
    await draw(page, from, { x: from.x + 160, y: from.y + 40 });
    await expectShapes(page, 1);
    await useTool(page, 'select');
    await page.touchscreen.tap(from.x + 80, from.y + 20);
    await expect(selection(page)).toHaveAttribute('data-sizing', 'ends', { timeout: 20_000 });
    for (const end of ['start', 'end']) {
      const handle = await selection(page).locator(`[data-handle="${end}"]`).boundingBox();
      expect(handle?.width).toBe(44);
      expect(handle?.height).toBe(44);
    }
  });

  test('a finger moves a short line by its middle, its ends as they were', async ({ page }) => {
    await open(page);
    await useTool(page, 'shapes');
    await kind(page, 'line');
    const from = await onPage(page, 0.3, 0.3);
    await draw(page, from, { x: from.x + 28, y: from.y + 28 });
    await expectShapes(page, 1);
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (await shapes(page))[0]?.numbers ?? [];
    await useTool(page, 'select');
    await page.touchscreen.tap(from.x + 14, from.y + 14);
    await expect(selection(page)).toHaveAttribute('data-sizing', 'ends', { timeout: 20_000 });
    const cdp = await page.context().newCDPSession(page);
    const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', by = 0) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: from.x + 14 + by, y: from.y + 14, id: 1 }],
      });
    await finger('touchStart');
    for (let by = 10; by <= 60; by += 10) await finger('touchMove', by);
    await finger('touchEnd');
    await useTool(page, 'shapes');
    await expect
      .poll(async () => (await shapes(page))[0]?.numbers.map(Math.round), { timeout: 20_000 })
      .toEqual([x1 + 60, y1, x2 + 60, y2].map(Math.round));
  });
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
