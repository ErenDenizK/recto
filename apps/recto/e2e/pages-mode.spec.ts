/**
 * The pages mode (DSN-108), against the built app: the grid opening on the page being read and
 * handing it back, its pieces on the proportion system at desktop and tablet size, selecting by
 * click, range, marquee, keys and a held finger, reordering by dragging (the bar, the pages
 * making way), rotate, delete (never every page), duplicate, extract and insert (from the file
 * dialog and by dropping a file on a gap), each undone and redone.
 *
 * The engine opens the files; nothing here waits on its pixels. Pages are told apart by their
 * cells' page ids and their shapes, not by what is drawn.
 */
import { readFileSync } from 'node:fs';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

const VIEWPORT = {
  pointer: { width: 1440, height: 900 },
  touch: { width: 1180, height: 820 },
} as const;

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: VIEWPORT.pointer,
});

const grid = (page: Page) => page.locator('[data-pages-grid]');
const cell = (page: Page, position: number) =>
  page.locator(`[role="option"][aria-posinset="${position}"]`);
const sheet = (page: Page, position: number) => cell(page, position).locator('[data-sheet]');
const selected = (page: Page) => page.locator('[role="option"][aria-selected="true"]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pageCount = async (page: Page) => Number(await cell(page, 1).getAttribute('aria-setsize'));

/** The grid's page ids in order (every page of a short document is mounted). */
const order = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
      )
      .map((el) => el.dataset.pageId ?? ''),
  );

async function start(page: Page): Promise<void> {
  // The file dialog falls back to the file input, which Playwright drives.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    delete w.showOpenFilePicker;
    delete w.showSaveFilePicker;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await page.locator('[data-reader-viewport]').waitFor();
}

/** Opens the pages mode and waits until the change has landed (DSN-119): no page in flight, no
 * piece moving, the corner handed from the page pill to the mode's tools. */
async function toPages(page: Page): Promise<void> {
  await button(page, 'Pages').click();
  await grid(page).waitFor();
  await expect(cell(page, 1)).toBeVisible();
  await page.waitForFunction(() => {
    const stage = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return (
      stage?.inspect?.settled() === true &&
      document.querySelector('[data-flight] > *, [data-leaving]') === null
    );
  });
}

const centre = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not shown');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/**
 * Waits until the grid's pages hold still: no motion of the grid running (pages making way after
 * a change) and every page's box the same across two frames. A box read before that is where a
 * page was on its way, not where it lands.
 */
async function gridAtRest(page: Page): Promise<void> {
  await expect
    .poll(() =>
      grid(page).evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            const boxes = () =>
              [...el.querySelectorAll('[role="option"]')]
                .map((cell) => {
                  const r = cell.getBoundingClientRect();
                  return `${r.x},${r.y},${r.width},${r.height}`;
                })
                .join(';');
            const before = boxes();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const moving = el
                  .getAnimations({ subtree: true })
                  .some((a) => a.effect?.getComputedTiming().endTime !== Infinity);
                resolve(!moving && boxes() === before);
              }),
            );
          }),
      ),
    )
    .toBe(true);
}

/** A finger's press on `locator` through pointer events: held until it lifts, or a tap. */
async function finger(page: Page, locator: Locator, hold: boolean): Promise<void> {
  const at = await centre(locator);
  const send = (type: string) =>
    page.evaluate(
      ({ type, x, y }) => {
        const init = {
          bubbles: true,
          cancelable: true,
          pointerId: 11,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x,
          clientY: y,
        };
        const target = type === 'pointerdown' ? document.elementFromPoint(x, y) : window;
        target?.dispatchEvent(new PointerEvent(type, init));
      },
      { type, ...at },
    );
  await send('pointerdown');
  if (hold) await expect(locator).toHaveAttribute('data-lifted', 'true');
  await send('pointerup');
}

/** Drops PDF files on the grid at a client point, as a drag from the desktop would. */
async function dropOnGrid(page: Page, at: { x: number; y: number }, name: string, bytes: Buffer) {
  await page.evaluate(
    ({ x, y, name, data }) => {
      const transfer = new DataTransfer();
      const array = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([array], name, { type: 'application/pdf' }));
      const target = document.elementFromPoint(x, y);
      for (const type of ['dragenter', 'dragover', 'drop']) {
        target?.dispatchEvent(
          new DragEvent(type, {
            dataTransfer: transfer,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
          }),
        );
      }
    },
    { ...at, name, data: bytes.toString('base64') },
  );
}

/** The middle of the gutter before the cell at `position` (1-based), on its page's line. */
async function gutterBefore(page: Page, position: number) {
  const before = await sheet(page, position - 1).boundingBox();
  const after = await sheet(page, position).boundingBox();
  if (!before || !after) throw new Error('not shown');
  return { x: (before.x + before.width + after.x) / 2, y: after.y + after.height / 2 };
}

for (const size of ['pointer', 'touch'] as const) {
  test.describe(`${VIEWPORT[size].width} × ${VIEWPORT[size].height}`, () => {
    test.use({ viewport: VIEWPORT[size], hasTouch: size === 'touch' });

    test('the grid and its pieces stand on the proportion system', async ({ page }) => {
      await start(page);
      await toPages(page);
      const T = size === 'touch' ? 52 : 48;
      const thumb = size === 'touch' ? 148 : 164;
      const { width: W, height: H } = VIEWPORT[size];
      await expect(button(page, 'Pages')).toHaveAttribute('aria-pressed', 'true');
      // The page pill gives its place to the mode's tools.
      await expect(page.locator('[data-piece="pill"]')).toHaveCount(0);
      const tools = await page.locator('[data-piece="pages-tools"]').boundingBox();
      expect(tools).toMatchObject({ height: T, x: W - 16 - (tools?.width ?? 0), y: H - 16 - T });
      // One thumbnail size; 32 between the pages, a row clear of the top pieces.
      const first = await cell(page, 1).boundingBox();
      const second = await cell(page, 2).boundingBox();
      expect((second?.x ?? 0) - (first?.x ?? 0)).toBe(thumb + 32);
      expect(first?.width).toBe(thumb + 16);
      expect((first?.y ?? 0) + 8).toBeGreaterThanOrEqual(16 + T + 16);

      // The selection bar waits under the edge, out of reach, until a page is selected.
      const bar = page.locator('[data-piece="pages-bar"]');
      await expect(page.locator('[inert] [data-piece="pages-bar"]')).toHaveCount(1);
      expect((await bar.boundingBox())?.y).toBeGreaterThanOrEqual(H);
      await cell(page, 2).click();
      await expect(bar).toContainText('1 selected');
      await expect(page.locator('[inert] [data-piece="pages-bar"]')).toHaveCount(0);
      await expect.poll(async () => Math.round((await bar.boundingBox())?.y ?? 0)).toBe(H - 16 - T);
      const box = await bar.boundingBox();
      expect(box?.height).toBe(T);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((tools?.x ?? 0) - 8);
    });
  });
}

test('the grid opens on the page being read; Escape and Enter go back to reading there', async ({
  page,
}) => {
  await start(page);
  await page.locator('[data-reader-viewport]').evaluate(async (el) => {
    while (el.getAttribute('data-current-page') !== '2') {
      el.scrollTop += 80;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  });
  await toPages(page);
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 4)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '3');
  await expect(button(page, 'Read')).toHaveAttribute('aria-pressed', 'true');

  await toPages(page);
  await expect(cell(page, 4)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '7');
});

test('click, Shift, Ctrl and the marquee select; rotate, delete, duplicate undo and redo', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  const undo = button(page, 'Undo');
  const redo = button(page, 'Redo');
  // Opening the file is not undone from here.
  await expect(undo).toBeDisabled();

  await cell(page, 2).click();
  await cell(page, 4).click({ modifiers: ['Shift'] });
  await expect(selected(page)).toHaveCount(3);
  await cell(page, 3).click({ modifiers: ['ControlOrMeta'] });
  await expect(selected(page)).toHaveCount(2);
  await expect(page.locator('[data-piece="pages-bar"]')).toContainText('2 selected');

  // Rotate turns both pages a quarter: portrait sheets become landscape.
  const tall = async (position: number) => {
    const box = await sheet(page, position).boundingBox();
    return (box?.height ?? 0) > (box?.width ?? 0);
  };
  expect(await tall(2)).toBe(true);
  await button(page, 'Rotate').click();
  await expect.poll(() => tall(2)).toBe(false);
  await expect.poll(() => tall(4)).toBe(false);
  await expect.poll(() => tall(3)).toBe(true);

  await button(page, 'Delete').click();
  await expect.poll(() => pageCount(page)).toBe(6);
  expect(await order(page)).toEqual(ids.filter((_, i) => i !== 1 && i !== 3));
  await expect(selected(page)).toHaveCount(0);

  await undo.click();
  await expect.poll(() => pageCount(page)).toBe(8);
  await undo.click();
  await expect.poll(() => tall(2)).toBe(true);
  await expect(undo).toBeDisabled();
  await redo.click();
  await expect.poll(() => tall(2)).toBe(false);
  await redo.click();
  await expect.poll(() => pageCount(page)).toBe(6);
  await expect(redo).toBeDisabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => pageCount(page)).toBe(8);

  // A sweep on the ground selects the pages it touches, from beside the first page once the
  // pages restored by the undo have landed.
  await gridAtRest(page);
  const from = await cell(page, 1).boundingBox();
  const to = await sheet(page, 3).boundingBox();
  if (!from || !to) throw new Error('not shown');
  await page.mouse.move(from.x - 12, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 30, { steps: 6 });
  await expect(page.locator('[data-marquee]')).toBeVisible();
  await page.mouse.up();
  await expect(selected(page)).toHaveCount(3);
  await expect(page.locator('[data-marquee]')).toHaveCount(0);

  await button(page, 'Duplicate').click();
  await expect.poll(() => pageCount(page)).toBe(11);
  // The copies follow their pages, selected.
  expect((await order(page)).slice(0, 6).filter((id) => ids.includes(id))).toEqual(ids.slice(0, 3));
  await expect(selected(page)).toHaveCount(3);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => pageCount(page)).toBe(8);

  // A click on the ground clears.
  await cell(page, 1).click();
  const ground = await grid(page).boundingBox();
  await page.mouse.click((ground?.x ?? 0) + 20, (ground?.y ?? 0) + (ground?.height ?? 0) - 120);
  await expect(selected(page)).toHaveCount(0);
});

test('every page cannot be deleted: the line says why and nothing changes', async ({ page }) => {
  await start(page);
  await toPages(page);
  await page.keyboard.press('ControlOrMeta+a');
  await expect(selected(page)).toHaveCount(8);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-notice="every-page"]')).toHaveText(
    'A document keeps at least one page.',
  );
  expect(await pageCount(page)).toBe(8);
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-notice]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(selected(page)).toHaveCount(0);
});

test('dragging a page shows the bar, the pages beside it make way, and the drop is one step', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  const grab = await centre(sheet(page, 1));
  const gap = await gutterBefore(page, 4);
  const rest = await cell(page, 4).boundingBox();
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(gap.x, gap.y, { steps: 8 });
  await expect(page.locator('[data-insertion-bar]')).toHaveAttribute('data-index', '3');
  await expect(page.locator('[data-drag-preview]')).toBeVisible();
  await expect(cell(page, 1)).toHaveAttribute('data-dragging', 'true');
  // The page after the bar steps right.
  await expect.poll(async () => (await cell(page, 4).boundingBox())?.x).toBe((rest?.x ?? 0) + 8);
  await page.mouse.up();
  await expect(page.locator('[data-insertion-bar]')).toHaveCount(0);
  await expect.poll(() => order(page)).toEqual([ids[1], ids[2], ids[0], ...ids.slice(3)]);
  // Lifting selects nothing.
  await expect(selected(page)).toHaveCount(0);
  await button(page, 'Undo').click();
  await expect.poll(() => order(page)).toEqual(ids);
});

test('keys move, select, turn and open pages', async ({ page }) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(cell(page, 3)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(() => order(page)).toEqual([ids[0], ids[2], ids[3], ids[1], ...ids.slice(4)]);
  await page.keyboard.press('r');
  await expect
    .poll(async () => {
      const box = await sheet(page, 2).boundingBox();
      return (box?.width ?? 0) > (box?.height ?? 0);
    })
    .toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => order(page)).toEqual(ids);
});

test.describe('with a finger', () => {
  test.use({ viewport: VIEWPORT.touch, hasTouch: true });

  test('a held page lifts into the selection, taps add more, a tap alone opens', async ({
    page,
  }) => {
    await start(page);
    await toPages(page);
    await finger(page, cell(page, 2), true);
    await expect(selected(page)).toHaveCount(1);
    await finger(page, cell(page, 5), false);
    await finger(page, cell(page, 6), false);
    await expect(selected(page)).toHaveCount(3);
    await finger(page, cell(page, 5), false);
    await expect(selected(page)).toHaveCount(2);
    await button(page, 'Select all').click();
    await expect(selected(page)).toHaveCount(8);
    await button(page, 'Clear selection').click();
    await expect(selected(page)).toHaveCount(0);
    await finger(page, cell(page, 5), false);
    await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '4');
  });
});

test('extract copies the selection into a new file; undo brings the document back', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  await cell(page, 2).click();
  await cell(page, 3).click({ modifiers: ['Shift'] });
  await button(page, 'Extract to a new file').click();
  await expect(page.locator('[data-title]')).toHaveText('Recto sample (extract)');
  await expect.poll(() => pageCount(page)).toBe(2);
  await button(page, 'Undo').click();
  await expect(page.locator('[data-title]')).toHaveText('Recto sample');
  await expect.poll(() => pageCount(page)).toBe(8);
});

test('insert lands at the place shown: after the selection, or at a gap a file is dropped on', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 2).click();
  const insert = button(page, 'Insert pages from a PDF');
  await insert.hover();
  await expect(page.locator('[data-insertion-bar]')).toHaveAttribute('data-index', '2');
  const chooser = page.waitForEvent('filechooser');
  await insert.click();
  await (await chooser).setFiles({
    name: 'rotated.pdf',
    mimeType: 'application/pdf',
    buffer: fixture('rotated-pages.pdf'),
  });
  await expect.poll(() => pageCount(page)).toBe(12);
  // The inserted pages are selected, after page 2.
  await expect(selected(page)).toHaveCount(4);
  expect(await selected(page).evaluateAll((els) => els.map((e) => e.ariaPosInSet))).toEqual([
    '3',
    '4',
    '5',
    '6',
  ]);
  expect((await order(page)).filter((id) => ids.includes(id))).toEqual(ids);
  await button(page, 'Undo').click();
  await expect.poll(() => pageCount(page)).toBe(8);

  await dropOnGrid(page, await gutterBefore(page, 2), 'mixed.pdf', fixture('mixed-sizes.pdf'));
  await expect.poll(() => pageCount(page)).toBe(13);
  expect(await selected(page).evaluateAll((els) => els.map((e) => e.ariaPosInSet))).toEqual([
    '2',
    '3',
    '4',
    '5',
    '6',
  ]);
  await expect(page.locator('[data-title]')).toHaveText('Recto sample');
});
