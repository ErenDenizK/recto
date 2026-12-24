/**
 * The sign tool (DSN-114), against the built app: the first use makes a signature in the card
 * (drawn) and places it with one tap; a second document goes from open to the signed copy in five
 * taps (the roadmap's exit gate for phase 5); typed and uploaded signatures, the default and its
 * removal in the card's list, and its limit; the way of signing as one choice of three, the empty
 * pad's line and the card by night (DSN-123); Forget everything takes the saved signatures; a
 * placed signature moves, resizes from a corner (its ratio kept), nudges and deletes, each one
 * undo step; it comes back after a reload and is in the saved file; a page that keeps a text clip
 * takes one too (PF-29: an annotation never rewrites the page); on a tablet a finger draws on the
 * pad without scrolling, and moves a selected signature. By the keyboard alone (DSN-158) a
 * signature is made, comes to the page's empty line or the middle of the view, is moved, sized,
 * let go and removed. The typed face (PRC-47) is fetched when
 * the card opens, never at launch, and the placed typed signature is drawn in it.
 *
 * Placing and listing signatures is the engine's work, so this spec runs it.
 */
import { readFileSync } from 'node:fs';

import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';
import { rawPdf } from './raw-pdf.ts';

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
  // Without the pickers, opening is a file dialog and saving a download.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const pill = (page: Page) => page.locator('[data-piece="edit"]');
const note = (page: Page) => page.locator('[data-edit-note]');
const choices = (page: Page) => pill(page).locator('[data-choice]');
const card = (page: Page) => page.locator('[data-sign-card]');
const save = (page: Page) => card(page).getByRole('button', { name: 'Save', exact: true });
const rows = (page: Page) => card(page).locator('[data-sign-row]');
const targets = (page: Page, index = 0) =>
  page.locator(`[data-sign-layer="${index}"] [data-sign-target]`);
const surface = (page: Page, index = 0) =>
  page.locator(`[data-sign-layer="${index}"] [data-sign-surface]`);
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

/** Opens `name` from the fixtures and turns the sign tool on. */
async function signTool(page: Page, name = 'markdown-source.pdf'): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, name, fixture(name));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
}

async function chooseSign(page: Page): Promise<void> {
  const tool = rail(page).locator('[data-tool="sign"]');
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
}

/** A zigzag across the pad, with the mouse. */
async function draw(page: Page): Promise<void> {
  const box = await page.locator('[data-sign-pad]').boundingBox();
  if (!box) throw new Error('No pad');
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(0.15, 0.7));
  await page.mouse.down();
  for (const [x, y] of [
    [0.25, 0.3],
    [0.35, 0.7],
    [0.45, 0.3],
    [0.6, 0.65],
    [0.8, 0.4],
  ] as const) {
    await page.mouse.move(...at(x, y), { steps: 5 });
  }
  await page.mouse.up();
}

/** Makes and keeps a drawn signature in the open card. */
async function drawAndSave(page: Page): Promise<void> {
  await expect(card(page)).toHaveAttribute('data-sign-card', 'new');
  await draw(page);
  await save(page).click();
  await expect(card(page)).toHaveCount(0);
}

/** Makes and keeps a typed signature, from the pill's Signatures. */
async function typeAndSave(page: Page, text: string): Promise<void> {
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await card(page).getByRole('button', { name: 'New signature' }).click();
  await card(page).locator('[data-sign-way="type"]').click();
  await card(page).getByRole('textbox', { name: 'Your name as a signature' }).fill(text);
  await save(page).click();
  await expect(card(page)).toHaveCount(0);
}

/** Taps the page at a share of its box; returns the point tapped. */
async function tapPage(page: Page, x = 0.6, y = 0.3, index = 0) {
  const box = await surface(page, index).boundingBox();
  if (!box) throw new Error('No page');
  const at = { x: box.x + box.width * x, y: box.y + box.height * y };
  await page.mouse.click(at.x, at.y);
  await expect(selection(page)).toBeVisible({ timeout: 20_000 });
  return at;
}

/** The selected signature's rect in user space, as the engine lists it. */
async function rectOf(page: Page): Promise<number[]> {
  const value = await selection(page).getAttribute('data-sign-rect');
  return (value ?? '').split(' ').map(Number);
}

/** Waits for the selected signature's rect to become `expected` (points, within `near`). */
async function expectRect(page: Page, expected: readonly number[], near = 0.5): Promise<void> {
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

/** CSS px per point of the selected signature's page. */
function scaleOf(page: Page): Promise<number> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-selection-box]');
    const width = Number(el?.getAttribute('data-sign-rect')?.split(' ')[2] ?? 1);
    return (el?.getBoundingClientRect().width ?? 0) / width;
  });
}

/** A photo of a signature: dark strokes on light grey paper, as a PNG made by the page. */
async function photo(page: Page): Promise<Buffer> {
  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 200;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('no 2d');
    g.fillStyle = '#e4e2dc';
    g.fillRect(0, 0, 400, 200);
    g.strokeStyle = '#202436';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(60, 140);
    g.bezierCurveTo(120, 20, 160, 180, 220, 70);
    g.bezierCurveTo(260, 20, 300, 160, 340, 90);
    g.stroke();
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  return Buffer.from(data, 'base64');
}

test('the first signature is drawn in the card, kept, and placed with one tap', async ({
  page,
}) => {
  await signTool(page);
  // No signature yet: the card opens with an empty pad; Save waits for ink; no pill.
  await expect(card(page)).toHaveAttribute('data-sign-card', 'new');
  await expect(card(page)).toContainText('A visual signature, not a certified one.');
  await expect(save(page)).toBeDisabled();
  await expect(pill(page)).toHaveCount(0);
  await expect(card(page).locator('[data-sign-way]')).toHaveText(['Draw', 'Type', 'Upload']);

  // The card's lines: the ways' text and the sentence start on one line, Clear and Save end on one,
  // read once it has grown in (DSN-123).
  await card(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const lines = await card(page).evaluate((el) => {
    const left = (q: string) => el.querySelector(q)?.getBoundingClientRect().left ?? -1;
    const right = (q: string) => el.querySelector(q)?.getBoundingClientRect().right ?? -1;
    const card = el.getBoundingClientRect();
    return {
      way: left('[data-sign-way]') - card.left,
      sentence: left('[data-sign-note]') - card.left,
      clear: card.right - right('[data-sign-clear]'),
      save: card.right - right('[data-button]'),
      pad: left('[data-sign-area]') - card.left,
      width: card.width,
    };
  });
  expect(lines).toEqual({ way: 4, sentence: 4, clear: 4, save: 4, pad: 4, width: 560 });

  // Escape with none saved: the card goes, and the tool with it.
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(rail(page).locator('[data-tool="text"]')).toHaveAttribute('aria-pressed', 'true');

  // Drawn and kept: the card closes, the pill says where to tap and offers the list.
  await chooseSign(page);
  await draw(page);
  await expect(save(page)).toBeEnabled();
  await save(page).click();
  await expect(card(page)).toHaveCount(0);
  await expect(note(page)).toHaveText('Choose where to sign.');
  await expect(choices(page)).toHaveText(['Signatures']);

  // One tap places it centred there, selected, corners only; the pill holds Delete alone.
  const at = await tapPage(page);
  await expect(selection(page)).toHaveAttribute('data-sign-kind', 'ink');
  await expect(selection(page).locator('[data-handle]')).toHaveCount(4);
  await expect(choices(page)).toHaveText(['Delete']);
  await expect(note(page)).toHaveCount(0);
  const centre = await centreOf(selection(page));
  expect(Math.abs(centre.x - at.x)).toBeLessThan(2);
  expect(Math.abs(centre.y - at.y)).toBeLessThan(2);
  await expect(undo(page)).toBeEnabled();

  // A tap beside it deselects.
  await surface(page).click({ position: { x: 40, y: 40 } });
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });

  // A press outside the card's list only closes it: nothing is placed.
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await expect(card(page)).toHaveAttribute('data-sign-card', 'list');
  await surface(page).click({ position: { x: 60, y: 60 } });
  await expect(card(page)).toHaveCount(0);
  await expect(note(page)).toHaveText('Choose where to sign.');
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(1);
});

/** An `rgb()` or `rgba()` colour as numbers. */
const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
/** `top` laid over the opaque `under`. */
function over(top: string, under: string): number[] {
  const [r = 0, g = 0, b = 0, a = 1] = channels(top);
  const u = channels(under);
  return [r, g, b].map((c, i) => c * a + (u[i] ?? 0) * (1 - a));
}
/** WCAG contrast of two opaque colours. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) =>
    c
      .map((v) => v / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

for (const night of [false, true]) {
  test(`the way of signing is one choice of three; the empty pad says where to sign${night ? '; by night it does not glare' : ''}`, async ({
    page,
  }) => {
    if (night) await page.emulateMedia({ colorScheme: 'dark' });
    await signTool(page);
    const ways = card(page).locator('[data-sign-way]');
    await expect(ways).toHaveText(['Draw', 'Type', 'Upload']);
    await expect(card(page).getByRole('group', { name: 'How to sign' })).toBeVisible();
    // The way in use carries the selection's fill; the others are clear.
    await expect(ways.nth(0)).toHaveAttribute('aria-pressed', 'true');
    const fills = await ways.evaluateAll((els) =>
      els.map((el) => getComputedStyle(el).backgroundColor),
    );
    expect(fills[0]).not.toBe('rgba(0, 0, 0, 0)');
    expect(fills.slice(1)).toEqual(['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)']);

    // The empty pad's one line, legible on it; by night the pad is not white.
    const hint = card(page).getByText('Sign here', { exact: true });
    await expect(hint).toBeVisible();
    const look = await card(page).evaluate((el) => {
      const style = (q: string) => getComputedStyle(el.querySelector(q) as Element);
      const button = el.querySelector('[data-button]') as HTMLElement;
      return {
        pad: style('[data-sign-area]').backgroundColor,
        hint: getComputedStyle(
          [...el.querySelectorAll('span')].find((s) => s.textContent === 'Sign here') as Element,
        ).color,
        surface: getComputedStyle(el).backgroundColor,
        save: {
          fill: getComputedStyle(button).backgroundColor,
          ink: getComputedStyle(button).color,
        },
      };
    });
    expect(contrast(channels(look.hint), channels(look.pad))).toBeGreaterThanOrEqual(4.5);
    if (night) expect(look.pad).not.toBe('rgb(255, 255, 255)');
    // Save waits for ink and says so legibly: its words hold 4.5:1 on what is under them.
    await expect(save(page)).toBeDisabled();
    const under = over(look.save.fill, look.surface);
    expect(contrast(channels(look.save.ink), under)).toBeGreaterThanOrEqual(4.5);

    await draw(page);
    await expect(hint).toHaveCount(0);
    // Ready, it takes the primary's fill: disabled read differently.
    await expect(save(page)).toBeEnabled();
    expect(await save(page).evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(
      look.save.fill,
    );

    await ways.nth(1).click();
    await expect(ways.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(ways.nth(0)).toHaveAttribute('aria-pressed', 'false');
    await expect(
      card(page).getByRole('textbox', { name: 'Your name as a signature' }),
    ).toHaveAttribute('placeholder', 'Type your name');
  });
}

test('with a signature saved, a second document is signed and saved in five taps', async ({
  page,
}) => {
  await signTool(page);
  await drawAndSave(page);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();

  let taps = 0;
  const tap = async (locator: Locator) => {
    taps += 1;
    await locator.click();
  };
  // Open (the file dialog's own choice is not the app's tap), Edit, Sign, the page, Save.
  const chooser = page.waitForEvent('filechooser');
  await tap(page.getByRole('button', { name: 'Open a PDF' }));
  await (await chooser).setFiles({
    name: 'contract.pdf',
    mimeType: 'application/pdf',
    buffer: fixture('simple-text.pdf'),
  });
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await tap(page.getByRole('button', { name: 'Edit', exact: true }));
  await tap(rail(page).locator('[data-tool="sign"]'));
  await expect(card(page)).toHaveCount(0);
  taps += 1;
  await tapPage(page, 0.5, 0.6);
  const download = page.waitForEvent('download');
  await tap(page.getByRole('button', { name: 'Save', exact: true }));
  const saved = readFileSync(await (await download).path());
  expect(taps).toBeLessThanOrEqual(5);

  // The saved copy holds the signature.
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await drop(page, 'signed.pdf', saved);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
});

test('typed and uploaded signatures, the default, removal and the limit', async ({ page }) => {
  await signTool(page);
  await drawAndSave(page);

  // Typed: the field takes the name in the typed face; placed, it is a picture of it, as wide as
  // the face sets the name (the core's picture: the advance at 144 px, 32 px either side, 216 px
  // tall), not as the fallback would.
  await typeAndSave(page, 'Ada Lovelace');
  await tapPage(page, 0.4, 0.2);
  await expect(selection(page)).toHaveAttribute('data-sign-kind', 'stamp');
  const ratios = await page.evaluate(() => {
    const g = new OffscreenCanvas(1, 1).getContext('2d');
    if (!g) throw new Error('no 2d');
    const ratio = (family: string) => {
      g.font = `italic 300 144px ${family}`;
      return (Math.ceil(g.measureText('Ada Lovelace').width) + 64) / 216;
    };
    return { face: ratio("'Recto Signature'"), fallback: ratio('Helvetica, Arial, sans-serif') };
  });
  const placed = await selection(page).boundingBox();
  if (!placed) throw new Error('No selection');
  expect(Math.abs(placed.width / placed.height - ratios.face)).toBeLessThan(0.02 * ratios.face);
  expect(Math.abs(ratios.fallback - ratios.face)).toBeGreaterThan(0.1 * ratios.face);
  await page.keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);

  // A file that is no image is said in the sentence's place; a photo becomes its cleaned ink.
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await card(page).getByRole('button', { name: 'New signature' }).click();
  let chooser = page.waitForEvent('filechooser');
  await card(page).locator('[data-sign-way="upload"]').click();
  await (await chooser).setFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('no image'),
  });
  await expect(card(page).locator('[data-sign-note]')).toHaveText(
    'This file cannot be read as an image.',
  );
  chooser = page.waitForEvent('filechooser');
  await card(page).locator('[data-sign-way="upload"]').click();
  await (await chooser).setFiles({
    name: 'signature.png',
    mimeType: 'image/png',
    buffer: await photo(page),
  });
  await expect(card(page).locator('[data-sign-area]')).toHaveAttribute('data-sign-area', 'upload');
  await expect(card(page).locator('[data-sign-way="upload"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The paper is gone: the corner of the cleaned photo is clear, its strokes are ink.
  const cleaned = await card(page)
    .getByRole('img', { name: 'Your signature from the photo' })
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const g = canvas.getContext('2d');
      g?.drawImage(img, 0, 0);
      const data = g?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let ink = 0;
      for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 200) ink += 1;
      return { corner: data[3], ink };
    });
  expect(cleaned.corner).toBe(0);
  expect(cleaned.ink).toBeGreaterThan(100);
  await save(page).click();
  await expect(card(page)).toHaveCount(0);

  // The list: newest first, the one just made the default; a tapped row becomes the default.
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await expect(card(page)).toHaveAttribute('data-sign-card', 'list');
  await expect(rows(page)).toHaveCount(3);
  const picks = card(page).locator('[aria-pressed]');
  await expect(picks.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).nth(0)).toHaveAttribute('data-sign-row', 'image');
  await expect(rows(page).nth(2)).toHaveAttribute('data-sign-row', 'drawn');
  await picks.nth(2).click();
  await expect(card(page)).toHaveCount(0);
  await tapPage(page, 0.5, 0.5);
  await expect(selection(page)).toHaveAttribute('data-sign-kind', 'ink');
  await page.keyboard.press('Escape');

  // Removed: the row goes, the others stay.
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await card(page).getByRole('button', { name: 'Remove signature 2' }).click();
  await expect(rows(page)).toHaveCount(2);
  expect(
    await rows(page).evaluateAll((li) => li.map((el) => el.getAttribute('data-sign-row'))),
  ).toEqual(['image', 'drawn']);
  await page.keyboard.press('Escape');

  // At five, New signature waits, with the reason.
  await typeAndSave(page, 'Three');
  await typeAndSave(page, 'Four');
  await typeAndSave(page, 'Five');
  await choices(page).filter({ hasText: 'Signatures' }).click();
  await expect(rows(page)).toHaveCount(5);
  await expect(card(page).getByRole('button', { name: 'New signature' })).toBeDisabled();
  await expect(card(page).locator('[data-sign-note]')).toHaveText(
    'You can keep 5 signatures; remove one to add another.',
  );
});

test('the typed face is fetched when the card opens, never at launch (PRC-47)', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    if (/Hurricane-latin[^/]*\.woff2$/.test(request.url())) fetched.push(request.url());
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', fixture('markdown-source.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(rail(page).locator('[data-tool="sign"]')).toBeVisible();
  expect(fetched).toEqual([]);

  await chooseSign(page);
  await expect(card(page)).toHaveAttribute('data-sign-card', 'new');
  await expect.poll(() => fetched.length).toBe(1);
  // The field comes only with the face, so its text never jumps from the fallback.
  await card(page).locator('[data-sign-way="type"]').click();
  const field = card(page).getByRole('textbox', { name: 'Your name as a signature' });
  await expect(field).toBeFocused();
  expect(
    await page.evaluate(() =>
      [...document.fonts]
        .filter((f) => f.status === 'loaded')
        .map((f) => f.family.replaceAll('"', '')),
    ),
  ).toContain('Recto Signature');
});

test('Forget everything takes the saved signatures', async ({ page }) => {
  await signTool(page);
  await drawAndSave(page);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Forget everything' }).click();
  // The page reloads as on first launch.
  const reloaded = page.waitForEvent('load');
  await page
    .getByRole('form', { name: 'Forget everything on this device?' })
    .getByRole('button', { name: 'Forget' })
    .click();
  await reloaded;
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible({
    timeout: 30_000,
  });
  await drop(page, 'markdown-source.pdf', fixture('markdown-source.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
  // None kept: the card asks for one again.
  await expect(card(page)).toHaveAttribute('data-sign-card', 'new');
});

test('a placed signature moves, resizes keeping its ratio, nudges and deletes, each one step', async ({
  page,
}) => {
  await signTool(page);
  await drawAndSave(page);
  await tapPage(page, 0.5, 0.3);
  await expect(selection(page)).toBeFocused();
  const start = await rectOf(page);
  const scale = await scaleOf(page);

  // The body moves it (screen down is user space down).
  await drag(page, await centreOf(selection(page)), 60, 40);
  const moved = [
    (start[0] ?? 0) + 60 / scale,
    (start[1] ?? 0) - 40 / scale,
    start[2] ?? 0,
    start[3] ?? 0,
  ];
  await expectRect(page, moved);

  // A corner keeps the ratio: wider and taller in step.
  await drag(page, await centreOf(selection(page).locator('[data-handle="se"]')), 40, 0);
  await expect
    .poll(async () => (await rectOf(page))[2] ?? 0, { timeout: 20_000 })
    .toBeGreaterThan((moved[2] ?? 0) + 20 / scale);
  const resized = await rectOf(page);
  const ratio = (start[2] ?? 1) / (start[3] ?? 1);
  expect(Math.abs((resized[2] ?? 0) / (resized[3] ?? 1) - ratio) / ratio).toBeLessThan(0.03);

  // Arrow keys nudge by a point, Shift by ten; each press is one change.
  await selection(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  const nudged = [(resized[0] ?? 0) + 10, resized[1], resized[2], resized[3]] as number[];
  await expectRect(page, nudged);

  // Undo walks back one change at a time; redo brings the last back.
  await undo(page).click();
  await expectRect(page, resized);
  await undo(page).click();
  await expectRect(page, moved);
  await redo(page).click();
  await expectRect(page, resized);

  // Delete takes it away (the pill's or the key's); undo brings it back.
  await choices(page).filter({ hasText: 'Delete' }).click();
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0, { timeout: 20_000 });
  await undo(page).click();
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
  await targets(page).click();
  await expect(selection(page)).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(targets(page)).toHaveCount(0, { timeout: 20_000 });
});

test('a placed signature comes back after a reload, and the saved file holds it', async ({
  page,
}) => {
  await signTool(page);
  await drawAndSave(page);
  await tapPage(page, 0.5, 0.3);
  const start = await rectOf(page);
  await selection(page).focus();
  await page.keyboard.press('Shift+ArrowDown');
  const moved = [start[0], (start[1] ?? 0) - 10, start[2], start[3]] as number[];
  await expectRect(page, moved);

  await page.reload();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
  // Kept on the device: no card asks for a signature.
  await expect(note(page)).toHaveText('Choose where to sign.');
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await targets(page).click();
  await expectRect(page, moved);
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = readFileSync(await (await download).path());
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await drop(page, 'saved.pdf', saved);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
  await expect(targets(page)).toHaveCount(1, { timeout: 30_000 });
  await targets(page).click();
  await expectRect(page, moved);
});

test('a page that keeps a text clip takes a signature (PF-29)', async ({ page }) => {
  // The sample's cover paints its title through a text clip; a signature is an annotation.
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(canvasOf(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await chooseSign(page);
  await drawAndSave(page);
  await tapPage(page, 0.5, 0.5);
  await expect(choices(page)).toHaveText(['Delete']);
  await page.keyboard.press('Escape');
  await expect(targets(page)).toHaveCount(1, { timeout: 20_000 });
  await expect(note(page)).toHaveText('Choose where to sign.');
});

test('by the keyboard alone a signature comes to its line, is moved, sized and let go (DSN-158)', async ({
  page,
}) => {
  const { keyboard } = page;
  // A page with a line to sign on, 300 points from the left and 370 from its foot.
  const body = `BT /F1 12 Tf 60 770 Td (Rental agreement) Tj 240 -400 Td (${'_'.repeat(28)}) Tj 0 -16 Td (Signature) Tj ET`;
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(
    page,
    'contract.pdf',
    rawPdf([
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    ]),
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).focus();
  await keyboard.press('Enter');
  const tool = (name: string) => rail(page).locator(`[data-tool="${name}"]`);
  await tool('sign').focus();
  await keyboard.press('Enter');
  await expect(card(page)).toBeFocused();
  // Draw, then Type.
  await keyboard.press('Tab');
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  const name = card(page).getByRole('textbox', { name: 'Your name as a signature' });
  await expect(name).toBeFocused();
  await keyboard.type('Ada Lovelace');
  // Past the three ways and Clear to Save.
  for (let i = 0; i < 5; i++) await keyboard.press('Tab');
  await expect(save(page)).toBeFocused();
  await keyboard.press('Enter');

  // It stands on the line, held, and says so.
  const held = page.getByRole('application', { name: 'Selected signature' });
  await expect(held).toBeFocused({ timeout: 20_000 });
  await expect(held).toHaveAccessibleDescription(/^On the signature line of page 1\. Move/);
  await expect(card(page)).toHaveCount(0);
  const [x = 0, y = 0, w = 0, h = 0] = await rectOf(page);
  expect(Math.abs(y - 367)).toBeLessThan(6);
  expect(x).toBeGreaterThanOrEqual(299);
  expect(x + w).toBeLessThan(490);

  await keyboard.press('ArrowRight');
  await expectRect(page, [x + 1, y, w, h], 0.2);
  await keyboard.press('Shift+ArrowUp');
  await expectRect(page, [x + 1, y + 10, w, h], 0.2);
  const [dx, dy] = [w * 0.025, h * 0.025];
  await keyboard.press('+');
  await expectRect(page, [x + 1 - dx, y + 10 - dy, w * 1.05, h * 1.05], 0.2);
  await keyboard.press('-');
  await expectRect(page, [x + 1, y + 10, w, h], 0.2);
  // Down to the line again, so that it is signed.
  await keyboard.press('Shift+ArrowDown');
  await expectRect(page, [x + 1, y, w, h], 0.2);
  await keyboard.press('Enter');
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Signatures on page 1' })).toBeFocused();

  // Another, from the list: the line is signed, so it comes to the middle; Delete removes it.
  await choices(page).filter({ hasText: 'Signatures' }).focus();
  await keyboard.press('Enter');
  await expect(card(page)).toBeFocused();
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(held).toBeFocused({ timeout: 20_000 });
  await expect(held).toHaveAccessibleDescription(/^In the middle of the view, on page 1\./);
  await expect(targets(page)).toHaveCount(1);
  await keyboard.press('Delete');
  await expect(selection(page)).toHaveCount(0);

  // With one saved, the tool turned on by a key brings it at once; Escape lets it go there.
  await tool('text').focus();
  await keyboard.press('Enter');
  await expect(tool('text')).toHaveAttribute('aria-pressed', 'true');
  await tool('sign').focus();
  await keyboard.press('Enter');
  await expect(held).toBeFocused({ timeout: 20_000 });
  await keyboard.press('Escape');
  await expect(selection(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(2);
  // One step of the history each.
  await keyboard.press('Control+z');
  await expect(targets(page)).toHaveCount(1);
});

test.describe('on a tablet', () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  /** One finger from `from` through `by` (dx, dy pairs), in steps. */
  async function touch(
    cdp: CDPSession,
    from: { x: number; y: number },
    by: readonly (readonly [number, number])[],
  ) {
    const at = (x: number, y: number) => [{ x, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: at(from.x, from.y),
    });
    let x = from.x;
    let y = from.y;
    for (const [dx, dy] of by) {
      for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: at(x + (dx * i) / 6, y + (dy * i) / 6),
        });
      }
      x += dx;
      y += dy;
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }

  test('a finger draws on the pad without scrolling, and moves a selected signature', async ({
    page,
  }) => {
    await signTool(page);
    const viewport = page.locator('[data-reader-viewport]');
    const cdp = await page.context().newCDPSession(page);
    const top = await viewport.evaluate((el) => el.scrollTop);

    // A finger on the pad draws; the page under the card does not move.
    const pad = await page.locator('[data-sign-pad]').boundingBox();
    if (!pad) throw new Error('No pad');
    await touch(cdp, { x: pad.x + 60, y: pad.y + 120 }, [
      [80, -70],
      [80, 70],
      [80, -60],
    ]);
    await expect(save(page)).toBeEnabled();
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(top);
    await save(page).click();
    await expect(card(page)).toHaveCount(0);

    // A tap places; the handles take a finger (44 px); a finger on it moves it, not the page.
    const box = await surface(page).boundingBox();
    if (!box) throw new Error('No page');
    await page.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.3);
    await expect(selection(page)).toBeVisible({ timeout: 20_000 });
    const hit = await selection(page).locator('[data-handle="se"]').boundingBox();
    expect(hit?.width).toBe(44);
    const start = await rectOf(page);
    const scrolled = await viewport.evaluate((el) => el.scrollTop);
    await touch(cdp, await centreOf(selection(page)), [[0, 60]]);
    await expect
      .poll(async () => (await rectOf(page))[1], { timeout: 20_000 })
      .toBeLessThan((start[1] ?? 0) - 20);
    expect(await viewport.evaluate((el) => el.scrollTop)).toBe(scrolled);
  });
});
