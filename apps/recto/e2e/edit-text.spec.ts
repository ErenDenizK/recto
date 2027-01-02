/**
 * Edit text (DSN-109), against the built app: the mode pill's middle button opens the edit mode
 * with its rail (every tool shown, only edit text working), a paragraph opens under a press and
 * from the keyboard, typed Turkish letters the font lacks are said in one line, Escape commits,
 * undo and redo step through the edit one action at a time, and reading again keeps it. The rail
 * and a pressed paragraph answer in the next frame, the edit mode's code and the engine behind
 * them; refused text says why only when it is pressed (DSN-124).
 *
 * Edit text is the engine's work (its paragraphs, its dry run, its writes), so this spec runs it.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';
import { rawPdf } from './raw-pdf';

const FIXTURE = new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url);

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

const targets = (page: Page) => page.locator('[data-edit-target]');
const heading = (page: Page) => page.getByRole('button', { name: /^Edit text: Working with PDF/ });
const rail = (page: Page) => page.locator('[data-piece="rail"]');
const editor = (page: Page) => page.locator('[data-edit-editor]');

/**
 * Opens the fixture (or `bytes`) by a drop, as a drag from the desktop would, and waits for its
 * first page.
 */
async function openFixture(page: Page, bytes: Buffer = readFileSync(FIXTURE)): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([bytes], 'markdown-source.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

/** What a frame record reads: the rail's left edge, or the pressed block and the editor. */
type Probe = 'rail' | 'press';

/**
 * From the next `event` (a press, or a click) on, the page records what `probe` reads in each of
 * `frames` frames; `recorded` reads them once they are all in.
 */
async function recordFrames(
  page: Page,
  probe: Probe,
  frames: number,
  event: 'pointerdown' | 'click' = 'pointerdown',
): Promise<void> {
  await page.evaluate(
    ({ probe, frames, event }) => {
      const w = window as unknown as { __frames?: unknown[] };
      const read = () => {
        if (probe === 'rail') {
          return document.querySelector('[data-piece="rail"]')?.getBoundingClientRect().x ?? null;
        }
        const pressed = document.querySelector('[data-edit-target][data-pressed]');
        return {
          pressed: pressed !== null,
          outlined: pressed !== null && getComputedStyle(pressed).boxShadow !== 'none',
          editor: document.querySelector('[data-edit-editor]') !== null,
        };
      };
      w.__frames = [];
      window.addEventListener(
        event,
        () => {
          const step = () => {
            w.__frames?.push(read());
            if ((w.__frames?.length ?? 0) < frames) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        },
        { capture: true, once: true },
      );
    },
    { probe, frames, event },
  );
}

async function recorded<T>(page: Page, frames: number): Promise<T[]> {
  await page.waitForFunction(
    (count) => ((window as unknown as { __frames?: unknown[] }).__frames?.length ?? 0) >= count,
    frames,
  );
  return page.evaluate(() => (window as unknown as { __frames: T[] }).__frames);
}

/**
 * Holds every message to the engine's workers from `hold()` until `release()`: the engine then
 * answers nothing, as on a slow machine, for as long as the test needs.
 */
async function holdableEngine(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const post = Object.getOwnPropertyDescriptor(Worker.prototype, 'postMessage')?.value as (
      this: Worker,
      ...args: Parameters<Worker['postMessage']>
    ) => void;
    const held: [Worker, Parameters<Worker['postMessage']>][] = [];
    const w = window as unknown as { __hold: boolean; __release: () => void };
    w.__hold = false;
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const call = args as Parameters<Worker['postMessage']>;
      if (w.__hold) held.push([this, call]);
      else post.apply(this, call);
    } as Worker['postMessage'];
    w.__release = () => {
      w.__hold = false;
      for (const [worker, call] of held.splice(0)) post.apply(worker, call);
    };
  });
}

/** The committed editor is gone once the page shows the change. */
async function committed(page: Page): Promise<void> {
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
}

test('the edit mode shows every tool, and every one is enabled', async ({ page }) => {
  await openFixture(page);
  await expect(rail(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(rail(page)).toBeVisible();

  const tools = rail(page).locator('[data-tool]');
  await expect(tools).toHaveCount(10);
  const text = rail(page).locator('[data-tool="text"]');
  await expect(text).toHaveAttribute('aria-pressed', 'true');
  await expect(text).toBeEnabled();
  for (const tool of await tools.all()) await expect(tool).toBeEnabled();
  // Nothing to undo yet: opening the file is not an edit.
  await expect(rail(page).getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(rail(page).getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0);
});

test('the rail slides in from the next frame while the edit code loads; a tool pressed then comes on', async ({
  page,
}) => {
  await openFixture(page);
  // Code loaded from here on (the edit mode's) is held back until the test lets it load.
  let holding = true;
  const held: (() => void)[] = [];
  await page.route(/\/assets\/[^/]+\.js$/, (route) => {
    if (holding) held.push(() => void route.continue());
    else void route.continue();
  });
  await recordFrames(page, 'rail', 6, 'click');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const xs = await recorded<number | null>(page, 6);
  // In the DOM by the second frame after the click, and moving from there.
  expect(xs[1]).not.toBeNull();
  expect(xs.at(-1) ?? -Infinity).toBeGreaterThan(xs[1] ?? Infinity);
  await expect.poll(() => held.length).toBeGreaterThan(0);

  // A tool pressed before the code has loaded is the one that comes on once it has.
  const image = rail(page).locator('[data-tool="image"]');
  await image.click();
  await expect(rail(page).locator('[data-tool="text"]')).toHaveAttribute('aria-pressed', 'true');
  holding = false;
  for (const go of held.splice(0)) go();
  await expect(image).toHaveAttribute('aria-pressed', 'true');
  await expect(rail(page).locator('[data-tool="text"]')).toHaveAttribute('aria-pressed', 'false');
});

test('a pressed paragraph is outlined in the next frame, and what is typed before it opens is kept', async ({
  page,
}) => {
  await holdableEngine(page);
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');

  // The engine answers nothing from here: the editor cannot open yet.
  await page.evaluate(() => {
    (window as unknown as { __hold: boolean }).__hold = true;
  });
  await recordFrames(page, 'press', 3);
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  const frames = await recorded<{ outlined: boolean; pressed: boolean; editor: boolean }>(page, 3);
  expect(frames[0]).toEqual({ outlined: true, pressed: true, editor: false });
  await page.keyboard.type('XY');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Z');
  await expect(editor(page)).toHaveCount(0);

  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  const field = page.locator('[data-edit-field]');
  await expect(field).toBeFocused({ timeout: 20_000 });
  await expect(field).toHaveValue(/^Test fixtures are small[^]*XZ$/);
  await expect(page.locator('[data-edit-target][data-pressed]')).toHaveCount(0);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`with a mouse, a pressed paragraph looks unlike a pointed one (${scheme})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await holdableEngine(page);
    await openFixture(page);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
    await expect(body).toBeVisible({ timeout: 30_000 });
    const box = await body.boundingBox();
    if (!box) throw new Error('The paragraph has no box');
    const look = () =>
      body.evaluate((el) => {
        const style = getComputedStyle(el);
        return `${style.backgroundColor} | ${style.boxShadow}`;
      });
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(at.x, at.y);
    // Pointed at: the quiet outline, over the paper as it is.
    await expect.poll(look).toMatch(/^rgba\(0, 0, 0, 0\) \| .*1px/);
    const pointed = await look();
    // The engine answers nothing from here: the caret cannot come yet, the press answers alone.
    await page.evaluate(() => {
      (window as unknown as { __hold: boolean }).__hold = true;
    });
    await page.mouse.down();
    await expect(body).toHaveAttribute('data-pressed');
    // Pressed: the deeper wash under the open editor's outline, on the paper by day and by night.
    await expect.poll(look).toMatch(/^rgba\(11, 26, 46, 0\.13\) \| /);
    expect(await look()).not.toBe(pointed);
    await page.mouse.up();
    await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
    await expect(page.locator('[data-edit-field]')).toBeFocused({ timeout: 20_000 });
  });
}

test('a heading takes Turkish letters, commits, undoes, redoes and stays', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });

  // A press at the heading's end puts the caret there.
  const box = await heading(page).boundingBox();
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' ğşıİ');
  // The heading's font has none of them: one line says which, and the face they are set in.
  await expect(page.locator('[data-edit-note]')).toContainText('This font has no');
  await expect(page.locator('[data-edit-preview]')).toBeVisible();
  // The line stands in the frame's bottom band, over none of the page's text (DSN-109).
  // The pill rises into place (DSN-119): read it once the stage is still.
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
  const note = await page.locator('[data-piece="edit"]').boundingBox();
  if (!note) throw new Error('The note has no box');
  expect(note.y + note.height).toBe(900 - 16);
  const covered = await targets(page).evaluateAll(
    (els, n) =>
      els
        .map((el) => el.getBoundingClientRect())
        .filter(
          (b) =>
            b.left < n.x + n.width && b.right > n.x && b.top < n.y + n.height && b.bottom > n.y,
        ).length,
    note,
  );
  expect(covered).toBe(0);
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');

  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await page.keyboard.press('Control+Shift+Z');
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');
  await expect(redo).toBeDisabled();

  // Reading again keeps the edit; coming back finds it.
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');
});

test('a line that ends in a hyphen opens with it, and takes a word (TXT-37)', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const box = await heading(page).boundingBox({ timeout: 30_000 });
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' NOW');
  await page.keyboard.press('Escape');
  await committed(page);

  // The heading now runs into the paragraph, which opens line by line.
  const paragraph = page.getByRole('button', { name: /^Edit text: Test fixtures are/ });
  const at = await paragraph.boundingBox();
  if (!at) throw new Error('The paragraph has no box');
  await page.mouse.click(at.x + 250, at.y + 24);
  await expect(editor(page)).toBeFocused();
  const words = 'Test fixtures are small PDF files with known content. Each one is gener-';
  await expect(editor(page)).toHaveValue(words);
  const from = words.indexOf('small');
  await editor(page).evaluate(
    (el, [start, end]) => (el as HTMLInputElement).setSelectionRange(start, end),
    [from, from + 'small'.length] as const,
  );
  await page.keyboard.type('tiny');
  await page.keyboard.press('Escape');
  // Written, not refused; what follows the word stands as it was, hyphen and all.
  await committed(page);
  await page.mouse.click(at.x + 400, at.y + 24);
  await expect(editor(page)).toHaveValue(/PDF files with known content\. Each one is gener-$/);
});

/** A frame of typing: the preview over the page, in device px, and the right edge of what is open. */
interface TypedFrame {
  /** The preview's bitmap less the room it is laid in, and its place on the page. */
  readonly size: readonly [number, number];
  readonly place: readonly [number, number];
  readonly right: number;
}

test('a dictionary entry keeps to its column in every frame typed, drawn pixel on pixel (DSN-139)', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const viewport = page.locator('[data-reader-viewport]');
  const zoom = async () => Number(await viewport.getAttribute('data-zoom'));
  const entry = page.getByRole('button', { name: /^Edit text: dord \(/ });
  const sheet = page.locator('[data-page-index="3"]');

  // 100 %, a fractional zoom, and 200 % or the step after it.
  for (const least of [1, 1.2, 2]) {
    while ((await zoom()) < least) {
      const was = await zoom();
      await page.keyboard.press('Control+=');
      await expect.poll(zoom).toBeGreaterThan(was);
    }
    // The fourth page comes into the document as the reader nears it.
    await expect
      .poll(async () => {
        if ((await sheet.count()) === 0) await viewport.evaluate((el) => el.scrollBy(0, 400));
        return sheet.count();
      })
      .toBe(1);
    await expect(entry).toBeAttached({ timeout: 30_000 });
    await entry.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(sheet.locator('canvas[data-layer="page"]')).toHaveAttribute(
      'data-state',
      'rendered',
      { timeout: 30_000 },
    );
    // Its first word, once the page holds still.
    const word = { x: 16, y: 10 };
    await entry.click({ position: word });
    await expect(page.locator('[data-edit-field]')).toBeFocused({ timeout: 20_000 });
    await editor(page).dblclick({ position: word });

    await page.evaluate(() => {
      const w = window as unknown as { __typed: TypedFrame[]; __typing: boolean };
      w.__typed = [];
      w.__typing = true;
      const read = () => {
        const preview = document.querySelector<HTMLCanvasElement>('[data-edit-preview]');
        const editor = document.querySelector('[data-edit-editor]');
        // Not laid yet: nothing of it is seen.
        if (preview && !preview.hidden && editor) {
          const under = document
            .querySelector('[data-page-index="3"] canvas[data-layer="page"]')
            ?.getBoundingClientRect();
          const r = preview.getBoundingClientRect();
          w.__typed.push({
            size: [r.width - preview.width, r.height - preview.height],
            place: [r.left - (under?.left ?? NaN), r.top - (under?.top ?? NaN)],
            right: Math.max(r.right, editor.getBoundingClientRect().right),
          });
        }
      };
      const frame = () => {
        read();
        if (w.__typing) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      // As a new bitmap is drawn, too: a frame may be shown right after it.
      const preview = document.querySelector('[data-edit-preview]');
      if (preview) new MutationObserver(read).observe(preview, { attributeFilter: ['width'] });
    });
    const preview = page.locator('[data-edit-preview]');
    const height = () => preview.evaluate((el: HTMLCanvasElement) => el.height);
    await page.keyboard.type('D o', { delay: 60 });
    await expect(preview).toBeVisible();
    // Then a line more than there were: the preview grows.
    const was = await height();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect.poll(height).toBeGreaterThan(was);

    const { frames, next } = await page.evaluate(() => {
      const w = window as unknown as { __typed: TypedFrame[]; __typing: boolean };
      w.__typing = false;
      // Where the next column starts: its paragraph is the nearest one right of the entry.
      const lefts = [...document.querySelectorAll('[data-edit-layer="3"] [data-edit-target]')]
        .map((el) => el.getBoundingClientRect())
        .map((r) => r.left);
      const own = document.querySelector('[data-edit-editor]')?.getBoundingClientRect().left ?? NaN;
      const page = document.querySelector('[data-page-index="3"]')?.getBoundingClientRect();
      const quarter = (page?.width ?? NaN) / 4;
      return { frames: w.__typed, next: Math.min(...lefts.filter((x) => x > own + quarter)) };
    });
    expect(Math.max(...frames.map((f) => f.right))).toBeLessThan(next);
    const off = frames
      .flatMap((f) => [...f.size, ...f.place.map((v) => v - Math.round(v))])
      .map(Math.abs);
    // A layout px is 1/64 of one.
    expect(Math.max(...off)).toBeLessThanOrEqual(1 / 32);

    // Taken back: the entry as it was, for the next zoom.
    for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type('dord');
    await page.keyboard.press('Escape');
    await committed(page);
  }
});

test('the caret and the box move with the letters, never ahead of them', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: /^Edit text: Test fixtures are small/ }).click();
  await expect(page.locator('[data-edit-field]')).toBeFocused({ timeout: 20_000 });
  await page.keyboard.press('Control+End');
  // Drawn, so the caret is at the end. A space there leaves it at the line's visible end.
  await page.keyboard.type(' ');
  await expect(page.locator('[data-edit-preview]')).toBeVisible({ timeout: 20_000 });

  await page.evaluate(() => {
    const w = window as unknown as {
      __alone: string[];
      __stayed: string[];
      __drawn: number;
      __letters: boolean;
    };
    w.__alone = [];
    w.__stayed = [];
    w.__drawn = 0;
    w.__letters = true;
    const read = () => {
      const caret = document.querySelector('[data-edit-caret]');
      const box = document.querySelector<HTMLElement>('[data-edit-editor]');
      return `${caret?.getAttribute('x1')} ${caret?.getAttribute('y1')} ${box?.style.cssText}`;
    };
    let was = read();
    const preview = document.querySelector('[data-edit-preview]');
    // One call holds all that a task changed: what moved without a new bitmap moved alone.
    new MutationObserver((changes) => {
      const drew = changes.some((c) => c.target === preview && c.attributeName === 'width');
      if (drew) w.__drawn += 1;
      // Committed: the caret goes, and the page itself shows the text.
      if (!document.querySelector('[data-edit-editor]:not([data-settling])')) return;
      const now = read();
      if (now !== was && !drew) w.__alone.push(`${was} -> ${now}`);
      // A letter drawn with the caret where it was.
      if (now === was && drew && w.__letters) w.__stayed.push(now);
      was = now;
    }).observe(document.querySelector('[data-edit-layer]') as Element, {
      subtree: true,
      childList: true,
      attributes: true,
    });
  });
  // Each letter waited for, so that every one is drawn.
  const drawings = () => page.evaluate(() => (window as unknown as { __drawn: number }).__drawn);
  for (const [i, letter] of ['t', 'y', 'p', 'e', 'd'].entries()) {
    await page.keyboard.type(letter);
    await expect.poll(drawings).toBeGreaterThan(i);
  }
  await page.evaluate(() => {
    (window as unknown as { __letters: boolean }).__letters = false;
  });
  // Then faster than any dry run, over the end of the line and back to where it fits.
  const over = ' and over the end of the line it stands on';
  await page.keyboard.type(over);
  for (const _ of over) await page.keyboard.press('Backspace');
  // Leaving waits for the last letter to be drawn.
  await page.keyboard.press('Escape');
  await committed(page);
  const { alone, stayed, drawn } = await page.evaluate(() => {
    const w = window as unknown as { __alone: string[]; __stayed: string[]; __drawn: number };
    return { alone: w.__alone, stayed: w.__stayed, drawn: w.__drawn };
  });
  expect(drawn).toBeGreaterThan(5);
  expect(alone).toEqual([]);
  expect(stayed).toEqual([]);
  await expect(
    page.getByRole('button', { name: /^Edit text: Test fixtures are small/ }),
  ).toBeVisible();
});

test('a press right after redo opens the paragraph, as redone, at once', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: (A )?Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const field = page.locator('[data-edit-field]');
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + 4, box.y + 6);
  await expect(field).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.type('A ');
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(body).toHaveAccessibleName(/^Edit text: A Test/);

  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expect(body).toHaveAccessibleName(/^Edit text: Test/, { timeout: 20_000 });
  // The press lands while the redo is still being written to the page: it opens the paragraph
  // once the page holds it, with the redone text, without a second press.
  await redo.click();
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  await expect(field).toBeFocused({ timeout: 20_000 });
  await expect(field).toHaveValue(/^A Test fixtures are small/);
});

test('Enter right after redo opens the paragraph, as redone, at once', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: (A )?Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const field = page.locator('[data-edit-field]');
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + 4, box.y + 6);
  await expect(field).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.type('A ');
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(body).toHaveAccessibleName(/^Edit text: A Test/);

  await page.keyboard.press('Control+Z');
  await expect(body).toHaveAccessibleName(/^Edit text: Test/, { timeout: 20_000 });
  // Enter lands on the paragraph while the redo is still being written to the page: it opens
  // the paragraph once the page holds it, with the redone text, without a second Enter.
  await body.focus();
  await page.keyboard.press('Control+Shift+Z');
  await page.keyboard.press('Enter');
  await expect(field).toBeFocused({ timeout: 20_000 });
  await expect(field).toHaveValue(/^A Test fixtures are small/);
});

test('the keyboard opens a paragraph, and text no font has is refused in one line', async ({
  page,
}) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  await body.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type('漢');
  await expect(page.locator('[data-edit-note]')).toHaveText('This font cannot write 漢.');
  await expect(page.getByRole('status').filter({ hasText: 'This font cannot write' })).toHaveCount(
    1,
  );
  const discard = page.getByRole('button', { name: 'Discard', exact: true });
  await expect(discard).toHaveCount(0);
  // Escape cannot write it, and no more can undo: the editor stays, with the line, until the
  // person throws the words away (DSN-157).
  await page.keyboard.press('Escape');
  await expect(discard).toBeVisible();
  await page.keyboard.press('Control+Z');
  await expect(page.locator('[data-edit-field]')).toHaveValue(/漢/);
  await discard.click();
  await committed(page);
  await expect(body).toBeFocused();
  await expect(body).toHaveAccessibleName(/^Edit text: Test fixtures are small/);
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);
});

test('the blocks of a page are one Tab stop, and the arrows go between them (TXT-30)', async ({
  page,
}) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });
  const blocks = page.locator('[data-edit-layer="0"] [data-edit-target]');
  expect(await blocks.count()).toBeGreaterThan(3);
  await expect(page.locator('[data-edit-layer="0"] [data-edit-target][tabindex="0"]')).toHaveCount(
    1,
  );
  await blocks.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(blocks.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(blocks.last()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(blocks.last()).not.toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-edit-layer="0"] :focus')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(blocks.nth(1)).toBeFocused();
});

/**
 * A Letter page whose one paragraph is drawn with so wide a line that its ink reaches far past
 * its letters: the engine draws any change of it, and refuses to write one, since what the change
 * takes away lies outside the paragraph.
 */
function heavyPdf(): Buffer {
  const content =
    'BT 1 Tr 12 w /F1 24 Tf 30 TL 100 600 Td (Quay and jolly fog) Tj T* (gypsy jig) Tj ET';
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]);
}

test('what cannot be written is said in the pause after typing, and stays whatever is pressed', async ({
  page,
}) => {
  await holdableEngine(page);
  await openFixture(page, heavyPdf());
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByRole('button', { name: /^Edit text: Quay and jolly fog/ }).click();
  const field = page.locator('[data-edit-field]');
  const note = page.locator('[data-edit-note]');
  const refusal = 'The change could not be written. Your text is still here.';
  await expect(field).toBeFocused({ timeout: 20_000 });
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Fo');
  // Said with the caret still in the text.
  await expect(note).toHaveText(refusal, { timeout: 20_000 });
  await expect(field).toBeFocused();

  // The next key takes it back, until the engine has looked again.
  await page.evaluate(() => void ((window as unknown as { __hold: boolean }).__hold = true));
  await page.keyboard.type('g');
  await expect(note).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release());
  await expect(note).toHaveText(refusal, { timeout: 20_000 });

  // Every way out tries to write it, is refused, and leaves the words where they are.
  await page.evaluate(() => {
    const w = window as unknown as { __tried: number };
    w.__tried = 0;
    new MutationObserver((changes) => {
      for (const { oldValue } of changes) if (oldValue !== null) w.__tried += 1;
    }).observe(document.querySelector('[data-edit-field]') as Element, {
      attributes: true,
      attributeFilter: ['aria-busy'],
      attributeOldValue: true,
    });
  });
  const ways: readonly (() => Promise<void>)[] = [
    () => page.keyboard.press('Escape'),
    () => page.mouse.click(720, 700),
    () => rail(page).locator('[data-tool="image"]').click(),
    () => page.getByRole('button', { name: 'Read', exact: true }).click(),
    () => page.getByRole('button', { name: 'recto: Home', exact: true }).click(),
  ];
  for (const [i, leave] of ways.entries()) {
    await leave();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __tried: number }).__tried))
      .toBeGreaterThan(i);
    await expect(field).toHaveValue('Fog');
    await expect(note).toHaveText(refusal);
  }
  await expect(page.locator('[data-edit-preview]')).toBeVisible();
});

test('what was typed shows as the line says that it runs into what is below', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  // The moment the line comes, the engine's preview of the text and the editor's laid-out
  // lines, as boxes.
  const asked = page.evaluate(
    () =>
      new Promise<{ preview: DOMRect | null; area: DOMRect | null }>((resolve) => {
        const read = () => {
          if (!document.querySelector('[data-offer]')?.textContent?.includes('runs into')) {
            return false;
          }
          observer.disconnect();
          const preview = document.querySelector<HTMLCanvasElement>('[data-edit-preview]');
          resolve({
            preview: preview && !preview.hidden ? preview.getBoundingClientRect() : null,
            area: document.querySelector('[data-edit-editor]')?.getBoundingClientRect() ?? null,
          });
          return true;
        };
        const observer = new MutationObserver(read);
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
  );
  await page.keyboard.insertText(' and then some more words to make it run long'.repeat(4));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-offer]')).toContainText('The text runs into what is below.');
  const { preview, area } = await asked;
  if (!area) throw new Error('No editor');
  // The preview reaches the last laid-out line: it is the text as typed, not an older one.
  expect(preview).not.toBeNull();
  expect((preview?.bottom ?? 0) + 6).toBeGreaterThanOrEqual(area.bottom);
  await committed(page);
});

test('a page whose text cannot be changed says why only when its text is pressed (PF-29)', async ({
  page,
}) => {
  // The sample's cover paints its title through a text clip, so none of its text is editable.
  await page.goto('./');
  await sampleIsIssueSeven(page);
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const refused = page.locator('[data-edit-layer="0"] [data-edit-target][data-refused]');
  await expect(refused.first()).toBeAttached({ timeout: 30_000 });
  // In view, it says nothing.
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);

  // Pointed at, it says nothing: the pointer itself says no.
  const line = refused.first();
  const box = await line.boundingBox();
  if (!box) throw new Error('The cover line has no box');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(line).toHaveCSS('cursor', 'not-allowed');
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);

  // Pressed: one short line says why; the pointer moving on takes it away.
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('[data-edit-note]')).toHaveText(
    'This page cannot be edited; its design would break.',
  );
  await page.mouse.move(8, 450);
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);

  // Enter says it too; the focus moving on takes it away.
  await line.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-edit-note]')).toHaveText(
    'This page cannot be edited; its design would break.',
  );
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);

  // The next page in view: its text offers itself, and nothing is said.
  await page.locator('[data-reader-viewport]').evaluate((el) => {
    const next = el.querySelector('[data-page-index="1"]')?.getBoundingClientRect();
    el.scrollTop += (next?.top ?? 0) - el.getBoundingClientRect().top;
  });
  await expect(page.locator('[data-edit-layer="1"] [data-edit-target]').first()).toBeAttached({
    timeout: 30_000,
  });
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap on refused text says why until the next tap elsewhere (PF-29)', async ({ page }) => {
    await page.goto('./');
    await sampleIsIssueSeven(page);
    await page.getByRole('button', { name: 'Open the sample' }).click();
    await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
      'data-state',
      'rendered',
      { timeout: 30_000 },
    );
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const refused = page.locator('[data-edit-layer="0"] [data-edit-target][data-refused]');
    await expect(refused.first()).toBeAttached({ timeout: 30_000 });
    await expect(page.locator('[data-edit-note]')).toHaveCount(0);
    const box = await refused.first().boundingBox();
    if (!box) throw new Error('The cover line has no box');
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    // The finger lifting is not the pointer moving on.
    await expect(page.locator('[data-edit-note]')).toHaveText(
      'This page cannot be edited; its design would break.',
    );
    await page.touchscreen.tap(8, 450);
    await expect(page.locator('[data-edit-note]')).toHaveCount(0);
  });
});
