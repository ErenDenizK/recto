/**
 * A paragraph's style (DSN-118, PF-33), against the built app: while a paragraph is open its
 * pill holds the pen's four inks, B and I; blue, bold and italic each restyle the whole
 * paragraph, the caret and the typing stay, and the page shows them (the ink's colour, more ink
 * for bold, a slant). Undo and redo step through them, a reload restores them and the saved
 * file holds them.
 *
 * The style is the engine's work, so this spec runs it. Pixels are read from screenshots of the
 * paragraph with no editor open.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url);

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 2,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  page.on('dialog', (dialog) => void dialog.accept());
});

const body = (page: Page) =>
  page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
const piece = (page: Page) => page.locator('[data-piece="edit"]');
const rail = (page: Page) => page.locator('[data-piece="rail"]');
const firstPage = (page: Page) => page.locator('[data-page-index="0"] canvas[data-layer="page"]');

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
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

async function editMode(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(body(page)).toBeVisible({ timeout: 30_000 });
}

interface Ink {
  /** Pixels darker than mid-grey. */
  readonly ink: number;
  /** Their mean blue minus mean red. */
  readonly blue: number;
  /** How much sharper the lines' columns are with a 12° slant taken out: over 1 when slanted. */
  readonly lean: number;
}

/** What the paragraph's pixels show, with no editor open. */
async function inkOf(page: Page): Promise<Ink> {
  await page.mouse.move(2, 2);
  const box = await body(page).boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  const png = await page.screenshot({ clip: box });
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d');
    ctx.drawImage(bitmap, 0, 0);
    const { width: w, height: h, data: px } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let ink = 0;
    let red = 0;
    let blue = 0;
    const rows: number[][] = [];
    for (let y = 0; y < h; y++) {
      const row: number[] = [];
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = px[i] ?? 255;
        const g = px[i + 1] ?? 255;
        const b = px[i + 2] ?? 255;
        if (0.3 * r + 0.59 * g + 0.11 * b < 160) {
          ink++;
          red += r;
          blue += b;
          row.push(x);
        }
      }
      rows.push(row);
    }
    // Per line (a run of rows with ink): how much sharper its column histogram is with a 12°
    // slant taken out than as drawn. Upright strokes are sharpest as drawn (under 1).
    const sharpness = (from: number, to: number, slant: number) => {
      const columns = new Map<number, number>();
      for (let y = from; y < to; y++) {
        for (const x of rows[y] ?? []) {
          const c = Math.round(x - slant * (to - y));
          columns.set(c, (columns.get(c) ?? 0) + 1);
        }
      }
      let sum = 0;
      for (const n of columns.values()) sum += n * n;
      return sum;
    };
    const ratios: number[] = [];
    let start = -1;
    for (let y = 0; y <= h; y++) {
      const has = y < h && (rows[y]?.length ?? 0) > 0;
      if (has && start < 0) start = y;
      if (!has && start >= 0) {
        if (y - start >= 8) ratios.push(sharpness(start, y, 0.2126) / sharpness(start, y, 0));
        start = -1;
      }
    }
    const lean = ratios.reduce((a, b) => a + b, 0) / Math.max(1, ratios.length);
    return { ink, blue: ink > 0 ? (blue - red) / ink : 0, lean };
  }, png.toString('base64'));
}

/** Whether the paragraph's text ends with what was typed (its label is cut short). */
async function typed(page: Page): Promise<boolean> {
  const field = page.locator('[data-edit-field]');
  const box = await body(page).boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  await expect(field).toBeFocused({ timeout: 20_000 });
  const text = await field.inputValue();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-editor]')).toHaveCount(0, { timeout: 20_000 });
  return text.endsWith(' ok');
}

/** Blue, bold and slanted against `plain`. */
function styled(now: Ink, plain: Ink): boolean {
  return now.blue > 80 && now.ink > plain.ink * 1.1 && now.lean > 1 && plain.lean < 1;
}

test('blue, bold and italic restyle the open paragraph and stay', async ({ page }) => {
  // A long test (three restyles, each undone and redone, a save and a reopen): 14 s on a quick
  // CI runner and over the default 30 s on a slow one since the pieces move (DSN-119), because
  // every press waits for its button to stand still.
  test.setTimeout(90_000);
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  await editMode(page);
  const plain = await inkOf(page);
  expect(plain.blue).toBeLessThan(30);

  // Open the paragraph at its end: the pill holds the inks, B and I; blue, B and I are not marked.
  const box = await body(page).boundingBox();
  if (!box) throw new Error('no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  const field = page.locator('[data-edit-field]');
  await expect(field).toBeFocused();
  const blue = piece(page).getByRole('button', { name: 'Blue' });
  const bold = piece(page).getByRole('button', { name: 'Bold' });
  const italic = piece(page).getByRole('button', { name: 'Italic' });
  await expect(blue).toHaveAttribute('aria-pressed', 'false');
  await expect(bold).toHaveAttribute('aria-pressed', 'false');

  await blue.click();
  await expect(blue).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
  await bold.click();
  await expect(bold).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
  await italic.click();
  await expect(italic).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
  // The caret and the typing stayed: what is typed now goes into the paragraph.
  await expect(field).toBeFocused();
  await page.keyboard.type(' ok');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-editor]')).toHaveCount(0, { timeout: 20_000 });
  expect(await typed(page)).toBe(true);
  await expect.poll(async () => styled(await inkOf(page), plain), { timeout: 20_000 }).toBe(true);

  // Undo the text, then the italic: upright again, still blue and bold. Redo brings both back.
  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expect(redo).toBeEnabled({ timeout: 20_000 });
  await expect.poll(() => typed(page), { timeout: 20_000 }).toBe(false);
  await undo.click();
  await expect
    .poll(
      async () => {
        const now = await inkOf(page);
        return now.blue > 80 && now.ink > plain.ink * 1.1 && now.lean < 1;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  // Each redo once the one before has landed: the slant, then the text.
  await redo.click();
  await expect.poll(async () => styled(await inkOf(page), plain), { timeout: 20_000 }).toBe(true);
  await redo.click();
  await expect(redo).toBeDisabled({ timeout: 20_000 });
  await expect.poll(() => typed(page), { timeout: 20_000 }).toBe(true);

  // A reload restores it.
  await page.reload();
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await editMode(page);
  await expect.poll(async () => styled(await inkOf(page), plain), { timeout: 20_000 }).toBe(true);

  // The saved file, opened alone, holds it.
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const bytes = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', bytes);
  await editMode(page);
  expect(await typed(page)).toBe(true);
  await expect.poll(async () => styled(await inkOf(page), plain), { timeout: 20_000 }).toBe(true);
});
