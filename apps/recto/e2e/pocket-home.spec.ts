/**
 * The phone's home page (DSN-155), against the built app, with a finger: a sheet grows into its
 * document and goes back into its place as one piece of paper, with a picture from its first
 * frame, and can be turned back; a sheet that is held says what can be done with it, and what is
 * removed has its way back; files are looked for by name where two screens do not show them all.
 */
import { readFileSync } from 'node:fs';

import { expect, type Locator, type Page, test } from '@playwright/test';

import {
  addBox,
  bar,
  broken,
  button,
  finger,
  FIXTURES,
  forgetSession,
  form,
  keptAt,
  keptChanges,
  keyboard,
  noPicker,
  ON_PHONE,
  openChangedSample,
  openFixture,
  openLarge,
  PHONE,
  reader,
  still,
} from './pocket-kit';

test.skip(({ browserName }) => browserName !== 'chromium', 'touches go through the CDP');
test.use(ON_PHONE);
test.beforeEach(({ page }) => noPicker(page));

const sheet = (page: Page, name: string) => page.locator('[data-sheet]').filter({ hasText: name });
const leaf = (page: Page) => page.locator('[data-leaf]');

/** Home, with these files on it, the last one first. */
async function homeWith(page: Page, names: readonly string[]): Promise<void> {
  await page.goto('./');
  for (const name of names) {
    await openFixture(page, name);
    await form(page, 'reading').waitFor();
    await still(page);
    await button(page, 'Documents').tap();
    await atHome(page);
  }
}

async function atHome(page: Page): Promise<void> {
  await form(page, 'home').waitFor();
  await expect(reader(page)).toHaveCount(0);
  await expect(leaf(page)).toHaveCount(0);
  await still(page);
}

/** A finger on `target` until the bar answers it. */
async function hold(page: Page, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error('no sheet');
  const { touch, cdp } = await finger(page);
  await touch('touchStart', [[box.x + box.width / 2, box.y + box.height / 2]]);
  await form(page, 'held').waitFor();
  await touch('touchEnd', []);
  await cdp.detach();
  await still(page);
}

interface Frame {
  /** The number of the piece of paper that is on its way, if one is. */
  readonly leaf: number | undefined;
  readonly width: number;
  /** It has a picture on it. */
  readonly picture: boolean;
  /** What it stands for is seen in its own place: the page, or the paper on its sheet. */
  readonly page: boolean;
  readonly sheet: boolean;
}
type Filmed = Window & { film: Frame[]; leaves: Element[] };

/** Every frame from here on. */
async function film(page: Page, name: string): Promise<void> {
  await page.evaluate((name) => {
    const own = window as unknown as Filmed;
    own.film = [];
    own.leaves = [];
    const shown = (el: Element | null | undefined) =>
      el?.checkVisibility({ visibilityProperty: true }) === true;
    const look = () => {
      const leaf = document.querySelector('[data-leaf]');
      if (leaf && !own.leaves.includes(leaf)) own.leaves.push(leaf);
      const sheet = [...document.querySelectorAll('[data-sheet]')].find((el) =>
        el.textContent.includes(name),
      );
      own.film.push({
        leaf: leaf ? own.leaves.indexOf(leaf) : undefined,
        width: leaf?.getBoundingClientRect().width ?? 0,
        picture: leaf?.querySelector('canvas') != null,
        page: shown(document.querySelector('[data-page-index="0"]')),
        sheet: shown(sheet?.querySelector('[data-paper]')),
      });
      requestAnimationFrame(look);
    };
    look();
  }, name);
}
const filmed = (page: Page) => page.evaluate(() => (window as unknown as Filmed).film.splice(0));

test('a sheet grows into its page and the page goes back into it, as one paper', async ({
  page,
}) => {
  await homeWith(page, ['simple-text.pdf', 'markdown-source.pdf']);
  const one = sheet(page, 'simple-text');
  await expect(one.locator('img')).toBeVisible();
  await film(page, 'simple-text');
  await one.tap();
  await form(page, 'reading').waitFor();
  await expect(leaf(page)).toHaveCount(0);
  const up = await filmed(page);
  const flown = up.filter((frame) => frame.leaf !== undefined);
  expect(new Set(flown.map((frame) => frame.leaf)).size).toBe(1);
  expect(flown.every((frame) => frame.picture)).toBe(true);
  expect(flown.at(-1)?.width).toBeCloseTo(PHONE.width, 0);
  // Somewhere in every frame, and never on the shelf and on its way at once.
  expect(up.filter((f) => f.leaf === undefined && !f.page && !f.sheet)).toEqual([]);

  await page.goBack();
  await atHome(page);
  const down = await filmed(page);
  const back = down.filter((frame) => frame.leaf !== undefined);
  expect(new Set(back.map((frame) => frame.leaf)).size).toBe(1);
  expect(back.every((frame) => frame.picture)).toBe(true);
  expect(down.filter((f) => f.leaf === undefined && !f.page && !f.sheet)).toEqual([]);
  const place = await one.locator('[data-paper]').boundingBox();
  expect(back.at(-1)?.width).toBeCloseTo(place?.width ?? 0, 0);
});

test('turned back half way it is the same paper that returns', async ({ page }) => {
  await homeWith(page, ['simple-text.pdf', 'markdown-source.pdf']);
  await film(page, 'simple-text');
  await page.evaluate(() => {
    const look = () => {
      const width = document.querySelector('[data-leaf]')?.getBoundingClientRect().width ?? 0;
      if (width > 200) history.back();
      else requestAnimationFrame(look);
    };
    look();
  });
  await sheet(page, 'simple-text').tap();
  await expect.poll(() => page.evaluate(() => history.state as unknown)).toBeTruthy();
  await expect.poll(() => page.evaluate(() => (window as unknown as Filmed).leaves.length)).toBe(1);
  await atHome(page);
  const frames = await filmed(page);
  expect(new Set(frames.map((f) => f.leaf).filter((n) => n !== undefined)).size).toBe(1);
  expect(frames.at(-1)?.sheet).toBe(true);
  // And it opens as ever.
  await sheet(page, 'simple-text').tap();
  await expect(form(page, 'reading')).toBeVisible();
});

test('a locked file opens on its white sheet, and goes back when it stays locked', async ({
  page,
}) => {
  await page.goto('./');
  await openFixture(page, 'encrypted-aes-256.pdf');
  await page.getByLabel('Password', { exact: true }).fill('user');
  await button(page, 'Open').tap();
  await form(page, 'reading').waitFor();
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await page.reload();
  await form(page, 'home').waitFor();
  await still(page);
  await film(page, 'encrypted');
  await sheet(page, 'encrypted').tap();
  await page.getByLabel('Password', { exact: true }).waitFor();
  const up = (await filmed(page)).filter((frame) => frame.leaf !== undefined);
  expect(up.length).toBeGreaterThan(0);
  // Nothing of what is locked is shown before its password.
  expect(up.some((frame) => frame.picture)).toBe(false);
  await still(page);
  expect(await broken(page)).toEqual([]);
  await button(page, 'Cancel').tap();
  await atHome(page);
  expect((await filmed(page)).at(-1)?.sheet).toBe(true);
});

test('a sheet that is held opens nothing; removed, it can be put back', async ({ page }) => {
  await homeWith(page, ['simple-text.pdf', 'markdown-source.pdf']);
  await hold(page, sheet(page, 'simple-text'));
  await expect(bar(page)).toContainText('simple-text');
  await expect(button(page, 'Save')).toBeVisible();
  expect(await broken(page)).toEqual([]);
  // A press beside it, and Back, let it go again.
  await page.touchscreen.tap(200, 60);
  await atHome(page);
  await hold(page, sheet(page, 'simple-text'));
  await page.goBack();
  await atHome(page);
  await expect(page.locator('[data-sheet]')).toHaveCount(2);

  await hold(page, sheet(page, 'simple-text'));
  await button(page, 'Remove').tap();
  await form(page, 'offer').waitFor();
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
  await still(page);
  expect(await broken(page)).toEqual([]);
  await button(page, 'Undo').tap();
  await expect(page.locator('[data-sheet]')).toHaveCount(2);
  await atHome(page);

  await hold(page, sheet(page, 'simple-text'));
  await button(page, 'Remove').tap();
  await form(page, 'offer').waitFor();
  await button(page, 'Close').tap();
  await atHome(page);
  await page.reload();
  await form(page, 'home').waitFor();
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
  await expect(page.locator('[data-sheet]')).toContainText('markdown-source');
});

test('a file that is not here can be removed, and not shared', async ({ page }) => {
  await homeWith(page, ['simple-text.pdf']);
  await expect.poll(() => keptAt(page), { timeout: 10_000 }).toBeGreaterThan(0);
  await forgetSession(page);
  await page.goto('./');
  await hold(page, sheet(page, 'simple-text'));
  await expect(form(page, 'held').locator('button')).toHaveCount(2);
  await button(page, 'Remove').tap();
  await expect(page.locator('[data-sheet="sample"]')).toBeVisible();
  await expect(button(page, 'Undo')).toBeVisible();
});

test('changes that are in no file are asked about before they go', async ({ page }) => {
  await openChangedSample(page);
  await page.goBack();
  await atHome(page);
  const own = page.locator('[data-sheet]').first();
  await hold(page, own);
  await button(page, 'Remove').tap();
  await form(page, 'remove').waitFor();
  await still(page);
  expect(await broken(page)).toEqual([]);
  await button(page, 'Cancel').tap();
  await form(page, 'held').waitFor();
  await still(page);
  await button(page, 'Remove').tap();
  await form(page, 'remove').waitFor();
  await still(page);
  await button(page, 'Remove').tap();
  await button(page, 'Undo').tap();
  await expect(own).toContainText('Not saved');
});

test('work that waits is deleted from its sheet, after a question', async ({ page }) => {
  await openLarge(page, 'simple-text.pdf');
  await addBox(page, 'left behind');
  await expect.poll(() => keptChanges(page), { timeout: 10_000 }).toBe(1);
  const other = await page.context().newPage();
  await openLarge(other, 'markdown-source.pdf');
  await addBox(other, 'read last');
  await expect.poll(() => keptChanges(other), { timeout: 10_000 }).toBe(2);
  const phone = await page.context().newPage();
  await page.close();
  await other.close();
  await phone.setViewportSize(PHONE);
  await phone.goto('./');
  await form(phone, 'waiting').waitFor();
  await still(phone);
  await button(phone, 'Close').tap();
  await form(phone, 'reading').waitFor();
  await still(phone);
  await phone.goBack();
  await atHome(phone);
  await hold(phone, sheet(phone, 'simple-text'));
  await expect(form(phone, 'held').locator('button')).toHaveCount(2);
  await button(phone, 'Discard').tap();
  await form(phone, 'discard').waitFor();
  await still(phone);
  expect(await keptChanges(phone)).toBe(2);
  await button(phone, 'Discard').tap();
  await expect.poll(() => keptChanges(phone)).toBe(1);
  await expect(sheet(phone, 'simple-text')).not.toContainText('Not saved');
});

test('files are looked for by name where two screens do not show them', async ({ page }) => {
  await homeWith(page, ['simple-text.pdf', 'markdown-source.pdf']);
  await expect(button(page, 'Find by name')).toHaveCount(0);
  const buffer = readFileSync(`${FIXTURES}simple-text.pdf`);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles(
    Array.from({ length: 24 }, (_, i) => ({
      name: `letter ${i + 1}.pdf`,
      mimeType: 'application/pdf',
      buffer,
    })),
  );
  await form(page, 'reading').waitFor({ timeout: 30_000 });
  await still(page);
  await page.goBack();
  await atHome(page);
  expect(await broken(page)).toEqual([]);
  await button(page, 'Find by name').tap();
  await form(page, 'search').waitFor();
  await expect(page.getByRole('textbox', { name: 'Find by name' })).toBeFocused();
  await keyboard(page, 290);
  await page.keyboard.type('MARK');
  await expect(page.locator('[data-sheet]')).toHaveCount(1);
  await still(page);
  expect(await broken(page)).toEqual([]);
  await page.keyboard.type('x');
  await expect(
    page.getByRole('status').filter({ hasText: 'No file with this name' }),
  ).toBeVisible();
  await page.keyboard.press('Backspace');
  await sheet(page, 'markdown-source').tap();
  await keyboard(page, 0);
  await form(page, 'reading').waitFor();
  await expect(page.locator('header')).toContainText('markdown-source');
  await still(page);
  await page.goBack();
  await atHome(page);
  await expect(page.locator('[data-sheet]')).toHaveCount(26);
});
