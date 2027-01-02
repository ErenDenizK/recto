/**
 * Cropping (DSN-195, PF-59), against the built app: two chosen pages lose the same margins by the
 * frame's corner and its keys, in one step that is undone and done again; what was cut is not
 * found, printed or shown; the saved file opens cropped, and its page can be whole again. And the
 * dialog itself: its focus, its ways out, its handles' size, its frame kept on the page.
 *
 * Nothing here waits on the engine's pixels but the pages it says are drawn.
 */
import { readFileSync } from 'node:fs';

import { expect, type Locator, type Page, test } from '@playwright/test';

const FIXTURE = new URL('../../../test/fixtures/simple-text.pdf', import.meta.url);

test.use({ deviceScaleFactor: 1, locale: 'en-US', viewport: { width: 1440, height: 900 } });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const cell = (page: Page, position: number) =>
  page.locator(`[role="option"][aria-posinset="${position}"]`);
const thumb = (page: Page, position: number) => cell(page, position).locator('[data-sheet]');
const dialog = (page: Page) => page.getByRole('dialog');
const handle = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name, exact: true });
const frame = (page: Page) => dialog(page).getByRole('group', { name: 'Frame' });
const sheet = (page: Page, index: number) => page.locator(`[data-page-index="${index}"]`);

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('not shown');
  return box;
}
/** How much wider than tall it is. */
const shape = async (locator: Locator) => {
  const { width, height } = await boxOf(locator);
  return width / height;
};

/** Drops `bytes` on the window, as a drag from the desktop would, and goes to its pages. */
async function open(page: Page, bytes: Buffer): Promise<void> {
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'paper.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await expect(sheet(page, 0)).toBeVisible();
  await button(page, 'Pages').click();
  await expect(cell(page, 1)).toBeVisible();
}

async function start(page: Page): Promise<void> {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    window.print = () => undefined;
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await open(page, readFileSync(FIXTURE));
}

/** Opens the dialog and waits until it stands still: what is measured is where it stays. */
async function toCrop(page: Page): Promise<void> {
  await button(page, 'Crop').click();
  await expect(dialog(page)).toBeVisible();
  await expect.poll(() => dialog(page).evaluate((el) => el.getAnimations().length)).toBe(0);
}

async function drag(page: Page, name: string, dx: number, dy: number): Promise<void> {
  const box = await boxOf(handle(page, name));
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await page.mouse.up();
}

async function found(page: Page, text: string): Promise<string | null> {
  await page.keyboard.press('Control+f');
  await page.locator('[data-find-field]').fill(text);
  const count = page.locator('[data-find-count]');
  await expect(count).toHaveText(/\d/);
  const said = await count.textContent();
  await page.keyboard.press('Escape');
  return said;
}

test('two pages are cropped in one step, read, found, printed and saved as they are seen', async ({
  page,
}) => {
  await start(page);
  await cell(page, 1).click();
  await cell(page, 2).click({ modifiers: ['Control'] });
  await toCrop(page);
  await expect(dialog(page)).toHaveAccessibleName('Crop 2 pages');
  const whole = await boxOf(frame(page));
  // The title of each page goes with what is cut from its top, 92 points down.
  await drag(page, 'Top left corner', 40, whole.height / 3);
  await handle(page, 'Right edge').press('Shift+ArrowLeft');
  await handle(page, 'Right edge').press('ArrowLeft');
  const cut = await boxOf(frame(page));
  expect(cut.x - whole.x).toBeCloseTo(40, 0);
  expect(whole.x + whole.width - cut.x - cut.width).toBeCloseTo(22, 0);
  expect(cut.y + cut.height).toBeCloseTo(whole.y + whole.height, 0);
  const wanted = cut.width / cut.height;
  await dialog(page).getByRole('button', { name: 'Crop', exact: true }).press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  await expect(button(page, 'Crop')).toBeFocused();

  const shapes = async () =>
    [await shape(thumb(page, 1)), await shape(thumb(page, 2)), await shape(thumb(page, 3))].map(
      (v) => Number(v.toFixed(1)),
    );
  const before = Number((612 / 792).toFixed(1));
  const after = Number(wanted.toFixed(1));
  expect(after).not.toBe(before);
  await expect.poll(shapes).toEqual([after, after, before]);
  await page.keyboard.press('Control+z');
  await expect.poll(shapes).toEqual([before, before, before]);
  await button(page, 'Redo').click();
  await expect.poll(shapes).toEqual([after, after, before]);

  await button(page, 'Read').click();
  const canvas = sheet(page, 0).locator('canvas[data-layer="page"]');
  await expect(canvas).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  expect(await shape(sheet(page, 0))).toBeCloseTo(wanted, 2);
  // The picture has the sheet's own shape: it is never stretched.
  const drawn = await canvas.evaluate((el: HTMLCanvasElement) => el.width / el.height);
  expect(drawn).toBeCloseTo(wanted, 2);
  // Only the page that was not cropped still shows its title.
  expect(await found(page, 'OF simple-text')).toMatch(/1$/);

  await page.keyboard.press('Control+p');
  const paper = page.locator('[data-print-sheet] img');
  await expect(paper).toHaveCount(3, { timeout: 30_000 });
  const printed = await paper
    .first()
    .evaluate((el: HTMLImageElement) => el.decode().then(() => el.naturalWidth / el.naturalHeight));
  expect(printed).toBeCloseTo(wanted, 2);

  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const bytes = readFileSync(await (await download).path());
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await open(page, bytes);
  await expect.poll(shapes).toEqual([after, after, before]);
  // All of it is still in the file.
  await cell(page, 1).click();
  await toCrop(page);
  await expect(dialog(page)).toHaveAccessibleName('Crop the page');
  const again = await boxOf(frame(page));
  expect(again.width / again.height).toBeCloseTo(wanted, 2);
  await button(page, 'Whole page').click();
  await expect(button(page, 'Whole page')).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect.poll(shapes).toEqual([before, after, before]);
});

test('the dialog keeps its frame on the page and can be left without cropping', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await start(page);
  await cell(page, 1).click();
  const was = await shape(thumb(page, 1));
  await toCrop(page);
  await expect(dialog(page).getByRole('button', { name: 'Crop', exact: true })).toBeFocused();
  await expect(dialog(page)).toHaveAccessibleDescription('What is outside is hidden, not deleted.');
  const whole = await boxOf(frame(page));

  // Beyond the page is its edge; past the other side a tenth of the page is left.
  // Inside the window: outside of it the test's Firefox names no place for the pointer.
  await drag(page, 'Bottom right corner', 300, 60);
  expect(await boxOf(frame(page))).toEqual(whole);
  await drag(page, 'Bottom right corner', -700, -700);
  const least = await boxOf(frame(page));
  expect(least.width).toBeCloseTo(whole.width / 10, 0);
  expect(least.height).toBeCloseTo(whole.height / 10, 0);
  for (const grip of await frame(page).getByRole('button').all()) {
    if ((await grip.getAttribute('data-handle')) === 'move') continue;
    const { width, height } = await boxOf(grip);
    expect(Math.max(width, height)).toBeGreaterThanOrEqual(44);
  }
  // Its inside moves it whole, by hand and by the keys, and no further than the page.
  await drag(page, 'Frame', 100, 90);
  await handle(page, 'Frame').press('Shift+ArrowUp');
  const moved = await boxOf(frame(page));
  expect([moved.x - least.x, moved.y - least.y].map(Math.round)).toEqual([100, 70]);
  expect([moved.width, moved.height].map(Math.round)).toEqual(
    [least.width, least.height].map(Math.round),
  );

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  // Escape was the dialog's: the page is still chosen, and as it was.
  await expect(cell(page, 1)).toHaveAttribute('aria-selected', 'true');
  expect(await shape(thumb(page, 1))).toBeCloseTo(was, 3);
  await expect(button(page, 'Undo')).toBeDisabled();
});
