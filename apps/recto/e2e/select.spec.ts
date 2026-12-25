/**
 * The select tool (DSN-116), against the built app with the engine: every kind of mark the app
 * makes is a target (a pen stroke, a highlighter stroke, a text box, a placed signature, a
 * picture); a tap selects the topmost under it, a tap on empty paper or Escape deselects; the
 * pill holds one line, or Delete; a drag moves, a corner resizes keeping the ratio, a text box
 * is made wider from its side and its lines flow again; arrows nudge; Delete removes; each one
 * undo step. A loop drawn from empty paper takes every mark it touches, and they move and go
 * together (the lasso, DSN-131). The sign tool takes only the signatures it placed, and the image tool only
 * pictures.
 *
 * The selection box says what it holds: `data-mark-kind` and `data-mark-rect` (points).
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { STYLUS, touches } from './touch';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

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

type Press = (type: 'Pressed' | 'Moved' | 'Released', p: Point) => Promise<unknown>;

/** Presses, moves and lifts one mouse, finger or stylus. */
async function presser(page: Page, pointer: 'mouse' | 'touch' | 'pen'): Promise<Press> {
  if (pointer === 'mouse') {
    return async (type, p) => {
      await page.mouse.move(p.x, p.y);
      if (type === 'Pressed') await page.mouse.down();
      if (type === 'Released') await page.mouse.up();
    };
  }
  if (pointer === 'touch') {
    const touch = await touches(page);
    const types = { Pressed: 'touchStart', Moved: 'touchMove', Released: 'touchEnd' } as const;
    return (type, p) => touch(types[type], type === 'Released' ? [] : [{ ...p, id: 1 }]);
  }
  const cdp = await page.context().newCDPSession(page);
  return (type, p) =>
    cdp.send('Input.dispatchMouseEvent', {
      type: `mouse${type}`,
      ...p,
      button: 'left',
      buttons: type === 'Released' ? 0 : 1,
      clickCount: 1,
      pointerType: 'pen',
    });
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
  await expect(note(page)).toHaveText('Tap a mark, or draw a loop round several.');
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
  await expect(note(page)).toHaveText('Tap a mark, or draw a loop round several.');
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

/** Draws a loop from the first of `points` through the others, the page's shares. */
async function loop(page: Page, points: readonly (readonly [number, number])[]): Promise<void> {
  const at: Point[] = [];
  for (const [x, y] of points) at.push(await onPage(page, x, y));
  await stroke(page, at);
}

test('a loop takes the marks it touches, which move and go together, each one undo step', async ({
  page,
}) => {
  await everyKind(page);
  const group = page.locator('[data-mark-group]');
  // Round the pen's stroke and the text box, clear of the picture in the middle.
  const round = [
    [0.05, 0.36],
    [0.36, 0.36],
    [0.36, 0.66],
    [0.05, 0.66],
  ] as const;
  await loop(page, round);
  await expect(group).toHaveAttribute('data-mark-group', '2');
  await expect(note(page)).toHaveText('2 marks');
  await expect(page.locator('[data-lasso-line]')).toHaveCount(0);
  await expect(group.locator('[data-handle]')).toHaveCount(0);

  // They move by one drag, as one step.
  const start = await rectOf(page);
  const box = await group.boundingBox();
  const scale = (box?.width ?? 0) / (start[2] ?? 1);
  await drag(page, await centreOf(page), 45, 30);
  const moved = [
    (start[0] ?? 0) + 45 / scale,
    (start[1] ?? 0) - 30 / scale,
    start[2] ?? 0,
    start[3] ?? 0,
  ];
  await expectRect(page, moved);
  await undo(page).click();
  await expectRect(page, start);
  await redo(page).click();
  await expectRect(page, moved);

  // The arrows nudge them, and Delete takes them all.
  await group.focus();
  await page.keyboard.press('ArrowLeft');
  await expectRect(page, [(moved[0] ?? 0) - 1, ...moved.slice(1)]);
  await page.keyboard.press('Delete');
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '3', { timeout: 20_000 });
  await expect(selection(page)).toHaveCount(0);
  await undo(page).click();
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '5', { timeout: 20_000 });
});

test('a loop round one mark selects it as a tap does, and round none lets go', async ({ page }) => {
  await everyKind(page);
  await loop(page, [
    [0.05, 0.36],
    [0.36, 0.36],
    [0.36, 0.5],
    [0.05, 0.5],
  ]);
  await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen');
  await loop(page, [
    [0.05, 0.75],
    [0.2, 0.75],
    [0.2, 0.8],
  ]);
  await expect(selection(page)).toHaveCount(0);
});

/** Waits until no piece of the stage moves. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
}

/**
 * Where the selection's pill stands against the selection box, client px: the gap from the
 * box's foot to the pill's top (or from the pill's foot to the box's top, `above`), and how far
 * their centres lie apart across.
 */
async function pillAgainstBox(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ below: number; above: number; across: number; top: number }>((resolve) =>
        // Read in a frame: the pill is moved in the frame its thing moves.
        requestAnimationFrame(() => {
          const pill = document.querySelector('[data-piece="edit"]')?.getBoundingClientRect();
          const box = document.querySelector('[data-selection-box]')?.getBoundingClientRect();
          if (!pill || !box) throw new Error('No pill or no box');
          resolve({
            below: Math.round(pill.top - box.bottom) || 0,
            above: Math.round(box.top - pill.bottom) || 0,
            across: Math.round(pill.left + pill.width / 2 - (box.left + box.width / 2)) || 0,
            top: Math.round(pill.top),
          });
        }),
      ),
  );
}

test('an edit that lands while the pages scroll does not stop them', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await useTool(page, 'pen');
  const pen = await onPage(page, 0.3, 0.3);
  await stroke(page, [pen, { x: pen.x + 120, y: pen.y }]);
  await expect(undo(page)).toBeEnabled();
  // Taken back on the way there.
  const undone = await page.locator('[data-reader-viewport]').evaluate(async (el) => {
    el.scrollBy({ top: 2000, behavior: 'smooth' });
    while (el.scrollTop === 0) await new Promise(requestAnimationFrame);
    document.querySelector<HTMLElement>('[data-piece="rail"] [aria-label="Undo"]')?.click();
    return el.scrollTop;
  });
  expect(undone).toBeLessThan(2000);
  await expect(page.locator('[data-reader-viewport]')).toHaveJSProperty('scrollTop', 2000);
  await expect(undo(page)).toBeDisabled();
});

test('the Delete pill stands beside the selected mark and goes with it', async ({
  page,
  hasTouch,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await useTool(page, 'pen');
  const pen = await onPage(page, 0.3, 0.3);
  await stroke(page, [pen, { x: pen.x + 120, y: pen.y }]);
  await useTool(page, 'select');
  await expect(marksLayer(page)).toHaveAttribute('data-marks', '1', { timeout: 20_000 });
  // The pills' ways in and out, as they start (DSN-123).
  await page.evaluate(() => {
    const w = window as unknown as { pops: string[] };
    w.pops = [];
    document.addEventListener('animationstart', (event) => {
      const el = event.target as HTMLElement;
      if (el.dataset.piece === 'edit') {
        w.pops.push(`${event.animationName} ${getComputedStyle(el).animationDuration}`);
      }
    });
  });
  const pops = () => page.evaluate(() => (window as unknown as { pops: string[] }).pops);
  await tapSelects(page, pen, 'pen');
  await expect(choices(page)).toHaveText(['Delete']);
  await expect.poll(pops).toContain('pop-in 0.16s');
  await settled(page);
  // 8 below the box's handles (a pointer's reach 8, a finger's 22), centred on it.
  const beside = { below: hasTouch ? 30 : 16, across: 0 };
  expect(await pillAgainstBox(page)).toMatchObject(beside);

  // A drag moves it with the mark, in the frame the mark moves.
  const from = await centreOf(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (const [dx, dy] of [
    [20, 10],
    [40, 30],
    [70, 50],
  ] as const) {
    await page.mouse.move(from.x + dx, from.y + dy);
    expect(await pillAgainstBox(page)).toMatchObject(beside);
  }
  await page.mouse.up();
  await expect(page.locator('[data-lift-under]')).toHaveCount(0, { timeout: 20_000 });
  expect(await pillAgainstBox(page)).toMatchObject(beside);

  // So does a nudge, and the page scrolling under it.
  await selection(page).focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await pillAgainstBox(page)).across).toBe(0);
  const before = await pillAgainstBox(page);
  // Not the wheel: Playwright's WebKit takes 10 px of its 120.
  await page.locator('[data-reader-viewport]').evaluate((el) => el.scrollBy(0, 120));
  await expect.poll(async () => (await pillAgainstBox(page)).top).toBeLessThan(before.top - 100);
  expect(await pillAgainstBox(page)).toMatchObject(beside);

  // Near the window's foot it stands above the mark, clear of the page pill's line.
  const low = await centreOf(page);
  // Every frame as it is painted, against the mark: a pill a frame behind it, or shown at its new
  // place first and then where it was, would leap. Read after the frame's callbacks and layout
  // (a resize seen), whichever order the stage's frame and this one run in.
  await page.evaluate(() => {
    const w = window as unknown as { tops: [number, number][]; recording: boolean };
    w.tops = [];
    w.recording = true;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:-8px;top:0;height:1px;width:1px';
    document.body.append(probe);
    const seen = new ResizeObserver(() => {
      const pill = document.querySelector('[data-piece="edit"]')?.getBoundingClientRect();
      const box = document.querySelector('[data-selection-box]')?.getBoundingClientRect();
      if (pill && box) w.tops.push([performance.now(), pill.top - box.top]);
    });
    seen.observe(probe);
    let n = 0;
    const tick = () => {
      probe.style.width = `${1 + (n++ % 2)}px`;
      if (w.recording) requestAnimationFrame(tick);
      else {
        seen.disconnect();
        probe.remove();
      }
    };
    requestAnimationFrame(tick);
  });
  await drag(page, low, 0, 820 - low.y);
  // It springs across the mark to get there, a motion the stage's settling does not count.
  await expect.poll(async () => (await pillAgainstBox(page)).above).toBe(beside.below);
  expect(await pillAgainstBox(page)).toMatchObject({ above: beside.below, across: 0 });
  const tops = await page.evaluate(() => {
    const w = window as unknown as { tops: [number, number][]; recording: boolean };
    w.recording = false;
    return w.tops;
  });
  // The jump from below to above travels: no frame leaps. One on the spring moves up to 27 px in a
  // 60th of a second, and as much more as a slow machine's frame is longer; the whole way is 116.
  const leaps = tops.slice(1).map(([at, top], i) => {
    const [before, was] = tops[i] ?? [at, top];
    return Math.abs(top - was) / Math.max(1, (at - before) / 16.7);
  });
  expect(Math.max(...leaps)).toBeLessThan(40);

  // Deselected, it leaves the same way, and the line comes back to the bottom band.
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveText('Tap a mark, or draw a loop round several.');
  await expect.poll(pops).toContain('pop-out 0.12s');
  await expect(editPill(page)).toHaveCount(1);
  await settled(page);
  const band = await editPill(page).boundingBox();
  expect(band && band.y + band.height).toBe(900 - 16);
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
    // A fingertip a little off the stroke still takes it, one that rolls a little too.
    await page.touchscreen.tap(pen.x + 60, pen.y + 8);
    await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen', { timeout: 20_000 });
    await page.keyboard.press('Escape');
    await expect(selection(page)).toHaveCount(0);
    const touch = await touches(page);
    for (const [type, dx] of [
      ['touchStart', 0],
      ['touchMove', 4],
      ['touchMove', 8],
      ['touchEnd', 8],
    ] as const) {
      await touch(type, type === 'touchEnd' ? [] : [{ x: pen.x + 60 + dx, y: pen.y + 8, id: 1 }]);
    }
    await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen');
    const handle = await selection(page).locator('[data-handle="se"]').boundingBox();
    expect(handle?.width).toBe(44);
  });

  test('a second finger puts back what one finger moves, one mark or several, and writes nothing', async ({
    page,
  }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Open the sample' }).waitFor();
    await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await useTool(page, 'pen');
    // From the fitted zoom, which Mod+0 brings back after each pinch.
    const viewport = page.locator('[data-reader-viewport]');
    const zoom = async () => Number(await viewport.getAttribute('data-zoom'));
    await page.keyboard.press('ControlOrMeta+0');
    await expect.poll(zoom).toBeGreaterThan(1);
    const fit = await zoom();
    const from = await onPage(page, 0.3, 0.3);
    await stroke(page, [from, { x: from.x + 120, y: from.y }]);
    await stroke(page, [
      { x: from.x, y: from.y + 40 },
      { x: from.x + 120, y: from.y + 40 },
    ]);
    await useTool(page, 'select');
    await expect(marksLayer(page)).toHaveAttribute('data-marks', '2', { timeout: 20_000 });
    const touch = await touches(page);
    const send = (type: 'touchStart' | 'touchMove', ...points: Point[]) =>
      touch(
        type,
        points.map((p, i) => ({ ...p, id: i + 1 })),
      );
    const by = (p: Point, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });
    /** One finger drags what lies at `at`, a second lands beside it, and they part. */
    const interrupted = async (at: Point) => {
      await send('touchStart', at);
      await send('touchMove', by(at, 0, 12));
      await send('touchMove', by(at, 0, 30));
      await expect(page.locator('[data-lift-under]')).toHaveCount(1);
      const moved = by(at, 0, 30);
      const other = by(at, 200, 160);
      await send('touchStart', moved, other);
      await expect(page.locator('[data-lift-under]')).toHaveCount(0);
      for (const d of [20, 50, 90]) await send('touchMove', by(moved, -d, -d), by(other, d, d));
      await touch('touchEnd', []);
      await expect.poll(zoom).toBeGreaterThan(fit * 1.2);
      await page.keyboard.press('ControlOrMeta+0');
      await expect.poll(zoom).toBe(fit);
    };

    // The press that selects a stroke and drags it on.
    await interrupted(by(from, 60, 0));
    await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen');
    const [x = 0, y = 0] = await rectOf(page);
    // Both, taken by a loop. The page may lie elsewhere in the window after the zoom.
    await page.keyboard.press('Escape');
    const now = await onPage(page, 0.3, 0.3);
    await stroke(page, [by(now, -20, -20), by(now, 140, -20), by(now, 140, 60), by(now, -20, 60)]);
    const group = page.locator('[data-mark-group]');
    await expect(group).toHaveAttribute('data-mark-group', '2');
    const both = await rectOf(page);
    expect(both[0]).toBe(x);
    expect((both[1] ?? 0) + (both[3] ?? 0)).toBeGreaterThan(y);
    await interrupted(by(now, 60, 20));
    expect(await rectOf(page)).toEqual(both);

    // The two strokes are all there is to undo.
    await page.keyboard.press('Escape');
    await undo(page).click();
    await expect(marksLayer(page)).toHaveAttribute('data-marks', '1', { timeout: 20_000 });
    await undo(page).click();
    await expect(marksLayer(page)).toHaveAttribute('data-marks', '0', { timeout: 20_000 });
    await expect(undo(page)).toBeDisabled();
  });

  for (const pointer of ['mouse', 'touch', 'pen'] as const) {
    test(`a loop begun beside a mark is drawn and moves nothing; a drag on the mark moves it (${pointer})`, async ({
      page,
      browserName,
    }) => {
      test.skip(pointer === 'pen' && browserName !== 'chromium', STYLUS);
      await page.goto('./');
      await page.getByRole('button', { name: 'Open the sample' }).waitFor();
      await drop(page, 'simple-text.pdf', fixture('simple-text.pdf'));
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await useTool(page, 'pen');
      const from = await onPage(page, 0.3, 0.4);
      await stroke(page, [from, { x: from.x + 120, y: from.y }]);
      await useTool(page, 'select');
      await expect(marksLayer(page)).toHaveAttribute('data-marks', '1', { timeout: 20_000 });
      const send = await presser(page, pointer);
      /** A press at the first of `points`, a move through the others and a release. */
      const through = async (points: readonly Point[]) => {
        const steps = points.flatMap((p, i) => {
          const q = points[i - 1] ?? p;
          return [0.25, 0.5, 0.75, 1].map((t) => ({
            x: q.x + (p.x - q.x) * t,
            y: q.y + (p.y - q.y) * t,
          }));
        });
        const last = steps[steps.length - 1] as Point;
        await send('Pressed', steps[0] as Point);
        for (const p of steps) await send('Moved', p);
        await send('Released', last);
      };

      // From 8 px under the stroke, away from it and back over its right half.
      const beside = { x: from.x + 60, y: from.y + 8 };
      await through([
        beside,
        { x: from.x + 60, y: from.y + 60 },
        { x: from.x + 160, y: from.y + 60 },
        { x: from.x + 160, y: from.y - 30 },
        { x: from.x + 80, y: from.y - 30 },
      ]);
      await expect(selection(page)).toHaveAttribute('data-mark-kind', 'pen');
      await expect(page.locator('[data-lasso-line]')).toHaveCount(0);
      const [x = 0, y = 0, width = 0, height = 0] = await rectOf(page);
      await page.keyboard.press('Escape');
      await expect(selection(page)).toHaveCount(0);

      // Away from it only: nothing is taken and nothing moves.
      await through([
        beside,
        { x: from.x + 60, y: from.y + 60 },
        { x: from.x + 100, y: from.y + 60 },
      ]);
      await expect(page.locator('[data-lasso-line]')).toHaveCount(0);
      await expect(selection(page)).toHaveCount(0);

      // On the stroke itself: it moves, in the one gesture.
      await through([
        { x: from.x + 60, y: from.y + 1 },
        { x: from.x + 60, y: from.y + 41 },
      ]);
      const k = ((await selection(page).boundingBox())?.width ?? 0) / width;
      await expectRect(page, [x, y - 40 / k, width, height]);
    });
  }
});
