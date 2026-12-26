/**
 * Leaving the words being typed, and what Save says of them (DSN-157), against the built app with
 * the engine: every way out takes them, over what is below too, as one step with the way back in
 * a line; only what cannot be written stays, and goes with Discard alone; Save is never "Saved"
 * meanwhile, and takes them first. The keyboard stays with the paragraph. What a written file
 * loses, its password or its signature, is said before; and a file without a page is no document.
 */
import { readFileSync } from 'node:fs';

import { type Download, expect, type Page, test } from '@playwright/test';

import { rawPdf } from './raw-pdf';

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url));

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  // As in a browser without a save picker: Save downloads, and the file can be read back.
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
});

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: /^Sav(e|ed|ing)$/ });
const field = (page: Page) => page.locator('[data-edit-field]');
const editor = (page: Page) => page.locator('[data-edit-editor]');
const note = (page: Page) => page.locator('[data-edit-note]');
const offer = (page: Page) => page.locator('[data-offer]');
const target = (page: Page, start: string) =>
  page.getByRole('button', { name: new RegExp(`^Edit text: ${start}`) }).first();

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
}

const rendered = (page: Page) =>
  expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );

async function open(page: Page, name: string, bytes: Buffer = fixture(name)): Promise<void> {
  await drop(page, name, bytes);
  await rendered(page);
}

/** Opens the paragraph that starts with `start` by a press at its end, and types `words` there. */
async function typeAfter(page: Page, start: string, words: string): Promise<void> {
  await expect(target(page, start)).toBeVisible({ timeout: 30_000 });
  // Back from the pages mode, the page is in the air over its text until it lands.
  await expect(page.locator('[data-flying]')).toHaveCount(0);
  const box = await target(page, start).boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 6);
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(words);
  await expect(field(page)).toHaveValue(new RegExp(`${words}$`));
}

/** The words that do not fit: the line under the paragraph is another one. */
const OVER = ' One more word';
const FIRST = 'This is page 1';
const SAID = 'The text runs into what is below.';

test('every way out takes the words, says where they run, and gives them back as one step', async ({
  page,
}) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  const ways: readonly (readonly [string, () => Promise<void>, () => Promise<void>])[] = [
    [
      'another tool',
      () => button(page, 'Pen').click(),
      () => expect(button(page, 'Pen')).toHaveAttribute('aria-pressed', 'true'),
    ],
    [
      'reading',
      () => button(page, 'Read').click(),
      () => expect(page.locator('[data-piece="rail"]')).toHaveCount(0),
    ],
    [
      'the pages',
      () => button(page, 'Pages').click(),
      () => expect(page.locator('[role="option"]').first()).toBeVisible(),
    ],
    [
      'another paragraph',
      () => target(page, 'PAGE 1 OF').click(),
      () => expect(field(page)).toHaveValue('PAGE 1 OF simple-text'),
    ],
    [
      'Escape',
      () => page.keyboard.press('Escape'),
      () => expect(editor(page)).toHaveCount(0, { timeout: 20_000 }),
    ],
  ];
  for (const [name, leave, left] of ways) {
    await test.step(name, async () => {
      await typeAfter(page, FIRST, OVER);
      await leave();
      await left();
      await expect(offer(page)).toContainText(SAID);
      await expect(saveButton(page)).toHaveText('Save');
      await offer(page).getByRole('button', { name: 'Undo' }).click();
      await expect(offer(page)).toHaveCount(0);
      await expect(saveButton(page)).toHaveText('Saved');
      await button(page, 'Edit').click();
      if ((await button(page, 'Edit text').getAttribute('aria-pressed')) !== 'true') {
        await button(page, 'Edit text').click();
      }
      await expect(target(page, FIRST)).toHaveAccessibleName(/(?<!word)$/, { timeout: 20_000 });
    });
  }

  // Home: the document lies on its sheet with its words, and is brought back with them.
  await typeAfter(page, FIRST, OVER);
  await button(page, 'recto: Home').click();
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await expect(offer(page)).toHaveCount(0);
  await page
    .getByRole('button', { name: /simple-text/ })
    .first()
    .click();
  await rendered(page);
  await expect(saveButton(page)).toHaveText('Save');
});

/**
 * From now on, reads in every frame whether the page shows ink in `spot` (window px): the open
 * editor's own drawing where it lies there, else the page's picture. `seen` gives the readings.
 */
async function watch(page: Page, spot: { x: number; y: number; width: number; height: number }) {
  await page.evaluate((spot) => {
    const w = window as unknown as { __seen: boolean[] };
    const seen: boolean[] = [];
    w.__seen = seen;
    const inked = (canvas: HTMLCanvasElement) => {
      const box = canvas.getBoundingClientRect();
      const k = canvas.width / box.width;
      const at = [spot.x - box.left, spot.y - box.top, spot.width, spot.height];
      const [x = 0, y = 0, width = 0, height = 0] = at.map((v) => Math.round(v * k));
      const pixels = canvas.getContext('2d')?.getImageData(x, y, width, height).data ?? [];
      return pixels.some((v, i) => i % 4 === 0 && v < 128 && pixels[i + 3] === 255);
    };
    const step = () => {
      if (w.__seen !== seen) return;
      const own = document.querySelector<HTMLCanvasElement>('[data-edit-preview]:not([hidden])');
      const line = document.querySelector<HTMLInputElement>('input[data-edit-editor]');
      const sheet = document.querySelector<HTMLCanvasElement>(
        '[data-reader-viewport] [data-page-index="0"] canvas[data-layer="page"]',
      );
      if (own !== null) seen.push(inked(own));
      else if (line !== null) seen.push(line.value.endsWith('word'));
      else if (sheet !== null && sheet.width > 0) seen.push(inked(sheet));
      requestAnimationFrame(step);
    };
    step();
  }, spot);
}
const seen = (page: Page) =>
  page.evaluate(() => (window as unknown as { __seen: boolean[] }).__seen);

/** Holds what asks the engine for a page's picture until `release`, as on a slow machine. */
async function holdPictures(page: Page): Promise<void> {
  await page.evaluate(() => {
    const own = Object.getOwnPropertyDescriptor(Worker.prototype, 'postMessage')?.value as (
      this: Worker,
      ...args: unknown[]
    ) => void;
    const held: (() => void)[] = [];
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const [asked] = args as [{ path?: readonly string[] } | undefined];
      if (asked?.path?.[0] === 'renderPage') held.push(() => own.apply(this, args));
      else own.apply(this, args);
    } as Worker['postMessage'];
    (window as unknown as { __release: () => void }).__release = () => {
      Worker.prototype.postMessage = own as Worker['postMessage'];
      for (const send of held) send();
    };
  });
}
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { __release: () => void }).__release());

/** A page with a line drawn by a form, which is edited in place as a line, and a paragraph. */
function lineInForm(): Buffer {
  const stream = (dict: string, content: string) =>
    `<< ${dict}/Length ${content.length} >>\nstream\n${content}\nendstream`;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R ' +
      '/Resources << /Font << /F1 5 0 R >> /XObject << /X1 6 0 R >> >> >>',
    stream('', '/X1 Do BT /F1 12 Tf 72 500 Td (This is page 1 of the form) Tj ET'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    stream(
      '/Type /XObject /Subtype /Form /BBox [0 0 612 792] ' +
        '/Resources << /Font << /F1 5 0 R >> >> ',
      'BT /F1 18 Tf 72 680 Td (Letterhead) Tj ET',
    ),
  ]);
}

for (const [kind, start, bytes] of [
  ['paragraph', 'PAGE 1 OF', () => fixture('simple-text.pdf')],
  ['line', 'Letterhead', lineInForm],
] as const) {
  test(`the words typed in a ${kind} never leave the screen, whatever is pressed after Escape`, async ({
    page,
  }) => {
    await open(page, 'typed.pdf', bytes());
    await button(page, 'Edit').click();
    const ways: readonly (readonly [string, () => Promise<void>, () => Promise<void>])[] = [
      [
        'another tool',
        () => button(page, 'Pen').click(),
        () => expect(button(page, 'Pen')).toHaveAttribute('aria-pressed', 'true'),
      ],
      [
        'reading',
        () => button(page, 'Read').click(),
        () => expect(page.locator('[data-piece="rail"]')).toHaveCount(0),
      ],
      [
        'another paragraph',
        () => target(page, FIRST).click(),
        () => expect(field(page)).toHaveValue(/^This is page 1/),
      ],
      [
        'Save',
        () => page.keyboard.press('Control+s'),
        () => expect(saveButton(page)).toHaveText('Saved'),
      ],
    ];
    for (const [name, leave, left] of ways) {
      await test.step(name, async () => {
        const block = target(page, start);
        await expect(block).toBeVisible({ timeout: 30_000 });
        const box = await block.boundingBox();
        if (!box) throw new Error('The block has no box');
        // Paper, until the next word stands there.
        const spot = { x: box.x + box.width + 6, y: box.y, width: 20, height: box.height };
        await block.click({ position: { x: box.width - 3, y: box.height / 2 } });
        await expect(editor(page)).toHaveAttribute('data-edit-editor', kind);
        await page.keyboard.press('End');
        await page.keyboard.insertText(' word');
        await watch(page, spot);
        await expect.poll(() => seen(page).then((all) => all.at(-1))).toBe(true);

        await holdPictures(page);
        await watch(page, spot);
        await page.keyboard.press('Escape');
        await leave();
        await left();
        // A frame of it as it was left, then the page as the engine draws it.
        await page.evaluate(() => new Promise(requestAnimationFrame));
        await release(page);
        await rendered(page);
        expect(await seen(page)).not.toContain(false);

        await button(page, 'Edit').click();
        await button(page, 'Edit text').click();
        await page.keyboard.press('Control+z');
        await expect(block).toHaveAccessibleName(/(?<!word)$/, { timeout: 20_000 });
        await rendered(page);
      });
    }
  });
}

test('a press on the paragraph the words have grown over opens that one', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  // Every page has this sentence, and the second page's text can come before the first's.
  await expect(target(page, FIRST)).toBeVisible({ timeout: 30_000 });
  const fox = await target(page, 'The quick brown fox')
    .boundingBox()
    .then((box) => box ?? Promise.reject(new Error('no box')));
  await typeAfter(page, FIRST, OVER);
  await expect
    .poll(async () => {
      const box = await editor(page).boundingBox();
      return box === null ? 0 : box.y + box.height;
    })
    .toBeGreaterThan(fox.y + fox.height / 2);
  // Beside the last of the words typed, on the other paragraph's.
  await page.mouse.click(fox.x + fox.width - 4, fox.y + fox.height / 2);
  await expect(field(page)).toHaveValue(/^The quick brown fox/, { timeout: 20_000 });
  await page.keyboard.press('End');
  await page.keyboard.type(' Ran');
  await expect(field(page)).toHaveValue(/dog\. Ran$/);
});

test('typed words are never called saved, and Save takes them into the file', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await expect(saveButton(page)).toHaveText('Saved');
  await button(page, 'Edit').click();
  await typeAfter(page, FIRST, OVER);
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  // Taken back by hand: nothing to save.
  for (const _ of OVER) await page.keyboard.press('Backspace');
  await expect(saveButton(page)).toHaveText('Saved');
  await page.keyboard.type(OVER);

  let download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const first = await download;
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(offer(page)).toContainText(SAID);

  // A text box open with words in it is the same.
  await page.locator('[data-tool="textbox"]').click();
  const sheet = await page.locator('[data-page-index="0"]').boundingBox();
  if (!sheet) throw new Error('no page');
  await page.mouse.click(sheet.x + 200, sheet.y + 500);
  await expect(page.locator('[data-textbox-editor]')).toBeFocused();
  await page.keyboard.type('Box');
  await expect(saveButton(page)).toHaveText('Save');
  download = page.waitForEvent('download');
  await saveButton(page).click();
  await download;
  await expect(saveButton(page)).toHaveText('Saved');

  // The first file, opened alone, holds the words.
  await button(page, 'recto: Home').click();
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await open(page, 'saved.pdf', readFileSync(await first.path()));
  await button(page, 'Edit').click();
  await button(page, 'Edit text').click();
  await expect(
    page.getByRole('button', { name: /^Edit text: This is page 1/ }).first(),
  ).toBeVisible({ timeout: 30_000 });
  await target(page, FIRST).focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toHaveValue(/One more word/);
});

/** Two pages; the first ends with a paragraph right at its foot. */
function footPdf() {
  const content = 'BT /F1 18 Tf 72 40 Td (The last line of the page) Tj ET';
  const page = (contents: string) =>
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
    `${contents}/Resources << /Font << /F1 5 0 R >> >> >>`;
  return rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    page('/Contents 4 0 R '),
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    page(''),
  ]);
}

test('words that would run off the page stay until they are shortened or discarded', async ({
  page,
}) => {
  await open(page, 'foot.pdf', footPdf());
  await button(page, 'Edit').click();
  const last = target(page, 'The last line');
  await expect(last).toBeAttached({ timeout: 30_000 });
  await last.focus();
  await page.keyboard.press('Enter');
  await expect(field(page)).toBeFocused();
  const words = ' and more words of it'.repeat(12);
  await page.keyboard.insertText(words);
  const said = 'The text would run off the page. Shorten it.';
  // Said in the pause, with nothing to press: the person is still writing.
  await expect(note(page)).toHaveText(said);
  await expect(button(page, 'Discard')).toHaveCount(0);

  // The first try to leave offers the way out, wherever the page stands; Save is no way round it.
  await page.locator('[data-reader-viewport]').evaluate((el) => el.scrollTo(0, 1100));
  await button(page, 'Read').click();
  await expect(button(page, 'Discard')).toBeVisible();
  await expect(note(page)).toHaveText(said);
  await page.keyboard.press('Control+s');
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();
  await expect(field(page)).toHaveValue(`The last line of the page${words}`);

  // Writing on takes the button away again.
  await field(page).focus();
  await page.keyboard.press('Backspace');
  await expect(button(page, 'Discard')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await button(page, 'Discard').click();
  await expect(editor(page)).toHaveCount(0);
  await expect(last).toBeFocused();
  await expect(last).toHaveAccessibleName('Edit text: The last line of the page');
  await expect(saveButton(page)).toHaveText('Saved');
  await button(page, 'Read').click();
  await expect(page.locator('[data-piece="rail"]')).toHaveCount(0);
});

test('a text box with a letter its font lacks stays through every way out, until Discard', async ({
  page,
}) => {
  const files: Download[] = [];
  page.on('download', (download) => files.push(download));
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  await page.locator('[data-tool="textbox"]').click();
  const box = page.locator('[data-textbox-editor]');
  const tap = async (x: number, y: number) => {
    const sheet = await page.locator('[data-page-index="0"]').boundingBox();
    if (!sheet) throw new Error('no page');
    await page.mouse.click(sheet.x + x, sheet.y + y);
  };
  await tap(200, 500);
  await expect(box).toBeFocused();
  const typed = 'Call me before Friday \u{1F600} \u2713';
  await page.keyboard.insertText(typed);
  // Said as in a paragraph: while the person writes, with nothing to press yet.
  const said = 'This font cannot write \u{1F600} and \u2713.';
  await expect(note(page)).toHaveText(said);
  await expect(button(page, 'Discard')).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');

  const ways: readonly (readonly [string, () => Promise<void>])[] = [
    ['another tool', () => button(page, 'Pen').click()],
    ['a press on the page', () => tap(300, 620)],
    ['two more, at once', () => tap(320, 640).then(() => tap(340, 660))],
    ['Escape', () => page.keyboard.press('Escape')],
    ['reading', () => button(page, 'Read').click()],
    ['the pages', () => button(page, 'Pages').click()],
    ['Save', () => saveButton(page).click()],
    ['the Save key', () => page.keyboard.press('Control+s')],
    ['the opening screen', () => button(page, 'recto: Home').click()],
    ['another document', () => drop(page, 'foot.pdf', footPdf())],
  ];
  for (const [name, leave] of ways) {
    await test.step(name, async () => {
      // Written on: the button goes, and the next try to leave brings it again.
      await box.focus();
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText('\u2713');
      await expect(button(page, 'Discard')).toHaveCount(0);
      await leave();
      await expect(button(page, 'Discard')).toBeVisible();
      await expect(note(page)).toHaveText(said);
      await expect(box).toHaveValue(typed);
      await expect(page.locator('[data-tool="textbox"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(saveButton(page)).toHaveText('Save');
    });
  }
  // A page left now asks first.
  expect(
    await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ).toBe(true);
  expect(files).toHaveLength(0);

  // Without the letters it is written, and one given to it later costs only what was typed then.
  // A tab of a paste is a space: it moved the words after it out of the box.
  await box.fill('Call me\tbefore Friday');
  await expect(box).toHaveValue('Call me before Friday');
  await expect(note(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  const selected = page.locator('[data-selection-box]');
  await expect(selected).toHaveAttribute('data-mark-text', 'Call me before Friday');
  await expect(box).toHaveCount(0, { timeout: 20_000 });
  await tap(230, 500);
  await expect(box).toHaveValue('Call me before Friday');
  await page.keyboard.press('End');
  await page.keyboard.insertText(' \u4F60\u597D');
  await page.keyboard.press('Escape');
  await expect(note(page)).toHaveText('This font cannot write \u4F60 and \u597D.');
  await button(page, 'Discard').click();
  await expect(box).toHaveCount(0);
  await expect(selected).toHaveAttribute('data-mark-text', 'Call me before Friday');
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  expect(files).toHaveLength(1);
});

test('the keyboard stays with the paragraph it edited', async ({ page }) => {
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  const heading = target(page, 'PAGE 1 OF');
  await expect(heading).toBeVisible({ timeout: 30_000 });
  await heading.focus();
  for (const [i, end] of [' a', ' ab'].entries()) {
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.type(i === 0 ? ' a' : 'b');
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(heading).toHaveAccessibleName(`Edit text: PAGE 1 OF simple-text${end}`);
    await expect(heading).toBeFocused();
  }
  // The next block, over what is below, and unchanged (a page's blocks are one Tab stop, TXT-30).
  await page.keyboard.press('ArrowDown');
  await expect(target(page, FIRST)).toBeFocused();
  for (const words of [OVER, '']) {
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    if (words !== '') await page.keyboard.type(words);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
    await expect(target(page, FIRST)).toBeFocused();
  }
});

/** What gives a file its password back (PF-51). */
const LOCK = /\/qpdf-[^/]*$/;

/** Turns the first page, a change that needs no text. */
async function turn(page: Page): Promise<void> {
  await button(page, 'Pages').click();
  await page.locator('[role="option"][aria-posinset="1"]').click();
  await button(page, 'Rotate').click();
  await expect(saveButton(page)).toHaveText('Save');
}

test('a file that would lose its password or its signature says so before it is written, once', async ({
  page,
  context,
}) => {
  const written: Download[] = [];
  page.on('download', (download) => written.push(download));
  /** Whether the last file written has a password. */
  const locked = async () =>
    readFileSync((await written.at(-1)?.path()) ?? '').includes('/Encrypt');
  // Without a connection, and not yet kept.
  await context.route(LOCK, (route) => route.abort());
  await drop(page, 'locked.pdf', fixture('encrypted-aes-256.pdf'));
  await page.getByRole('textbox', { name: 'Password' }).fill('user');
  await page.keyboard.press('Enter');
  await rendered(page);
  await turn(page);
  const card = page.locator('[data-notice="losses"]');
  await saveButton(page).click();
  await expect(card).toContainText('Save locked anyway?');
  await expect(card).toContainText('The copy with your changes will open without a password.');
  // While it is asked nothing is being saved. The card has a Save of its own.
  await expect(saveButton(page).first()).toHaveText('Save');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');
  await expect(page.locator('[data-notice]')).toHaveCount(0);
  expect(written).toHaveLength(0);

  // Escape is the card's alone, also as the card comes: the pages behind it keep their selection,
  // and stay.
  const first = page.locator('[role="option"][aria-posinset="1"]');
  const kept = async () => {
    await expect(card).toHaveCount(0);
    await expect(button(page, 'Pages')).toHaveAttribute('aria-pressed', 'true');
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(saveButton(page)).toHaveText('Save');
  };
  await page.keyboard.press('Control+s');
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await kept();
  const came = page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        new MutationObserver((_, observer) => {
          if (document.querySelector('[data-notice="losses"]') === null) return;
          observer.disconnect();
          const escape = { key: 'Escape', bubbles: true, cancelable: true };
          document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', escape));
          resolve();
        }).observe(document.body, { childList: true, subtree: true });
      }),
  );
  await page.keyboard.press('Control+s');
  await came;
  await kept();

  await page.keyboard.press('Control+s');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(1);
  expect(await locked()).toBe(false);
  // Said and agreed to: not again for this document.
  await button(page, 'Rotate').click();
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(2);
  await expect(card).toHaveCount(0);
  // With the connection back, the password is too.
  await context.unroute(LOCK);
  await button(page, 'Rotate').click();
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(3);
  expect(await locked()).toBe(true);

  await button(page, 'recto: Home').click();
  await open(page, 'signed-approval.pdf');
  await turn(page);
  await saveButton(page).click();
  await expect(card).toContainText(
    'Its digital signature will not be valid in the copy with your changes.',
  );
  await expect(card).not.toContainText('password');
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(saveButton(page)).toHaveText('Saved');
});

test('Save and Save a copy at once ask one after the other, and one yes is for both (PF-51)', async ({
  page,
  context,
}) => {
  const written: Download[] = [];
  page.on('download', (download) => written.push(download));
  let failed = 0;
  let fail: () => void = () => undefined;
  // The connection hangs until the copy is asked for, then it is gone.
  const hangs = async () => {
    const gone = new Promise<void>((resolve) => (fail = resolve));
    failed = 0;
    await context.unroute(LOCK);
    await context.route(LOCK, async (route) => {
      await gone;
      failed += 1;
      await route.abort();
    });
  };
  const both = async () => {
    await hangs();
    const asked = page.waitForRequest(LOCK);
    await saveButton(page).click();
    await asked;
    await button(page, 'More').click();
    await page.getByRole('menuitem', { name: 'Save a copy' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    fail();
    // Both have been built, and neither could be locked.
    await expect.poll(() => failed).toBe(2);
  };
  await drop(page, 'locked.pdf', fixture('encrypted-aes-256.pdf'));
  await page.getByRole('textbox', { name: 'Password' }).fill('user');
  await page.keyboard.press('Enter');
  await rendered(page);
  await turn(page);
  const card = page.locator('[data-notice="losses"]');

  await both();
  for (const _ of ['Save', 'Save a copy']) {
    await expect(card).toHaveCount(1);
    await card.getByRole('button', { name: 'Cancel' }).click();
  }
  await expect(card).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');
  expect(written).toHaveLength(0);

  // Neither is stuck: both can be pressed again.
  await both();
  await card.getByRole('button', { name: 'Save' }).click();
  await expect(saveButton(page)).toHaveText('Saved');
  await expect.poll(() => written.length).toBe(2);
  await expect(card).toHaveCount(0);
});

test('a file without a page is said to have none, and opens nothing', async ({ page }) => {
  const empty = rawPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [] /Count 0 >>',
  ]);
  await drop(page, 'empty.pdf', empty);
  await expect(page.locator('[data-notice="empty"]')).toContainText(
    'empty.pdf could not be opened: it has no pages.',
  );
  await expect(button(page, 'Open a PDF')).toBeVisible();
  await expect(saveButton(page)).toHaveCount(0);
});

test('Print takes the words being typed first', async ({ page }) => {
  await page.evaluate(() => {
    window.print = () => {
      const open = document.querySelector('[data-edit-field]') !== null;
      document.documentElement.dataset.printed = open ? 'typing' : 'taken';
    };
  });
  await open(page, 'simple-text.pdf');
  await button(page, 'Edit').click();
  await typeAfter(page, FIRST, OVER);
  await page.keyboard.press('Control+p');
  await expect(page.locator('html')).toHaveAttribute('data-printed', 'taken', { timeout: 30_000 });
  await expect(offer(page)).toContainText(SAID);
});
