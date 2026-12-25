/**
 * What can be done to selected text while reading (DSN-164), against the built app with the
 * engine: the pill that comes when a selection rests and goes when it does not, its three marks
 * and its copy, the marks as the select tool and the eraser take them, and as they are saved.
 *
 * The document is written here in Courier at 10 pt: every letter is 6 pt wide. Its second page is
 * drawn on its side and stood up by /Rotate, its first has an underline of its own.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { button, form, noPicker, PHONE } from './pocket-kit';
import { rawPdf } from './raw-pdf';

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

const LINES = ['The first line of the page', 'and the second one below it', 'a third to end with'];
/** Baselines, points from the page's foot. */
const BASE = [640, 624, 608];

function document(): Buffer {
  const lines = (place: (y: number) => string) =>
    `BT /F1 10 Tf ${LINES.map((s, i) => `${place(BASE[i] ?? 0)} Tm (${s}) Tj`).join(' ')} ET`;
  const content = (body: string) => `<< /Length ${body.length} >>\nstream\n${body}\nendstream`;
  const page = (box: string, contents: number, more = '') =>
    `<< /Type /Page /Parent 2 0 R /MediaBox [${box}] /Contents ${contents} 0 R ` +
    `/Resources << /Font << /F1 3 0 R >> >> ${more}>>`;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    page('0 0 612 792', 5, '/Annots [8 0 R] '),
    content(lines((y) => `1 0 0 1 72 ${y}`)),
    // Up the page, so that a quarter turn stands the words up.
    page('0 0 792 612', 7, '/Rotate 90 '),
    content(lines((y) => `0 1 -1 0 ${792 - y} 72`)),
    '<< /Type /Annot /Subtype /Underline /Rect [72 604 192 618] /NM (theirs) /F 4 ' +
      '/QuadPoints [72 618 192 618 72 604 192 604] /C [0 0 1] >>',
  ]);
}

/** 900 pages, one text of 60 lines for all: long to read, small to write. */
function long(): Buffer {
  const words = Array.from({ length: 60 }, (_, i) => `(${'words '.repeat(12)}${String(i)}) Tj T*`);
  const body = `BT /F1 10 Tf 11 TL 72 740 Td ${words.join(' ')} ET`;
  const kids = Array.from({ length: 900 }, (_, i) => `${String(i + 5)} 0 R`);
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids.join(' ')}] /Count 900 /MediaBox [0 0 612 792] ` +
      '/Resources << /Font << /F1 3 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>',
    `<< /Length ${String(body.length)} >>\nstream\n${body}\nendstream`,
    ...kids.map(() => '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>'),
  ]);
}

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const sheet = (page: Page, index: number) => page.locator(`[data-page-index="${index}"]`).first();
const pill = (page: Page) => page.locator('[data-piece="text-marks"]');
const action = (page: Page, name: string) => pill(page).getByRole('button', { name, exact: true });
const rail = (page: Page) => page.locator('[data-piece="rail"]');
const marks = (page: Page, index = 0) =>
  page.locator(`[data-marks-layer="${index}"] [data-mark-target="textmark"]`);
const selected = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? '');

async function drop(page: Page, bytes: Buffer, lines = LINES.length): Promise<void> {
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'text.pdf', { type: 'application/pdf' }));
    window.document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await expect(sheet(page, 0).locator('[data-line]')).toHaveCount(lines);
}

async function open(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, document());
}

/** Where letter `n` of line `row` is in the window, on either page. */
async function letter(page: Page, index: number, row: number, n: number) {
  const box = await sheet(page, index).boundingBox();
  if (!box) throw new Error(`page ${index} is not there`);
  const scale = box.width / 612;
  return {
    x: box.x + (72 + n * 6 + 1) * scale,
    y: box.y + (792 - (BASE[row] ?? 0) - 3) * scale,
  };
}
interface At {
  x: number;
  y: number;
}
async function drag(page: Page, from: At, to: At): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2);
  await page.mouse.move(to.x, to.y);
  await page.mouse.up();
}
/** The pill at rest where it stands. */
async function standing(page: Page) {
  await expect(pill(page)).toBeVisible();
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await pill(page).boundingBox());
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  const box = await pill(page).boundingBox();
  if (!box) throw new Error('no pill');
  return box;
}
async function edit(page: Page, tool: string): Promise<void> {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator(`[data-tool="${tool}"]`).click();
}
/** Which channels are full in page 1's picture at a place in the window. */
async function pixel(page: Page, at: At) {
  return page.evaluate(({ x, y }) => {
    const canvas = window.document.querySelector<HTMLCanvasElement>(
      '[data-page-index="0"] canvas[data-layer="page"]',
    );
    if (!canvas) return {};
    const box = canvas.getBoundingClientRect();
    const k = canvas.width / box.width;
    const [r = 0, g = 0, b = 0] =
      canvas.getContext('2d')?.getImageData((x - box.x) * k, (y - box.y) * k, 1, 1).data ?? [];
    return { red: r > 200, green: g > 200, blue: b > 200 };
  }, at);
}
const undo = (page: Page) => rail(page).getByRole('button', { name: 'Undo', exact: true });

test('the pill comes under a selection at rest, and a highlight is one mark to undo or delete', async ({
  page,
}) => {
  await page.clock.install();
  await open(page);
  await edit(page, 'highlighter');
  await page.locator('[data-piece="mark"]').getByRole('button', { name: 'Pink' }).click();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(sheet(page, 0).locator('[data-line]')).toHaveCount(LINES.length);
  const from = await letter(page, 0, 0, 4);
  const to = await letter(page, 0, 1, 14);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y - 8);
  await page.mouse.move(to.x, to.y);
  expect(await selected(page)).toContain('first line');
  // Longer held than a rest takes: it waits for the release.
  await page.clock.fastForward(2000);
  await expect(pill(page)).toHaveCount(0);
  await page.mouse.up();
  const box = await standing(page);
  expect(box.y).toBeGreaterThan(to.y);
  await expect(pill(page).getByRole('button')).toHaveCount(4);
  await expect(pill(page)).toHaveAccessibleName('Selected text');
  for (const name of ['Highlight', 'Underline', 'Strike through', 'Copy']) {
    await expect(action(page, name)).toBeVisible();
  }

  await action(page, 'Highlight').click();
  await expect(pill(page)).toHaveCount(0);
  // The words are let go once they are marked, which may be after the pill has left.
  await expect.poll(() => selected(page)).toBe('');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  // In the tint the highlighter has: the space after "first" is pink, not yellow.
  const space = await letter(page, 0, 0, 9);
  await expect
    .poll(() => pixel(page, { x: space.x + 3, y: space.y }), { timeout: 30_000 })
    .toMatchObject({ red: true, green: false, blue: true });

  await edit(page, 'select');
  // The file's own underline is not the app's to take.
  await expect(marks(page)).toHaveCount(1, { timeout: 30_000 });
  await page.mouse.click(from.x + 20, from.y);
  const held = page.locator('[data-selection-box]');
  await expect(held).toHaveAttribute('data-still', '1');
  // It belongs to its words: neither a drag nor an arrow moves it.
  const before = await held.boundingBox();
  await page.keyboard.press('ArrowRight');
  expect(await held.boundingBox()).toEqual(before);
  await expect(held.locator('[data-handle]')).toHaveCount(0);
  await page.locator('[data-piece="edit"] [data-choice="delete"]').click();
  await expect(marks(page)).toHaveCount(0);
  await undo(page).click();
  await expect(marks(page)).toHaveCount(1);
  await undo(page).click();
  await expect(marks(page)).toHaveCount(0);
});

test('the selection stays until its mark is on the page, and the keys take the mark back', async ({
  page,
}) => {
  await open(page);
  await drag(page, await letter(page, 0, 0, 4), await letter(page, 0, 0, 14));
  await standing(page);
  // From the press on, at each frame: is the text selected, is the mark drawn.
  const space = await letter(page, 0, 0, 9);
  await page.evaluate(
    ({ x, y }) => {
      const canvas = window.document.querySelector<HTMLCanvasElement>(
        '[data-page-index="0"] canvas[data-layer="page"]',
      );
      if (!canvas) throw new Error('no page');
      const box = canvas.getBoundingClientRect();
      const k = canvas.width / box.width;
      const seen: string[] = [];
      Object.assign(window, { seen });
      const look = () => {
        const blue = canvas.getContext('2d')?.getImageData((x - box.x) * k, (y - box.y) * k, 1, 1);
        const washed = window.getSelection()?.isCollapsed === false;
        const now = `${washed ? 'selected' : 'let go'}, ${(blue?.data[2] ?? 0) < 128 ? 'marked' : 'bare'}`;
        if (seen.at(-1) !== now) seen.push(now);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    },
    { x: space.x + 3, y: space.y },
  );
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await action(page, 'Highlight').click();
  await expect(pill(page)).toHaveCount(0);
  await expect.poll(async () => (await seen()).at(-1), { timeout: 30_000 }).toBe('let go, marked');
  expect(await seen()).not.toContain('let go, bare');

  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await seen()).at(-1), { timeout: 30_000 }).toBe('let go, bare');
  await expect(save).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(async () => (await seen()).at(-1), { timeout: 30_000 }).toBe('let go, marked');
  await expect(save).toBeVisible();
  await expect(page.getByRole('button', { name: 'Read', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('the reading keys leave alone what was drawn in the edit mode', async ({ page }) => {
  await open(page);
  await edit(page, 'pen');
  await drag(page, await letter(page, 0, 0, 4), await letter(page, 0, 2, 14));
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeVisible();
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(sheet(page, 0).locator('[data-line]')).toHaveCount(LINES.length);
  const from = await letter(page, 0, 0, 4);
  await page.mouse.dblclick(from.x, from.y);
  await action(page, 'Underline').click();
  await expect.poll(() => selected(page)).toBe('');
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="select"]').click();
  await expect(marks(page)).toHaveCount(0);
  await expect(page.locator('[data-marks-layer="0"]')).toHaveAttribute('data-marks', '1');
});

test('a long selection says that it is being marked; Cancel and closing leave no mark', async ({
  page,
}) => {
  test.slow();
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, long(), 60);
  const line = page.locator('[data-marking-line]');
  const mark = async () => {
    // Beside a full page there is room for the pill.
    await viewport(page).focus();
    await page.keyboard.press('ControlOrMeta+a');
    await action(page, 'Highlight').click();
    await expect(line).toHaveText(/^Marking…\d+ \/ 900Cancel$/);
  };
  await mark();
  await line.getByRole('button', { name: 'Cancel' }).click();
  await expect(line).toHaveCount(0);
  await expect.poll(() => selected(page)).toBe('');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);

  // The keys' undo is a cancel while there is nothing to take back yet.
  await mark();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(line).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);

  await mark();
  // A page left now asks first.
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await expect(line).toHaveCount(0);
  await expect(page.locator('[data-notice]')).toHaveCount(0);
});

test('over two pages it is a mark on each and one step, saved along the words of a turned page', async ({
  page,
}) => {
  await open(page);
  const from = await letter(page, 0, 1, 4);
  await page.mouse.click(from.x, from.y);
  await viewport(page).evaluate((el) => (el.scrollTop += 700));
  await expect(sheet(page, 1).locator('[data-line]')).toHaveCount(LINES.length);
  await page.keyboard.down('Shift');
  const to = await letter(page, 1, 1, 14);
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up('Shift');
  await action(page, 'Underline').click();
  await expect(pill(page)).toHaveCount(0);

  await edit(page, 'select');
  await expect(marks(page, 1)).toHaveCount(1, { timeout: 30_000 });
  await undo(page).click();
  await expect(marks(page, 1)).toHaveCount(0);
  await viewport(page).evaluate((el) => (el.scrollTop = 0));
  await expect(marks(page)).toHaveCount(0);
  await rail(page).getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(marks(page)).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const saved = readFileSync(await (await download).path());
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();

  // The saved file, opened again: the marks are there and still the app's own.
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, saved);
  await edit(page, 'select');
  await expect(marks(page)).toHaveCount(1, { timeout: 30_000 });
  await viewport(page).evaluate((el) => (el.scrollTop += 700));
  await expect(marks(page, 1)).toHaveCount(1, { timeout: 30_000 });
});

test('a scroll sends it away until the pages rest, Escape until another selection', async ({
  page,
}) => {
  await open(page);
  await drag(page, await letter(page, 0, 0, 0), await letter(page, 0, 0, 14));
  const before = await standing(page);
  await page.mouse.move(700, 600);
  // As long as the pages go on, it is away.
  await expect(async () => {
    await page.mouse.wheel(0, 6);
    expect(await pill(page).count()).toBe(0);
  }).toPass({ intervals: [20] });
  const after = await standing(page);
  expect(after.y).toBeLessThan(before.y);
  // Its words scrolled out of sight, and back.
  await viewport(page).evaluate((el) => (el.scrollTop = 700));
  await expect(pill(page)).toHaveCount(0);
  await expect(sheet(page, 1).locator('[data-line]')).toHaveCount(LINES.length);
  await expect(pill(page)).toHaveCount(0);
  await viewport(page).evaluate((el) => (el.scrollTop = 0));
  await standing(page);

  await page.keyboard.press('Escape');
  await expect(pill(page)).toHaveCount(0);
  expect(await selected(page)).toBe('The first line');
  await page.mouse.wheel(0, 60);
  await expect(viewport(page)).toHaveJSProperty('scrollTop', 60);
  await page.mouse.wheel(0, -60);
  await expect(viewport(page)).toHaveJSProperty('scrollTop', 0);
  await expect(pill(page)).toHaveCount(0);
  await page.keyboard.press('Shift+ArrowRight');
  await standing(page);
});

test('the keyboard reaches it, copies and is back with the pages', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test read the clipboard');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  const word = await letter(page, 0, 1, 10);
  await page.mouse.dblclick(word.x, word.y);
  await standing(page);
  await page.keyboard.press('Tab');
  await expect(action(page, 'Highlight')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(action(page, 'Underline')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pill(page)).toHaveCount(0);
  await expect(viewport(page)).toBeFocused();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
  await standing(page);
  await page.keyboard.press('Tab');
  for (const name of ['Underline', 'Strike through', 'Copy']) {
    await page.keyboard.press('ArrowRight');
    await expect(action(page, name)).toBeFocused();
  }
  await page.keyboard.press('Enter');
  await expect(pill(page)).toHaveCount(0);
  await expect(viewport(page)).toBeFocused();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('second');
});

test('marked by the keyboard alone, the words stay selected while it is in the pill', async ({
  page,
}) => {
  // Safari and Firefox let the selection go when the focus moves to a button: here Chromium too.
  await page.addInitScript(() => {
    const letGo = (event: FocusEvent) => {
      if (event.target instanceof HTMLButtonElement) window.getSelection()?.removeAllRanges();
    };
    window.addEventListener('focusin', letGo, { capture: true });
  });
  await open(page);
  await drag(page, await letter(page, 0, 1, 8), await letter(page, 0, 1, 14));
  await standing(page);
  expect(await selected(page)).toBe('second');
  await page.keyboard.press('Tab');
  await expect(action(page, 'Highlight')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(action(page, 'Underline')).toBeFocused();
  await expect.poll(() => selected(page)).toBe('second');
  await page.keyboard.press('Enter');
  await expect(pill(page)).toHaveCount(0);
  await expect(viewport(page)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
});

test('a clipboard that refuses is said in a line', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Clipboard.prototype, 'write', {
      value: () => Promise.reject(new DOMException('refused', 'NotAllowedError')),
    });
  });
  await open(page);
  const word = await letter(page, 0, 1, 10);
  await page.mouse.dblclick(word.x, word.y);
  await standing(page);
  await action(page, 'Copy').click();
  await expect(page.locator('[data-notice="copy"]')).toHaveText(
    'The text could not be copied. Try again.',
  );
});

test('at the window’s foot it stands over the words, and the eraser takes its mark whole', async ({
  page,
}) => {
  // Lower than 600, a window with touch would be a phone's (DSN-141).
  await page.setViewportSize({ width: 1440, height: 620 });
  await open(page);
  // The second page's last line, brought to stand just over the page pill.
  await viewport(page).evaluate((el) => (el.scrollTop += 700));
  await expect(sheet(page, 1).locator('[data-line]')).toHaveCount(LINES.length);
  const last = await letter(page, 1, 2, 0);
  await viewport(page).evaluate((el, by) => (el.scrollTop += by), last.y - 520);
  await expect.poll(async () => Math.round((await letter(page, 1, 2, 0)).y)).toBe(520);
  await drag(page, await letter(page, 1, 1, 0), await letter(page, 1, 2, 7));
  const box = await standing(page);
  expect(box.y + box.height).toBeLessThan((await letter(page, 1, 1, 0)).y - 4);
  await action(page, 'Strike through').click();

  await edit(page, 'eraser');
  const layer = page.locator('[data-marks-layer="1"]');
  const at = await letter(page, 1, 2, 5);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 6, at.y);
  await page.mouse.up();
  await rail(page).locator('[data-tool="select"]').click();
  await expect(layer).toHaveAttribute('data-marks', '0');
  await expect(undo(page)).toBeEnabled();
  await undo(page).click();
  await expect(marks(page, 1)).toHaveCount(1);
});

test.describe('by touch', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('it stands under the handles, clear of the system’s menu', async ({ page }) => {
    await open(page);
    const at = await letter(page, 0, 0, 5);
    await page.touchscreen.tap(at.x, at.y);
    // The system's own selection, as a long press and its handles leave it.
    const first = sheet(page, 0).locator('[data-line]').first();
    await first.evaluate((el) => window.getSelection()?.selectAllChildren(el));
    const line = await first.boundingBox();
    const box = await standing(page);
    expect(box.y - ((line?.y ?? 0) + (line?.height ?? 0))).toBeGreaterThanOrEqual(24);
    await action(page, 'Highlight').tap();
    await expect(pill(page)).toHaveCount(0);
    await expect.poll(() => selected(page)).toBe('');
    await edit(page, 'select');
    await expect(marks(page)).toHaveCount(1, { timeout: 30_000 });
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('there is nothing: it only reads', async ({ page }) => {
    await page.clock.install();
    await noPicker(page);
    await page.goto('./');
    const chooser = page.waitForEvent('filechooser');
    await button(page, 'Open a PDF').tap();
    await (await chooser).setFiles({
      name: 'text.pdf',
      mimeType: 'application/pdf',
      buffer: document(),
    });
    await form(page, 'reading').waitFor();
    const first = sheet(page, 0).locator('[data-line]').first();
    await first.evaluate((el) => window.getSelection()?.selectAllChildren(el));
    expect(await selected(page)).toBe(LINES[0]);
    await page.clock.fastForward(2000);
    await expect(pill(page)).toHaveCount(0);
  });
});
