/**
 * Notes on a page (DSN-184), against the built app with the engine: the tool places one with a tap
 * and the caret is in its card; Escape writes it; it opens again with a tap, moves, and goes when it
 * is emptied; each is one step of the history. While reading, a note somebody else left is read with
 * their name and changed, the reading mode's keys take that back, and the saved file holds both.
 *
 * A note's button says where it is: `data-note` (its id) and `data-note-rect` (points).
 */
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

import { expect, type Page, test } from '@playwright/test';

import { rawPdf } from './raw-pdf';

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1440, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  page.on('dialog', (dialog) => void dialog.accept());
});

const TURKISH = 'ğüşiöç İı\nikinci satır';
const THEIRS = 'Please check this sum';

/** A page with one note on it by somebody else; the second page is turned by the file. */
function document(): Buffer {
  const text = 'BT /F1 12 Tf 72 640 Td (A page to write notes on) Tj ET';
  const page = (contents: number, more: string) =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contents} 0 R ` +
    `/Resources << /Font << /F1 3 0 R >> >> ${more}>>`;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    page(5, '/Annots [7 0 R] '),
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    page(5, '/Rotate 90 '),
    '<< /Type /Annot /Subtype /Text /Rect [300 500 320 520] /NM (theirs) /F 28 /Name /Comment ' +
      `/T (Selin Kaya) /Contents (${THEIRS}) /C [1 0.6 0.2] >>`,
  ]);
}

const canvasOf = (page: Page, index = 0) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);
const notes = (page: Page, index = 0) => page.locator(`[data-notes="${index}"] [data-note]`);
const theirs = (page: Page) => page.locator('[data-note="theirs"]');
const ours = (page: Page) => page.locator('[data-note^="recto-note-"]');
const paper = (page: Page, index = 0) => page.locator(`[data-notes="${index}"] [data-note-paper]`);
const card = (page: Page) => page.locator('[data-note-card]:not([data-leaving])');
const words = (page: Page) => card(page).getByRole('textbox', { name: 'Note' });
const rail = (page: Page) => page.locator('[data-piece="rail"]');

async function drop(page: Page, name: string, bytes: Buffer): Promise<void> {
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([raw], name, { type: 'application/pdf' }));
      window.document.body.dispatchEvent(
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
  await drop(page, 'notes.pdf', document());
  await expect(theirs(page)).toHaveCount(1, { timeout: 30_000 });
}

/**
 * Lets a test hold what the app asks of its workers, by a word in the message: `data-hold` keeps such
 * messages until it goes, `data-refuses` throws. Called before the app is opened.
 */
async function holdWorkers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const flags = () => window.document.documentElement.dataset;
    for (const proto of [Worker.prototype, MessagePort.prototype]) {
      // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own `this`
      const post = proto.postMessage as (this: unknown, ...args: unknown[]) => void;
      proto.postMessage = function (this: unknown, ...args: unknown[]) {
        const asks = (word?: string) =>
          word !== undefined && JSON.stringify([args[0]]).includes(word);
        if (asks(flags().refuses)) throw new Error('refused by the test');
        if (!asks(flags().hold)) {
          post.apply(this, args);
          return;
        }
        const watch = new MutationObserver(() => {
          if (asks(flags().hold)) return;
          watch.disconnect();
          post.apply(this, args);
        });
        watch.observe(window.document.documentElement, { attributes: true });
      };
    }
  });
}
const setWorkers = (page: Page, how: 'hold' | 'refuses', word: string | null) =>
  page.evaluate(
    ([how, word]) => {
      const root = window.document.documentElement;
      if (word === null) root.removeAttribute(`data-${how}`);
      else root.setAttribute(`data-${how}`, word);
    },
    [how, word] as const,
  );

async function noteTool(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const tool = rail(page).locator('[data-tool="note"]');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(paper(page)).toBeVisible();
}

/** Clicks the paper of page `index` at a share of its box; returns the point. */
async function tapPaper(page: Page, x: number, y: number, index = 0) {
  const box = await paper(page, index).boundingBox();
  if (!box) throw new Error('No page');
  const at = { x: box.x + box.width * x, y: box.y + box.height * y };
  await page.mouse.click(at.x, at.y);
  return at;
}

const middle = async (of: ReturnType<typeof ours>) => {
  const box = await of.boundingBox();
  if (!box) throw new Error('No note');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const rectOf = (of: ReturnType<typeof ours>) => of.getAttribute('data-note-rect');

/** Whether the page itself shows a yellow sheet at `at`, a point of the window. */
const yellowAt = (page: Page, at: { x: number; y: number }, index = 0) =>
  canvasOf(page, index).evaluate((canvas: HTMLCanvasElement, at) => {
    const r = canvas.getBoundingClientRect();
    const k = canvas.width / r.width;
    // Under its two lines of writing, left of the fold.
    const x = Math.round((at.x - r.left) * k) - 3;
    const y = Math.round((at.y - r.top) * k) + 5;
    const [red = 0, , blue = 0] = canvas.getContext('2d')?.getImageData(x, y, 1, 1).data ?? [];
    return red > 230 && blue < 60;
  }, at);

/** The objects of a saved file as text: what stands in it plainly and in its packed streams. */
function written(bytes: Buffer): string {
  let text = bytes.toString('latin1');
  for (const { index } of text.matchAll(/(?<!end)stream\r?\n/g)) {
    const start = index + (text[index + 6] === '\r' ? 8 : 7);
    try {
      text += inflateSync(bytes.subarray(start)).toString('latin1');
    } catch {
      // Not packed this way: an image, or a stream that is plain.
    }
  }
  return text;
}

test('a note is left with a tap, opened again, moved, and gone once it is emptied', async ({
  page,
}) => {
  await open(page);
  await noteTool(page);
  await expect(page.locator('[data-edit-note]')).toHaveText('Tap the page to leave a note.');

  // Tapped and left with nothing in it, it was never there.
  await tapPaper(page, 0.3, 0.6);
  await expect(words(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.locator('[data-note-sheet]')).toHaveCount(0);
  await expect(ours(page)).toHaveCount(0);

  const at = await tapPaper(page, 0.3, 0.4);
  await expect(words(page)).toBeFocused();
  await expect(page.locator('[data-note-sheet]')).toBeVisible();
  await expect(card(page).getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await page.keyboard.type(TURKISH);
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(ours(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(ours(page)).toHaveAccessibleName(`Note: ${TURKISH}`);
  await expect(ours(page)).toBeFocused();
  // The page paints it itself, where it was tapped.
  await expect(page.locator('[data-note-sheet]')).toHaveCount(0, { timeout: 20_000 });
  const stands = await middle(ours(page));
  expect(Math.hypot(stands.x - at.x, stands.y - at.y)).toBeLessThan(2);
  await expect.poll(() => yellowAt(page, stands)).toBe(true);

  // Opened again, the press that closes it places nothing.
  await ours(page).click();
  await expect(words(page)).toHaveValue(TURKISH);
  await expect(words(page)).toBeFocused();
  await tapPaper(page, 0.6, 0.7);
  await expect(card(page)).toHaveCount(0);
  await expect(notes(page)).toHaveCount(2);

  const before = await rectOf(ours(page));
  await page.mouse.move(stands.x, stands.y);
  await page.mouse.down();
  await page.mouse.move(stands.x + 60, stands.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => rectOf(ours(page)), { timeout: 20_000 }).not.toBe(before);
  await expect(card(page)).toHaveCount(0);
  const moved = await rectOf(ours(page));
  const there = await middle(ours(page));
  expect(Math.hypot(there.x - stands.x - 60, there.y - stands.y - 40)).toBeLessThan(2);
  await expect.poll(() => yellowAt(page, there), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => yellowAt(page, stands)).toBe(false);

  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expect.poll(() => rectOf(ours(page)), { timeout: 20_000 }).toBe(before);
  await redo.click();
  await expect.poll(() => rectOf(ours(page)), { timeout: 20_000 }).toBe(moved);

  await ours(page).focus();
  await page.keyboard.press('Enter');
  await expect(words(page)).toBeFocused();
  await words(page).fill('');
  await page.keyboard.press('Escape');
  await expect(ours(page)).toHaveCount(0, { timeout: 20_000 });
  await undo.click();
  await expect(ours(page)).toHaveAccessibleName(`Note: ${TURKISH}`, { timeout: 20_000 });
  // The card's own Delete.
  await ours(page).click();
  await card(page).getByRole('button', { name: 'Delete' }).click();
  await expect(ours(page)).toHaveCount(0, { timeout: 20_000 });
});

for (const [slow, word] of [
  ['written', 'createAnnotation'],
  ['listed by its page', 'listAnnotations'],
] as const) {
  test(`the next note keeps its place and its caret while the last is still to be ${slow}`, async ({
    page,
  }) => {
    await holdWorkers(page);
    await open(page);
    await noteTool(page);
    await tapPaper(page, 0.3, 0.4);
    await page.keyboard.type('first');
    await setWorkers(page, 'hold', word);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await tapPaper(page, 0.6, 0.7);
    if (word === 'createAnnotation') await setWorkers(page, 'hold', null);
    await expect(words(page)).toHaveValue('');
    await expect(words(page)).toBeFocused();
    await page.keyboard.type('second');
    await setWorkers(page, 'hold', null);
    await expect(ours(page)).toHaveCount(1, { timeout: 20_000 });
    await page.keyboard.type(' note words');
    await expect(words(page)).toHaveValue('second note words');
    await page.keyboard.press('Escape');
    await expect(ours(page)).toHaveCount(2, { timeout: 20_000 });
    await expect(ours(page).nth(0)).toHaveAccessibleName('Note: first');
    await expect(ours(page).nth(1)).toHaveAccessibleName('Note: second note words');
    await expect(ours(page).nth(1)).toBeFocused();
  });
}

test('a note that could not be written says so only until it is', async ({ page }) => {
  await holdWorkers(page);
  await open(page);
  await noteTool(page);
  await tapPaper(page, 0.3, 0.4);
  await page.keyboard.type('kept');
  const said = page.getByText('The note could not be saved. Try again.');
  await setWorkers(page, 'refuses', 'createAnnotation');
  await page.keyboard.press('Escape');
  await expect(said).toBeVisible();
  await expect(words(page)).toHaveValue('kept');
  await setWorkers(page, 'refuses', null);
  await page.keyboard.press('Escape');
  await expect(ours(page)).toHaveAccessibleName('Note: kept', { timeout: 20_000 });
  await expect(said).toHaveCount(0);
});

test('a double click opens a note, and a long one shows that it goes on', async ({ page }) => {
  await holdWorkers(page);
  await open(page);
  await theirs(page).dblclick();
  await expect(words(page)).toHaveValue(THEIRS);
  await expect(words(page)).toBeFocused();
  await words(page).fill(Array.from({ length: 14 }, (_, i) => `line ${i}`).join('\n'));
  const scroll = (to: number) => words(page).evaluate((el, to) => (el.scrollTop = to), to);
  await scroll(0);
  await expect(words(page)).toHaveAttribute('data-more');
  await scroll(9999);
  await expect(words(page)).not.toHaveAttribute('data-more');
  // Deleted, it has no focus to give back: the pages have it.
  await setWorkers(page, 'hold', 'deleteAnnotation');
  await card(page).getByRole('button', { name: 'Delete' }).click();
  await setWorkers(page, 'hold', null);
  await expect(theirs(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(page.locator('[data-reader-viewport]')).toBeFocused();
});

test("while reading, somebody else's note is read, changed, taken back and saved", async ({
  page,
}) => {
  await open(page);
  await theirs(page).click();
  await expect(card(page)).toContainText('Selin Kaya');
  await expect(words(page)).toHaveValue(THEIRS);
  // Reading mode: a tap beside it leaves no note.
  await expect(paper(page)).toHaveCount(0);
  await page.keyboard.type(' twice');
  await page.keyboard.press('Escape');
  await expect(theirs(page)).toHaveAccessibleName(`Note: ${THEIRS} twice`, { timeout: 20_000 });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(theirs(page)).toHaveAccessibleName(`Note: ${THEIRS}`, { timeout: 20_000 });
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(theirs(page)).toHaveAccessibleName(`Note: ${THEIRS} twice`, { timeout: 20_000 });

  await noteTool(page);
  await tapPaper(page, 0.3, 0.4);
  await page.keyboard.type('ours');
  // Leaving the mode with the card open writes it.
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(ours(page)).toHaveCount(1, { timeout: 20_000 });

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  const raw = written(saved);
  expect(raw.match(/\/Subtype\s*\/Text\b/g)).toHaveLength(2);
  expect(raw).toContain('/Popup');
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', saved);
  await expect(theirs(page)).toHaveAccessibleName(`Note: ${THEIRS} twice`, { timeout: 30_000 });
  await expect(ours(page)).toHaveAccessibleName('Note: ours');
});

test('on a page the file turns, a note stands under the tap', async ({ page }) => {
  await open(page);
  await noteTool(page);
  await page.locator('[data-page-index="1"]').scrollIntoViewIfNeeded();
  await expect(canvasOf(page, 1)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  const at = await tapPaper(page, 0.5, 0.2, 1);
  await page.keyboard.type('turned');
  await page.keyboard.press('Escape');
  await expect(ours(page)).toHaveCount(1, { timeout: 20_000 });
  const stands = await middle(ours(page));
  expect(Math.hypot(stands.x - at.x, stands.y - at.y)).toBeLessThan(2);
  await expect(page.locator('[data-note-sheet]')).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => yellowAt(page, stands, 1)).toBe(true);
});

test.describe('with a finger', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('a note is opened to be read, and its words tapped to change them', async ({ page }) => {
    await open(page);
    await theirs(page).tap();
    await expect(words(page)).toHaveValue(THEIRS);
    await expect(words(page)).not.toBeFocused();
    // Come in for good: Playwright scrolls the page under a target that still moves.
    await card(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await words(page).tap();
    await expect(words(page)).toBeFocused();
    await page.touchscreen.tap(200, 600);
    await expect(card(page)).toHaveCount(0);

    await noteTool(page);
    const box = await paper(page).boundingBox();
    if (!box) throw new Error('No page');
    await page.touchscreen.tap(box.x + 200, box.y + 300);
    await expect(words(page)).toBeFocused();
  });
});
