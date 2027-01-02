/**
 * The pages mode (DSN-108), against the built app: the grid opening on the page being read and
 * handing it back, its pieces on the proportion system at desktop and tablet size, selecting by
 * click, range, marquee, keys and a held finger, reordering by dragging (the bar, the pages
 * making way), rotate, delete (never every page), duplicate, extract and insert (from the file
 * dialog and by dropping a file on a gap), each undone and redone; and how the grid moves as it
 * changes (DSN-125): a dragged page lifts from its place and comes down from the preview, a
 * turned page turns on the spring and back, a copy takes off from its page and goes back into it,
 * a deleted page is turned out like a leaf before the gap closes, and back in, no
 * page crosses another on its way to the next row, many pages settle in place, an extract is simply there (DSN-151), and Escape
 * goes back to the page the grid opened on.
 *
 * The engine opens the files; nothing here waits on its pixels. Pages are told apart by their
 * cells' page ids and their shapes, not by what is drawn. A motion is read against its own
 * clock or its own keyframes, never against how many frames were painted, so a loaded machine
 * sees the same motion in fewer frames.
 */
import { readFileSync } from 'node:fs';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';

const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

const VIEWPORT = {
  pointer: { width: 1440, height: 900 },
  touch: { width: 1180, height: 820 },
} as const;

test.use({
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
/** One of the mode's tools: the offer after a deletion has an Undo too (DSN-146). */
const tool = (page: Page, name: string) =>
  page.locator('[data-piece="pages-tools"]').getByRole('button', { name, exact: true });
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
  await sampleIsIssueSeven(page);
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
      document.querySelector('[data-flying], [data-leaving]') === null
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

/** Scrolls the reader until it reads page `index` (0-based). */
async function readPage(page: Page, index: number): Promise<void> {
  await page.locator('[data-reader-viewport]').evaluate(async (el, at) => {
    while (el.getAttribute('data-current-page') !== String(at)) {
      el.scrollTop += 80;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }, index);
}

test('the grid opens on the page being read; Escape goes back to it, Enter to the focused page', async ({
  page,
}) => {
  await start(page);
  await readPage(page, 2);
  await toPages(page);
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(cell(page, 5)).toBeFocused();
  // Escape is the way back: to the page the grid opened on, not the one focused (DSN-125).
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '2');
  await expect(button(page, 'Read')).toHaveAttribute('aria-pressed', 'true');

  await toPages(page);
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '7');
});

test('Escape goes back to the page the grid opened on where it now stands, or its neighbour', async ({
  page,
}) => {
  await start(page);
  await readPage(page, 2);
  await toPages(page);
  const ids = await order(page);
  // Deleted: Escape goes to the page that followed it, wherever the focus went.
  await page.keyboard.press('Delete');
  await expect.poll(() => pageCount(page)).toBe(7);
  await page.keyboard.press('End');
  await expect(cell(page, 7)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '2');

  // Moved: Escape follows the page to its new place.
  await toPages(page);
  await expect(cell(page, 3)).toBeFocused();
  await page.keyboard.press('Alt+ArrowLeft');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect.poll(async () => (await order(page))[0]).toBe(ids[3]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-reader-viewport]')).toHaveAttribute('data-current-page', '0');
});

test('click, Shift, Ctrl and the marquee select; rotate, delete, duplicate undo and redo', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  const undo = tool(page, 'Undo');
  const redo = tool(page, 'Redo');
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

for (const size of ['pointer', 'touch'] as const) {
  test.describe(size, () => {
    test.use({ viewport: VIEWPORT[size], hasTouch: size === 'touch' });

    test('a file that is no PDF is named above the selection bar, which keeps its presses', async ({
      page,
    }) => {
      await start(page);
      await toPages(page);
      await page.keyboard.press('ControlOrMeta+a');
      const bar = page.locator('[data-piece="pages-bar"]');
      await page.waitForFunction(
        () =>
          document
            .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
            ?.inspect?.settled() === true,
      );
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(['no pdf'], 'holiday.txt', { type: 'text/plain' }));
        document.body.dispatchEvent(
          new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
        );
      });
      const line = page.locator('[data-notice="not-pdf"]');
      const top = async (of: Locator) => (await of.boundingBox())?.y ?? 0;
      const foot = async (of: Locator) => {
        const box = await of.boundingBox();
        return (box?.y ?? 0) + (box?.height ?? 0);
      };
      await expect.poll(async () => (await top(bar)) - (await foot(line))).toBe(8);

      // The mode's own line has that place: this one stands above it, and comes down as it goes.
      await button(page, 'Delete').click();
      const own = page.locator('[data-notice="every-page"]');
      await expect.poll(async () => (await top(bar)) - (await foot(own))).toBe(8);
      await expect.poll(async () => (await top(own)) - (await foot(line))).toBe(8);
      await button(page, 'Rotate').click();
      await expect(own).toHaveCount(0);
      await expect.poll(async () => (await top(bar)) - (await foot(line))).toBe(8);

      // Without the bar it stands on the edge; Escape closes it.
      await button(page, 'Clear selection').click();
      await expect.poll(async () => VIEWPORT[size].height - (await foot(line))).toBe(16);
      // The bar waits below the edge, and nothing brings the whole app up to it.
      const scrolled = page.locator('[data-stage="app"]').evaluate((el) => {
        el.scrollTop = 99;
        return el.scrollTop;
      });
      expect(await scrolled).toBe(0);
      await page.keyboard.press('Escape');
      await expect(line).toHaveCount(0);
    });
  });
}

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
  // Undone, it goes back past the two others under them (DSN-151).
  await gridAtRest(page);
  const under = await tool(page, 'Undo').evaluate(async (el: HTMLElement, id) => {
    const cell = document.querySelector<HTMLElement>(`[data-page-id="${id}"]`);
    el.click();
    while (!cell?.getAnimations().length) await new Promise((r) => requestAnimationFrame(r));
    const cells = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    return {
      under: cells.filter((c) => getComputedStyle(c).zIndex === '-1').map((c) => c.dataset.pageId),
      // The others go too, though the browser drops their transitions as they change places.
      moving: cells.filter((c) => c.getAnimations().length > 0).length,
    };
  }, ids[0]);
  expect(under).toEqual({ under: [ids[0]], moving: 3 });
  await expect.poll(() => order(page)).toEqual(ids);
  await expect(cell(page, 1)).toHaveCSS('z-index', 'auto');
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

test('Delete after a key takes the page the key went to, never one left out of sight', async ({
  page,
  hasTouch,
}) => {
  // Three rows of the eight pages do not fit: the first is out of sight at the end. With a finger
  // no side is under 600 px, or it is a phone, which has a shell of its own (DSN-141).
  await page.setViewportSize(hasTouch ? { width: 620, height: 620 } : { width: 760, height: 480 });
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 1).click();
  await page.keyboard.press('End');
  await expect(cell(page, 8)).toBeFocused();
  await expect(cell(page, 8)).toBeInViewport();
  await expect(cell(page, 1)).not.toBeInViewport();
  expect(await selected(page).evaluateAll((els) => els.map((e) => e.ariaPosInSet))).toEqual(['8']);
  await page.keyboard.press('Delete');
  await expect.poll(() => order(page)).toEqual(ids.slice(0, 7));

  // Ctrl moves the focus alone: pages that do not follow each other are chosen by keys.
  await expect(cell(page, 7)).toBeFocused();
  await page.keyboard.press('Space');
  await page.keyboard.press('ControlOrMeta+ArrowLeft');
  await page.keyboard.press('ControlOrMeta+ArrowLeft');
  await page.keyboard.press('Space');
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect.poll(() => order(page)).toEqual([...ids.slice(0, 4), ids[5]]);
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

  test('a second finger puts a dragged page back where it was', async ({ page, browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'Two fingers go through the CDP (Input.dispatchTouchEvent).',
    );
    await start(page);
    await toPages(page);
    const ids = await order(page);
    const cdp = await page.context().newCDPSession(page);
    const from = await centre(cell(page, 2));
    const to = await centre(cell(page, 4));
    const send = (type: 'touchStart' | 'touchMove', ...points: { x: number; y: number }[]) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: points.map((p, i) => ({ ...p, id: i + 1 })),
      });
    const past = { x: to.x + 40, y: to.y };
    await send('touchStart', from);
    await expect(cell(page, 2)).toHaveAttribute('data-lifted', 'true');
    for (const t of [0.2, 0.6, 1]) {
      await send('touchMove', {
        x: from.x + (past.x - from.x) * t,
        y: from.y + (past.y - from.y) * t,
      });
    }
    const bar = page.locator('[data-insertion-bar]');
    await expect(bar).toBeVisible();
    const other = await centre(cell(page, 6));
    await send('touchStart', past, other);
    await expect(bar).toHaveCount(0);
    for (const d of [10, 30, 60]) {
      await send('touchMove', { x: past.x - d, y: past.y }, { x: other.x + d, y: other.y });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await gridAtRest(page);
    expect(await order(page)).toEqual(ids);
    await expect(tool(page, 'Undo')).toBeDisabled();
  });
});

test('extract copies the selection into a new file; undo brings the document back', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  // The cells that travel: none. It is another document, not a change of this one (DSN-151).
  await page.evaluate(() => {
    const slid = new Set<string>();
    (window as unknown as { slid: Set<string> }).slid = slid;
    document.addEventListener('transitionrun', (e) => {
      const id = (e.target as HTMLElement).dataset.pageId;
      if (e.propertyName === 'transform' && id !== undefined) slid.add(id);
    });
  });
  await cell(page, 2).click();
  await cell(page, 3).click({ modifiers: ['Shift'] });
  // The pictures of the first frame that shows the new document: there, not white.
  const first = await button(page, 'Extract to a new file').evaluate(async (el: HTMLElement) => {
    const cells = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    el.click();
    while (cells().length !== 2) await new Promise((resolve) => requestAnimationFrame(resolve));
    return cells().map((c) => c.querySelector('canvas')?.dataset.state);
  });
  expect(first).not.toContain('placeholder');
  await expect(page.locator('[data-title]')).toHaveText('Recto sample (extract)');
  expect(await pageCount(page)).toBe(2);
  await gridAtRest(page);
  await tool(page, 'Undo').click();
  await expect(page.locator('[data-title]')).toHaveText('Recto sample');
  await expect.poll(() => pageCount(page)).toBe(8);
  await gridAtRest(page);
  expect(await page.evaluate(() => (window as unknown as { slid: Set<string> }).slid.size)).toBe(0);
  await expect(page.locator('[data-gone] > *')).toHaveCount(0);
});

test('a page that changes while the grid shows it is drawn again, and no other is', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const thumb = (position: number) => cell(page, position).locator('canvas[data-layer="thumb"]');
  const picture = (position: number) =>
    thumb(position).evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const drawn = (position: number) =>
    expect(thumb(position)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await drawn(1);
  const bare = await picture(1);

  await cell(page, 1).dblclick();
  await button(page, 'Edit').click();
  await page.locator('[data-piece="rail"] [data-tool="pen"]').click();
  const sheetBox = await page.locator('[data-page-index="0"]').boundingBox();
  if (!sheetBox) throw new Error('not shown');
  const at = (x: number, y: number) =>
    [sheetBox.x + sheetBox.width * x, sheetBox.y + sheetBox.height * y] as const;
  await page.mouse.move(...at(0.2, 0.3));
  await page.mouse.down();
  await page.mouse.move(...at(0.8, 0.5), { steps: 12 });
  await page.mouse.up();
  await expect(page.locator('[data-mark-layer="0"][data-ink]:not([data-ink=""])')).toHaveCount(1);
  await toPages(page);
  await expect.poll(() => picture(1)).not.toBe(bare);
  await drawn(1);
  const marked = await picture(1);

  // An extracted page is given its marks after it is shown.
  await cell(page, 1).click();
  await button(page, 'Extract to a new file').click();
  await expect(page.locator('[data-title]')).toHaveText('Recto sample (extract)');
  await gridAtRest(page);
  await expect.poll(() => picture(1)).toBe(marked);
  await tool(page, 'Undo').click();
  await expect(page.locator('[data-title]')).toHaveText('Recto sample');
  await gridAtRest(page);
  const shown = await cell(page, 1).evaluate(
    (el) => el.parentElement?.querySelectorAll('canvas[data-layer="thumb"]').length ?? 0,
  );
  expect(shown).toBeGreaterThan(3);
  await expect(page.locator('canvas[data-layer="thumb"][data-state="rendered"]')).toHaveCount(
    shown,
  );

  // The mark undone here goes from its page's picture; the pages beside it are left as they are.
  await page.evaluate(() => {
    const redrawn: string[] = [];
    (window as unknown as { redrawn: string[] }).redrawn = redrawn;
    const context = CanvasRenderingContext2D.prototype;
    const draw = Reflect.get(context, 'drawImage') as (...args: unknown[]) => void;
    context.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      const { canvas } = this;
      const position = canvas.closest('[role="option"]')?.getAttribute('aria-posinset');
      if (canvas.dataset.layer === 'thumb') redrawn.push(position ?? 'none');
      draw.apply(this, args);
    };
  });
  await tool(page, 'Undo').click();
  await expect.poll(() => picture(1)).toBe(bare);
  const redrawn = await page.evaluate(() => (window as unknown as { redrawn: string[] }).redrawn);
  expect(new Set(redrawn)).toEqual(new Set(['1']));
});

test('insert lands at the place shown: after the selection, or at a gap a file is dropped on', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 2).click();
  const insert = button(page, 'Insert pages');
  await insert.hover();
  await expect(page.locator('[data-insertion-bar]')).toHaveAttribute('data-index', '2');
  const chooser = page.waitForEvent('filechooser');
  await insert.click();
  await page.getByRole('menuitem', { name: 'PDF or photos' }).click();
  // Its place stays shown while the file is chosen.
  await expect(page.locator('[data-insertion-bar]')).toHaveAttribute('data-index', '2');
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
  await tool(page, 'Undo').click();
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

test('photos chosen with a PDF become pages where the first of them stood, in one step', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 1).click();
  const photo = { mimeType: 'image/png', buffer: await page.screenshot() };
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Insert pages').click();
  await page.getByRole('menuitem', { name: 'PDF or photos' }).click();
  await (await chooser).setFiles([
    { name: 'first.png', ...photo },
    { name: 'text.pdf', mimeType: 'application/pdf', buffer: fixture('simple-text.pdf') },
    { name: 'second.png', ...photo },
  ]);
  // Two photos and the three pages of the file, after page 1.
  await expect.poll(() => pageCount(page)).toBe(ids.length + 5);
  await expect(selected(page)).toHaveCount(5);
  await tool(page, 'Undo').click();
  await expect.poll(() => order(page)).toEqual(ids);

  await dropOnGrid(page, await gutterBefore(page, 2), 'broken.png', Buffer.from('no picture'));
  await expect(page.getByText('broken.png could not be inserted.')).toBeVisible();
  expect(await order(page)).toEqual(ids);
});

test('files inserted one after another keep their order, over an undo and a redo too', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 1).click();
  const insert = button(page, 'Insert pages');
  /** Inserts a file and answers with the pages it brought. */
  const add = async (name: string): Promise<string[]> => {
    const had = await order(page);
    const chooser = page.waitForEvent('filechooser');
    await insert.click();
    await page.getByRole('menuitem', { name: 'PDF or photos' }).click();
    await (await chooser).setFiles({ name, mimeType: 'application/pdf', buffer: fixture(name) });
    await expect.poll(() => pageCount(page)).toBeGreaterThan(had.length);
    await expect(insert).toBeEnabled();
    return (await order(page)).filter((id) => !had.includes(id));
  };
  const [first, ...rest] = ids;
  const a = await add('simple-text.pdf');
  const b = await add('rotated-pages.pdf');
  expect([a.length, b.length]).toEqual([3, 4]);
  expect(await order(page)).toEqual([first, ...a, ...b, ...rest]);

  // With the last one undone, the next lands in its place.
  await tool(page, 'Undo').click();
  await expect.poll(() => order(page)).toEqual([first, ...a, ...rest]);
  const c = await add('mixed-sizes.pdf');
  expect(await order(page)).toEqual([first, ...a, ...c, ...rest]);

  // Undone and redone it is as inserted, and the next follows it.
  await tool(page, 'Undo').click();
  await expect.poll(() => order(page)).toEqual([first, ...a, ...rest]);
  await tool(page, 'Redo').click();
  await expect(selected(page)).toHaveCount(c.length);
  const d = await add('rotated-pages.pdf');
  expect(await order(page)).toEqual([first, ...a, ...c, ...d, ...rest]);
});

// ---------------------------------------------------------------------------------------------
// How the grid moves as it changes (DSN-125)

/** The turn's and the lift's spring: critically damped, 0.45 s (the page flights'). */
const OMEGA = (2 * Math.PI) / 0.45;

interface Frame {
  readonly t: number;
  readonly boxes: Record<string, Drawn | null>;
}

interface Drawn {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly opacity: number;
  /** The element's own `rotate`, degrees. */
  readonly angle: number;
  /** Seconds into its turn (a script animation of `rotate`), if one runs this frame. */
  readonly clock: number | null;
  /** How many still copies of pages that left stand over the grid. */
  readonly gone: number;
}

/** Samples, every frame until `stopFrames`, the boxes of `selectors` (name → CSS selector). */
async function sampleFrames(page: Page, selectors: Record<string, string>): Promise<void> {
  await page.evaluate((selectors) => {
    const w = window as unknown as { __frames: Frame[]; __sampling: boolean };
    w.__frames = [];
    w.__sampling = true;
    const frame = (t: number) => {
      const boxes: Frame['boxes'] = {};
      for (const [name, selector] of Object.entries(selectors)) {
        const el = document.querySelector(selector);
        if (!el) {
          boxes[name] = null;
          continue;
        }
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const turn = el
          .getAnimations()
          .find(
            (a) =>
              a.effect instanceof KeyframeEffect && 'rotate' in (a.effect.getKeyframes()[0] ?? {}),
          );
        const at = turn?.effect?.getComputedTiming().localTime;
        boxes[name] = {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          opacity: Number(style.opacity),
          angle: Number.parseFloat(style.rotate) || 0,
          clock: at === null || at === undefined ? null : Number(at) / 1000,
          gone: document.querySelectorAll('[data-gone] > *').length,
        };
      }
      w.__frames.push({ t, boxes });
      if (w.__sampling) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, selectors);
}

async function stopFrames(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[]; __sampling: boolean };
    w.__sampling = false;
    return w.__frames;
  });
}

/** The share of the way a critically damped spring of `omega` still has to go at `t` s. */
const left = (t: number) => (1 + OMEGA * t) * Math.exp(-OMEGA * t);

/**
 * Records, as each starts, the transitions of the grid's cells and sheets: the page, the
 * property, and its first and last keyframes. Read with `transitions()`.
 */
async function recordTransitions(page: Page): Promise<void> {
  await grid(page).evaluate((el: HTMLElement) => {
    const w = window as unknown as { __transitions: unknown[] };
    w.__transitions = [];
    el.addEventListener('transitionrun', (event: TransitionEvent) => {
      const property = event.propertyName;
      const target = event.target as HTMLElement;
      const id = target.closest<HTMLElement>('[data-page-id]')?.dataset.pageId;
      const run = target
        .getAnimations()
        .find((a) => (a as { transitionProperty?: string }).transitionProperty === property);
      const keys: Record<string, unknown>[] =
        run?.effect instanceof KeyframeEffect ? run.effect.getKeyframes() : [];
      const value = (key: Record<string, unknown> | undefined) => {
        const v = key?.[property];
        return typeof v === 'string' ? v : '';
      };
      w.__transitions.push({
        id,
        sheet: target.hasAttribute('data-sheet'),
        property,
        from: value(keys[0]),
        to: value(keys.at(-1)),
      });
    });
  });
}

interface Transition {
  readonly id: string | undefined;
  readonly sheet: boolean;
  readonly property: string;
  readonly from: string;
  readonly to: string;
}

const transitions = (page: Page) =>
  page.evaluate(() => (window as unknown as { __transitions: Transition[] }).__transitions);

/** The x and y of every `translate(x, y)` in a transform, added up; `scale(k)` as k. */
function parseTransform(value: string): { x: number; y: number; scale: number } {
  let x = 0;
  let y = 0;
  for (const m of value.matchAll(/translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/g)) {
    x += Number(m[1]);
    y += Number(m[2] ?? 0);
  }
  const scale = /scale\(([-\d.]+)/.exec(value);
  return { x, y, scale: scale ? Number(scale[1]) : 1 };
}

test('a dragged page lifts from its place and comes down from the preview into its cell', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const id = await cell(page, 1).getAttribute('data-page-id');
  const from = await sheet(page, 1).boundingBox();
  if (!from || !id) throw new Error('not shown');
  await recordTransitions(page);
  await sampleFrames(page, { preview: '[data-drag-preview]' });
  const grab = await centre(sheet(page, 1));
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 12, grab.y + 4);
  await expect(page.locator('[data-drag-preview]')).toBeVisible();
  const gap = await gutterBefore(page, 4);
  await page.mouse.move(gap.x, gap.y, { steps: 8 });
  await expect(page.locator('[data-insertion-bar]')).toHaveAttribute('data-index', '3');
  // The preview at rest under the pointer, before the drop.
  await expect
    .poll(() => page.locator('[data-drag-preview]').evaluate((el) => el.getAnimations().length))
    .toBe(0);
  const held = await page.locator('[data-drag-preview]').boundingBox();
  const frames = await stopFrames(page);
  await page.mouse.up();
  await gridAtRest(page);

  // It lifts from where the page stood: its first frame is the page's own box, and no frame
  // shows it anywhere else first (the top left corner, before it was placed).
  const shown = frames.flatMap((f) => (f.boxes.preview ? [f.boxes.preview] : []));
  const first = shown[0];
  expect(first).toBeTruthy();
  expect(Math.abs((first?.x ?? 0) - from.x)).toBeLessThanOrEqual(2);
  expect(Math.abs((first?.y ?? 0) - from.y)).toBeLessThanOrEqual(2);
  expect(Math.abs((first?.w ?? 0) - from.width)).toBeLessThanOrEqual(2);
  expect(shown.every((b) => b.x > 8 || b.y > 8)).toBe(true);

  // It comes down from the preview: the page's cell starts where the preview held it, its sheet
  // at the preview's size, and eases into its new place.
  if (!held) throw new Error('no preview');
  const landed = await sheet(page, 3).boundingBox();
  expect(await cell(page, 3).getAttribute('data-page-id')).toBe(id);
  if (!landed) throw new Error('not shown');
  // The last ones: before the drop the page may have stepped aside for the bar.
  const runs = (await transitions(page)).filter((r) => r.id === id).reverse();
  const slide = runs.find((r) => !r.sheet && r.property === 'transform');
  const grow = runs.find((r) => r.sheet && r.property === 'transform');
  expect(slide && grow).toBeTruthy();
  const a = parseTransform(slide?.from ?? '');
  const b = parseTransform(slide?.to ?? '');
  const scale = parseTransform(grow?.from ?? '').scale;
  expect(Math.abs(scale - held.width / landed.width)).toBeLessThan(0.02);
  const startX = landed.x + landed.width / 2 + (a.x - b.x);
  const startY = landed.y + landed.height / 2 + (a.y - b.y);
  expect(Math.abs(startX - (held.x + held.width / 2))).toBeLessThanOrEqual(2);
  expect(Math.abs(startY - (held.y + held.height / 2))).toBeLessThanOrEqual(2);
});

test('a turned page turns on the spring, and undo turns it back the same way', async ({ page }) => {
  await start(page);
  await toPages(page);
  const id = await cell(page, 2).getAttribute('data-page-id');
  const target = `[data-page-id="${id}"] [data-sheet]`;
  await cell(page, 2).click();
  const upright = await sheet(page, 2).boundingBox();
  if (!upright) throw new Error('not shown');

  for (const [action, from] of [
    ['Rotate', -90],
    ['Undo', 90],
  ] as const) {
    const before = await sheet(page, 2).boundingBox();
    await sampleFrames(page, { sheet: target });
    await button(page, action).click();
    await gridAtRest(page);
    const frames = (await stopFrames(page)).flatMap((f) => (f.boxes.sheet ? [f.boxes.sheet] : []));
    // The page changes shape only while it turns: no frame shows it in its new shape unturned
    // before the turn has run.
    const changed = frames.findIndex(
      (b) => Math.abs(b.w - (before?.width ?? 0)) > 1 || Math.abs(b.h - (before?.height ?? 0)) > 1,
    );
    expect(changed).toBeGreaterThanOrEqual(0);
    expect(frames[changed]?.clock, `frame ${changed} of ${action}`).not.toBeNull();
    // It turns from the old way round to the new on the spring, read against its own clock.
    const turning = frames.filter((b) => b.clock !== null);
    expect(turning.length).toBeGreaterThan(0);
    for (const b of turning) {
      expect(
        Math.abs(b.angle - from * left(b.clock ?? 0)),
        `${action} at ${b.clock}`,
      ).toBeLessThanOrEqual(2);
    }
    expect(frames.at(-1)?.angle).toBe(0);
  }
  // Back as it was.
  const after = await sheet(page, 2).boundingBox();
  expect(Math.abs((after?.width ?? 0) - upright.width)).toBeLessThanOrEqual(1);
  expect(Math.abs((after?.height ?? 0) - upright.height)).toBeLessThanOrEqual(1);
});

test('under reduced motion a turned page does not turn: it fades in its new shape', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await toPages(page);
  const id = await cell(page, 2).getAttribute('data-page-id');
  await cell(page, 2).click();
  await sampleFrames(page, { sheet: `[data-page-id="${id}"] [data-sheet]` });
  await button(page, 'Rotate').click();
  await gridAtRest(page);
  const frames = (await stopFrames(page)).flatMap((f) => (f.boxes.sheet ? [f.boxes.sheet] : []));
  expect(frames.every((b) => b.angle === 0)).toBe(true);
  expect(frames.some((b) => b.opacity < 1)).toBe(true);
  expect(frames.at(-1)?.opacity).toBe(1);
});

test('a copy takes off from its page and fades in; undone, it goes back into it', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 2).click();
  const page2 = await cell(page, 2).boundingBox();
  await recordTransitions(page);
  await sampleFrames(page, { copy: '[role="option"][aria-posinset="3"]' });
  await button(page, 'Duplicate').click();
  await expect.poll(() => pageCount(page)).toBe(9);
  await gridAtRest(page);
  const frames = await stopFrames(page);
  const copy = (await order(page))[2];
  expect(ids).not.toContain(copy);
  // It slides from its page's place to its own...
  const slide = (await transitions(page)).find(
    (r) => r.id === copy && !r.sheet && r.property === 'transform',
  );
  expect(slide).toBeTruthy();
  const a = parseTransform(slide?.from ?? '');
  const b = parseTransform(slide?.to ?? '');
  const placed = await cell(page, 3).boundingBox();
  expect(Math.abs((placed?.x ?? 0) + (a.x - b.x) - (page2?.x ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
  // ...and fades in: its first frame in the grid is not at full strength.
  const first = frames.find((f) => f.boxes.copy && f.boxes.copy.opacity < 1);
  expect(first).toBeTruthy();

  // Undone, a still copy of it stands over the grid as the page goes, and then is gone.
  await sampleFrames(page, { first: '[role="option"][aria-posinset="1"]' });
  await tool(page, 'Undo').click();
  await expect.poll(() => pageCount(page)).toBe(8);
  await expect(page.locator('[data-gone] > *')).toHaveCount(0);
  const leaving = await stopFrames(page);
  expect(leaving.some((f) => (f.boxes.first?.gone ?? 0) > 0)).toBe(true);
  expect(await order(page)).toEqual(ids);
});

/** A moment of the grid's motion, on its animations' own clock. */
interface Moment {
  readonly t: number;
  /** The leaf's width, and the left edge of the page after it, client px. */
  readonly width: number;
  readonly next: number;
  /** The deepest that any two sheets lie over each other, px. */
  readonly over: number;
}

/**
 * Presses `action` and reads the grid at every 10 ms of its motion: the `leaf` (a selector), the
 * page `after` it, and every sheet against every other. The animations are held and set to each
 * time, so no frame's timing matters. Then lets them end.
 */
async function motionOf(
  action: Locator,
  leaf: string,
  after: string,
): Promise<{ moments: Moment[]; opaque: boolean; marks: number; copies: number }> {
  return action.evaluate(
    async (el: HTMLElement, { leaf, after }) => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const find = () => document.querySelector<HTMLElement>(leaf);
      el.click();
      while (!find()?.getAnimations().length) await frame();
      const sheet = find();
      const next = document.querySelector(`[data-page-id="${after}"] [data-sheet]`);
      const cell = sheet?.parentElement;
      if (!sheet || !next || !cell) throw new Error('not shown');
      const cells = [...document.querySelectorAll('[role="option"], [data-gone] > *')];
      const sheets = cells.flatMap((c) => c.querySelector(':scope > div') ?? []);
      const all = cells.flatMap((c) => c.getAnimations({ subtree: true }));
      const moments: Moment[] = [];
      let opaque = true;
      for (const a of all) a.pause();
      for (let t = 0; t <= 400; t += 10) {
        for (const a of all) a.currentTime = t;
        const boxes = sheets.map((s) => s.getBoundingClientRect());
        let over = 0;
        for (const [i, a] of boxes.entries())
          for (const b of boxes.slice(i + 1))
            over = Math.max(
              over,
              Math.min(
                Math.min(a.right, b.right) - Math.max(a.left, b.left),
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
              ),
            );
        moments.push({
          t,
          width: sheet.getBoundingClientRect().width,
          next: next.getBoundingClientRect().left,
          over,
        });
        opaque &&=
          getComputedStyle(sheet).opacity === '1' && getComputedStyle(cell).opacity === '1';
      }
      const marks = [...cell.children].filter(
        (el) => el !== sheet && getComputedStyle(el).opacity !== '0',
      ).length;
      const copies = document.querySelectorAll('[data-gone] > *').length;
      for (const a of all) a.finish();
      return { moments, opaque, marks, copies };
    },
    { leaf, after },
  );
}

test('a deleted page is turned out before the gap closes, and an undo turns it back in', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  const [, second = '', third = ''] = ids;
  await cell(page, 2).click();
  await gridAtRest(page);
  const place = await sheet(page, 2).boundingBox();
  const width = place?.width ?? 0;

  // The last page goes over to the first row as the gap closes.
  expect(Number(await grid(page).getAttribute('data-columns'))).toBe(7);
  const out = await motionOf(button(page, 'Delete'), '[data-gone] > * > div', third);
  // Whole at first, on edge at the end, never faded, and its number and ring gone at once...
  expect(out.moments[0]?.width).toBeCloseTo(width, 0);
  expect(out.moments.at(-1)?.width).toBeLessThan(1);
  expect(out.opaque).toBe(true);
  expect(out.marks).toBe(0);
  // (With it over the grid, the last page's copy going out of its row.)
  expect(out.copies).toBe(2);
  // ...and at no moment does a page lie on another, though they set off before the leaf is gone.
  for (const m of out.moments) expect(m.over, `at ${m.t} ms`).toBeLessThan(1);
  expect(out.moments.some((m) => m.width > 10 && m.next < (out.moments[0]?.next ?? 0) - 10)).toBe(
    true,
  );
  await expect(page.locator('[data-gone] > *')).toHaveCount(0);
  await gridAtRest(page);
  expect(Math.abs(((await sheet(page, 2).boundingBox())?.x ?? 0) - (place?.x ?? 0))).toBeLessThan(
    1,
  );

  // Back by the offer's Undo (DSN-146), the reverse way.
  const undo = page.locator('[data-offer]').getByRole('button', { name: 'Undo' });
  const back = await motionOf(undo, `[data-page-id="${second}"] [data-sheet]`, third);
  expect(back.moments[0]?.width).toBeLessThan(1);
  expect(back.moments.at(-1)?.width).toBeCloseTo(width, 0);
  expect(back.opaque).toBe(true);
  expect(back.copies).toBe(1);
  for (const m of back.moments) expect(m.over, `at ${m.t} ms`).toBeLessThan(1);
  await gridAtRest(page);
  expect(await order(page)).toEqual(ids);
  await expect(cell(page, 2).locator('span')).toHaveCSS('opacity', '1');
});

test('pages that would go farther than half a row do not travel: they settle in their places', async ({
  page,
}) => {
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 2).click();
  await cell(page, 5).click({ modifiers: ['Shift'] });
  await gridAtRest(page);
  /** How far the last page is drawn from its new place just after `action`, and what fades. */
  const after = (action: Locator) =>
    action.evaluate(async (el: HTMLElement, last) => {
      const cell = document.querySelector<HTMLElement>(`[data-page-id="${last}"]`);
      if (!cell) throw new Error('not shown');
      const before = cell.style.transform;
      el.click();
      while (cell.style.transform === before)
        await new Promise((resolve) => requestAnimationFrame(resolve));
      const drawn = new DOMMatrixReadOnly(getComputedStyle(cell).transform);
      const place = new DOMMatrixReadOnly(cell.style.transform);
      const fades = cell.querySelector('[data-sheet]')?.getAnimations() ?? [];
      return {
        off: Math.hypot(drawn.e - place.e, drawn.f - place.f),
        fades: fades.some(
          (a) => 'opacity' in ((a.effect as KeyframeEffect).getKeyframes()[0] ?? {}),
        ),
        number: getComputedStyle(cell.querySelector('span') as Element).opacity,
      };
    }, ids[7]);
  const still = { off: 0, fades: true, number: '1' };
  expect(await after(button(page, 'Delete'))).toEqual(still);
  await gridAtRest(page);
  expect(await order(page)).toEqual([ids[0], ...ids.slice(5)]);
  expect(await after(tool(page, 'Undo'))).toEqual(still);
  await gridAtRest(page);
  expect(await order(page)).toEqual(ids);
  // Nothing is left under them.
  await expect(page.locator('[data-under] > *')).toHaveCount(0);
});

test('under reduced motion a deleted page is simply gone, and back at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await start(page);
  await toPages(page);
  const ids = await order(page);
  await cell(page, 2).click();
  /** What moved or was left over the grid just after `action`. */
  const after = (action: Locator) =>
    action.evaluate(async (el: HTMLElement) => {
      const count = () => document.querySelector('[role="option"]')?.getAttribute('aria-setsize');
      const before = count();
      el.click();
      while (count() === before) await new Promise((resolve) => requestAnimationFrame(resolve));
      const cells = [...document.querySelectorAll('[role="option"]')];
      return (
        document.querySelectorAll('[data-gone] > *').length +
        cells.flatMap((c) => c.getAnimations({ subtree: true })).length
      );
    });
  expect(await after(button(page, 'Delete'))).toBe(0);
  expect(await order(page)).toEqual(ids.filter((_, i) => i !== 1));
  expect(await after(tool(page, 'Undo'))).toBe(0);
  expect(await order(page)).toEqual(ids);
});
