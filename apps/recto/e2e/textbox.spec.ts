/**
 * The text box tool (DSN-116), against the built app with the engine: a tap starts a box with
 * the caret in it; Turkish text typed grows it right, wraps at the page's margin and grows down;
 * Escape commits it, at the same place, size and line breaks as it was typed (the page's pixels
 * against the typed box's); it stays selected, moves, is opened again with a tap, and an empty
 * box is dropped; the pill's ink and size are kept with the pen's; the box comes back after a
 * reload and is a free-text annotation of that text, colour, size and rect in the saved file.
 *
 * While a box over an image moves, its old place shows the page without it (the image under,
 * no text: PF-34) and the box's own lines move, nothing of the image with them.
 *
 * The selection box says what it holds: `data-mark-text`, `data-mark-style` (colour, size) and
 * `data-mark-rect` (points).
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { CHROMIUM } from './chromium';
import { NEAR, strays } from './near';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

test.use({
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

const TURKISH = 'ğüşiöç İı';

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const pill = (page: Page) => page.locator('[data-piece="textbox"]');
const surface = (page: Page, index = 0) =>
  page.locator(`[data-marks-layer="${index}"] [data-mark-surface]`);
const editor = (page: Page) => page.locator('[data-textbox-editor]');
const selection = (page: Page) => page.locator('[data-selection-box]');
const targets = (page: Page, index = 0) =>
  page.locator(`[data-marks-layer="${index}"] [data-mark-target]`);
const canvasOf = (page: Page, index = 0) =>
  page.locator(`[data-page-index="${index}"] canvas[data-layer="page"]`);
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

/** Opens `name` and turns the text box tool on. */
async function textBoxTool(page: Page, name = 'simple-text.pdf'): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, name, fixture(name));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseTextBox(page);
}

async function chooseTextBox(page: Page): Promise<void> {
  const tool = rail(page).locator('[data-tool="textbox"]');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await expect(surface(page)).toBeVisible();
}

/** Taps the page at a share of its box; returns the point tapped. */
async function tapPage(page: Page, x: number, y: number) {
  const box = await surface(page).boundingBox();
  if (!box) throw new Error('No page');
  const at = { x: box.x + box.width * x, y: box.y + box.height * y };
  await page.mouse.click(at.x, at.y);
  return at;
}

/** The selected mark's rect in user space, as the engine lists it. */
async function rectOf(page: Page): Promise<number[]> {
  const value = await selection(page).getAttribute('data-mark-rect');
  return (value ?? '').split(' ').map(Number);
}

/** The committed box is gone once the page shows it, and the box is selected. */
async function committed(page: Page): Promise<void> {
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(selection(page)).toBeVisible();
}

/** The grey levels of a region of the screen, the caret and outlines hidden. */
async function pixels(page: Page, clip: { x: number; y: number; width: number; height: number }) {
  const png = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });

  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.drawImage(img, 0, 0);
    const rgba = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const grey: number[] = [];
    for (let i = 0; i < rgba.length; i += 4) {
      grey.push(((rgba[i] ?? 0) + (rgba[i + 1] ?? 0) + (rgba[i + 2] ?? 0)) / 3);
    }
    return { width: canvas.width, height: canvas.height, grey };
  }, png.toString('base64'));
}

/** Where the ink of a grey image lies (pixels darker than mid grey), and how much there is. */
function inkOf(image: { width: number; height: number; grey: number[] }) {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = -1;
  let bottom = -1;
  let count = 0;
  image.grey.forEach((v, i) => {
    if (v >= 128) return;
    const x = i % image.width;
    const y = Math.floor(i / image.width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    count += 1;
  });
  return { left, top, right, bottom, count };
}

/**
 * What the open field shows, for a failure's message: its lines as the browser wraps them (a
 * copy of the field's text and style, read with Range rects: a textarea's own lines are not
 * reachable), whether the field holds more than it shows, its box, and the face it is set in.
 */
async function fieldEvidence(page: Page) {
  return page.evaluate(() => {
    const field = document.querySelector<HTMLTextAreaElement>('[data-textbox-editor]');
    if (!field) return null;
    const css = getComputedStyle(field);
    const copy = document.createElement('div');
    for (const name of [
      'font-family',
      'font-size',
      'font-weight',
      'font-kerning',
      'text-rendering',
      'line-height',
      'white-space',
      'overflow-wrap',
      'width',
    ]) {
      copy.style.setProperty(name, css.getPropertyValue(name));
    }
    copy.style.cssText += 'position:absolute;left:0;top:0;visibility:hidden;padding:0;border:0';
    copy.textContent = field.value;
    document.body.append(copy);
    const text = copy.firstChild;
    const range = document.createRange();
    const lines: { text: string; left: number; width: number }[] = [];
    let top = Number.NaN;
    for (let i = 0; text && i < field.value.length; i++) {
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getClientRects()[0];
      if (!r) continue;
      const line = lines.at(-1);
      if (!line || Math.abs(r.top - top) > 1) {
        top = r.top;
        lines.push({ text: field.value[i] ?? '', left: r.left, width: r.width });
      } else {
        line.text += field.value[i] ?? '';
        line.width = r.right - line.left;
      }
    }
    copy.remove();
    const box = field.getBoundingClientRect();
    return {
      lines: lines.map((l) => `${l.width.toFixed(2)} ${JSON.stringify(l.text)}`),
      box: [box.x, box.y, box.width, box.height].map((v) => +v.toFixed(2)),
      scroll: [field.scrollWidth, field.scrollHeight, field.clientWidth, field.clientHeight],
      font: `${css.fontSize} ${css.fontFamily}`,
      loaded: document.fonts.check(`${css.fontSize} ${css.fontFamily}`),
      dpr: devicePixelRatio,
      viewport: [innerWidth, innerHeight],
    };
  });
}

/**
 * The committed box's lines by the core's rule (`wrapTextBox`, words only) at its rect's width,
 * each with its width in points, measured with the box's face as the interface measures it.
 */
async function coreEvidence(page: Page, text: string, fontSize: number, rect: number[]) {
  return page.evaluate(
    ({ text, fontSize, width }) => {
      const g = document.createElement('canvas').getContext('2d');
      if (!g) return null;
      g.font = '100px "Recto Text Box"';
      g.fontKerning = 'none';
      g.textRendering = 'geometricPrecision';
      const at = (s: string) => (g.measureText(s).width / 100) * fontSize;
      const lines: string[] = [];
      for (const paragraph of text.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/(?<= )/)) {
          if (line === '' || at((line + word).trimEnd()) <= width) line += word;
          else {
            lines.push(line.trimEnd());
            line = word;
          }
        }
        lines.push(line.trimEnd());
      }
      return { width, lines: lines.map((l) => `${at(l).toFixed(2)} ${JSON.stringify(l)}`) };
    },
    { text, fontSize, width: rect[2] ?? 0 },
  );
}

/** A tapped box takes Turkish text, wraps at the margin, and commits where it was typed. */
async function typedAsCommitted(page: Page): Promise<void> {
  await textBoxTool(page);
  // The pill: the pen's four inks, then three sizes; black and the middle size at first.
  await expect(pill(page).locator('[data-colour]')).toHaveCount(4);
  await expect(pill(page).locator('[data-size]')).toHaveCount(3);
  await expect(pill(page).getByRole('button', { name: 'Black' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(pill(page).getByRole('button', { name: 'Medium' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // A tap starts a box with the caret in it, its first line centred on the tap.
  const at = await tapPage(page, 0.15, 0.3);
  await expect(editor(page)).toBeFocused();
  const empty = await editor(page).boundingBox();
  if (!empty) throw new Error('No box');
  expect(Math.abs(empty.x - at.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(empty.y + empty.height / 2 - at.y)).toBeLessThanOrEqual(1.5);

  // Typing grows it to the right, on one line.
  await page.keyboard.type(TURKISH);
  const one = await editor(page).boundingBox();
  if (!one) throw new Error('No box');
  expect(one.width).toBeGreaterThan(empty.width * 4);
  expect(Math.abs(one.height - empty.height)).toBeLessThanOrEqual(0.5);

  // Up to the page's margin, then it wraps and grows down; Enter makes a new line.
  await page.keyboard.type(` ${TURKISH}`.repeat(8));
  const page0 = await surface(page).boundingBox();
  const wide = await editor(page).boundingBox();
  if (!wide || !page0) throw new Error('No box');
  expect(wide.x + wide.width).toBeLessThanOrEqual(page0.x + page0.width);
  expect(wide.height).toBeGreaterThan(one.height * 1.5);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Son satır');
  const typed = await editor(page).boundingBox();
  if (!typed) throw new Error('No box');
  const before = await pixels(page, typed);
  const field = await fieldEvidence(page);

  // Escape commits: the page then shows the same lines at the same place.
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'textbox');
  const text = await selection(page).getAttribute('data-mark-text');
  expect(text?.startsWith(`${TURKISH} ${TURKISH}`)).toBe(true);
  expect(text?.endsWith('\nSon satır')).toBe(true);
  await expect(selection(page)).toHaveAttribute('data-mark-style', '#1A1A1A 14');
  const rect = await rectOf(page);
  const shown = await selection(page).boundingBox();
  if (!shown) throw new Error('No selection');
  expect(Math.abs(shown.x - typed.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(shown.y - typed.y)).toBeLessThanOrEqual(1.5);
  expect(Math.abs(shown.width - typed.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(shown.height - typed.height)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  const after = await pixels(page, typed);
  const a = inkOf(before);
  const b = inkOf(after);
  // What tells a difference's cause apart: the field's lines and face, the core's lines, the ink.
  const evidence = JSON.stringify({
    field,
    core: { rect, ...(await coreEvidence(page, text ?? '', 14, rect)) },
    ink: { typed: a, committed: b },
  });
  console.log(`text box evidence: ${evidence}`);
  // The same glyphs at the same place: the ink's edges within a pixel, its amount within 15 %,
  // and the grey levels close everywhere (elsewhere than in Chromium, within a pixel: near.ts).
  for (const edge of ['left', 'top', 'right', 'bottom'] as const) {
    expect(Math.abs(a[edge] - b[edge]), `${edge} ${evidence}`).toBeLessThanOrEqual(1);
  }
  expect(Math.abs(a.count - b.count) / a.count).toBeLessThan(0.15);
  expect(strays(before, after)).toBeLessThan(NEAR);
  if (page.context().browser()?.browserType().name() !== 'chromium') return;
  let sum = 0;
  for (const [i, v] of before.grey.entries()) sum += Math.abs(v - (after.grey[i] ?? 0));
  expect(sum / before.grey.length).toBeLessThan(6);
}

test('a tapped box takes Turkish text, wraps at the margin, and commits where it was typed', async ({
  page,
}) => {
  await typedAsCommitted(page);
});

// "AVATAR" kerned is 6.5 pt narrower: a box measured so is too narrow for its text, and the engine
// wraps the last word out of it.
test('a box is as wide as its text is set, letters a font would pull together too', async ({
  page,
}) => {
  await textBoxTool(page);
  await tapPage(page, 0.15, 0.3);
  await page.keyboard.type('Tavla Yolu AVATAR');
  await page.keyboard.press('Escape');
  await committed(page);
  // The face's own advances at 14 pt, 130.14 pt, and the box's hair more (`WIDTH_SLACK_PT`).
  expect(Math.abs(((await rectOf(page))[2] ?? 0) - 130.64)).toBeLessThan(0.2);
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  // The page shows the last word.
  const last = { ...box, x: box.x + box.width * 0.7, width: box.width * 0.3 };
  expect(inkOf(await pixels(page, last)).count).toBeGreaterThan(50);
});

// Where the browser rounds glyph advances to whole pixels (hinted text, as on a stock Linux
// desktop and in CI's container), the field still sets the face at its true advances. Its own
// browser: a launch switch cannot be set per test.
test('with hinted text, the typed box still commits where it was typed', async ({
  playwright,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'It starts a Chromium of its own.');
  const browser = await playwright.chromium.launch({
    ...CHROMIUM,
    args: [...CHROMIUM.args, '--font-render-hinting=full'],
  });
  try {
    const baseURL = test.info().project.use.baseURL;
    const page = await browser.newPage({
      ...(baseURL === undefined ? {} : { baseURL }),
      deviceScaleFactor: 1,
      locale: 'en-US',
      viewport: { width: 1440, height: 900 },
    });
    await page.addInitScript(() => {
      delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    });
    await typedAsCommitted(page);
  } finally {
    await browser.close();
  }
});

test('the box stays selected, moves, opens again on a tap, and an emptied box goes', async ({
  page,
}) => {
  await textBoxTool(page);
  await tapPage(page, 0.3, 0.1);
  await page.keyboard.type('Merhaba');
  // A tap outside commits it; it stays selected.
  await tapPage(page, 0.5, 0.5);
  await committed(page);
  await expect(editor(page)).toHaveCount(0);
  const rect = await rectOf(page);

  // A drag of the box moves it: one step.
  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await rectOf(page))[0] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((rect[0] ?? 0) + 20);
  await undo(page).click();
  await expect.poll(async () => (await rectOf(page))[0], { timeout: 20_000 }).toBe(rect[0]);
  await redo(page).click();
  await expect
    .poll(async () => (await rectOf(page))[0] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((rect[0] ?? 0) + 20);

  // A tap on the box opens its text again, the caret at its end.
  const moved = await selection(page).boundingBox();
  if (!moved) throw new Error('No box');
  await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue('Merhaba');
  await page.keyboard.press('End');
  await page.keyboard.type(' dünya');
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(selection(page)).toHaveAttribute('data-mark-text', 'Merhaba dünya');

  // An empty box is dropped; a box emptied is deleted (one step, undone).
  await page.keyboard.press('Escape');
  await tapPage(page, 0.6, 0.6);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0);
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
  const target = await targets(page).first().boundingBox();
  if (!target) throw new Error('No target');
  await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2);
  await expect(editor(page)).toHaveValue('Merhaba dünya');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
  await expect(targets(page)).toHaveCount(0, { timeout: 20_000 });
  await undo(page).click();
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
});

test('the pill’s ink and size are kept, and the box is in the saved file after a reload', async ({
  page,
}) => {
  await textBoxTool(page);
  await pill(page).getByRole('button', { name: 'Blue' }).click();
  await pill(page).getByRole('button', { name: 'Large' }).click();
  await tapPage(page, 0.25, 0.12);
  await page.keyboard.type(TURKISH);
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(selection(page)).toHaveAttribute('data-mark-style', '#1760EE 20');
  const rect = await rectOf(page);

  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseTextBox(page);
  // The choice is this device's.
  await expect(pill(page).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(pill(page).getByRole('button', { name: 'Large' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', saved);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await rail(page).locator('[data-tool="select"]').click();
  const box = page.locator('[data-marks-layer="0"] [data-mark-target="textbox"]');
  await expect(box).toHaveCount(1, { timeout: 30_000 });
  await box.focus();
  await page.keyboard.press('Enter');
  await expect(selection(page)).toHaveAttribute('data-mark-text', TURKISH);
  await expect(selection(page)).toHaveAttribute('data-mark-style', '#1760EE 20');
  const reopened = await rectOf(page);
  for (const [i, v] of reopened.entries()) expect(Math.abs(v - (rect[i] ?? 0))).toBeLessThan(0.2);
});

/** A Letter page holding one pale yellow image (72..540 × 400..700 pt) and nothing else. */
function imagePdf(): Buffer {
  const content = 'q 468 0 0 300 72 400 cm /Im1 Do Q';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /XObject << /Im1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB ' +
      '/BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 25 >>\nstream\n' +
      'FFE678FFE678FFE678FFE678>\nendstream',
  ];
  let out = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

test('a box over an image moves alone: its old place shows the image without its text', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'image.pdf', imagePdf());
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseTextBox(page);
  await tapPage(page, 0.3, 0.25);
  await page.keyboard.type('Merhaba');
  await tapPage(page, 0.5, 0.6);
  await committed(page);
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered');

  const box = await selection(page).boundingBox();
  if (!box) throw new Error('No box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 50, { steps: 8 });
  const under = page.locator('[data-lift-under] canvas');
  await expect(under).toHaveCount(1);
  // The box's lines are drawn by the box itself; no render of it moves.
  await expect(page.locator('[data-lift-thing]')).toHaveCount(0);
  await expect(page.locator('[data-textbox-lines]')).toBeVisible();

  // The old place is the image and no text; the text is where the box is now.
  const shown = await under.evaluate((canvas: HTMLCanvasElement) => {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    let yellow = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r = 0, gr = 0, b = 0] = [data[i], data[i + 1], data[i + 2]];
      if (r < 100 && gr < 100 && b < 100) dark++;
      else if (r > 230 && gr > 200 && b < 160) yellow++;
    }
    return { dark, yellow, all: data.length / 4 };
  });
  expect(shown.dark).toBe(0);
  expect(shown.yellow / shown.all).toBeGreaterThan(0.5);
  const moved = await selection(page).boundingBox();
  if (!moved) throw new Error('No box');
  expect(inkOf(await pixels(page, moved)).count).toBeGreaterThan(20);
  await page.mouse.up();
  await expect(page.locator('[data-lift-under]')).toHaveCount(0, { timeout: 20_000 });
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('a finger tap starts a box with the keyboard, kept clear of it; handles take a finger', async ({
    page,
  }) => {
    await textBoxTool(page);
    const viewport = page.locator('[data-reader-viewport]');
    // A tap low in the window: the box gets the focus within the tap (the keyboard comes up).
    const box = await surface(page).boundingBox();
    if (!box) throw new Error('No page');
    await page.touchscreen.tap(box.x + box.width * 0.3, 700);
    await expect(editor(page)).toBeFocused();
    await page.keyboard.type('Dokunmatik');
    // The keyboard takes the lower part of the window: the page scrolls so the box stays above it.
    const top = await viewport.evaluate((el) => el.scrollTop);
    await page.setViewportSize({ width: 1180, height: 420 });
    await expect
      .poll(async () => ((await editor(page).boundingBox())?.y ?? 9999) + 30, { timeout: 10_000 })
      .toBeLessThan(420);
    expect(await viewport.evaluate((el) => el.scrollTop)).toBeGreaterThan(top);
    await page.setViewportSize({ width: 1180, height: 820 });

    // Committed by a tap beside it, it is selected; its handles take a finger (44 px).
    await page.touchscreen.tap(box.x + box.width * 0.8, 200);
    await committed(page);
    const handle = await selection(page).locator('[data-handle="e"]').boundingBox();
    expect(handle?.width).toBe(44);
  });
});
