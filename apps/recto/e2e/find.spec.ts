/**
 * Find (DSN-111), against the built app: the search control and Mod+F open the field in the top
 * right piece, matches are marked on the pages with a count, typing lands on the first and the
 * first step goes to the second (DSN-123), Enter, Shift+Enter, F3 and the controls step and the
 * reader lands on each, Escape closes it with focus back where it was and
 * the marks gone; Turkish case, decomposed letters and a query across a line break match; the
 * pages mode hands find back to reading; the edit mode keeps its text layer under the marks; the
 * piece stays on the top bar's line and clear of the mode pill at desktop and tablet size; a
 * 400-page document is searched to its full count; an edit, its undo and its redo search again.
 *
 * The search reads the engine's page text, so this spec runs the engine; nothing waits on its
 * pixels.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { sampleIsIssueSeven } from './issue-seven';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURES = new URL('../../../test/fixtures/', import.meta.url);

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

const viewport = (page: Page) => page.locator('[data-reader-viewport]');
const field = (page: Page) => page.locator('[data-find-field]');
const count = (page: Page) => page.locator('[data-find-count]');
const marks = (page: Page) => page.locator('[data-find-marks] > span');
const current = (page: Page) => page.locator('[data-find-marks] > span[data-current]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function openSample(page: Page): Promise<void> {
  await sampleIsIssueSeven(page);
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await viewport(page).waitFor();
  await expect(page.locator('[data-page-index="0"]')).toBeVisible();
}

/** Opens a fixture by a drop, as a drag from the desktop would. */
async function openFixture(page: Page, name: string): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate(
    ({ name, data }) => {
      const transfer = new DataTransfer();
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      transfer.items.add(new File([bytes], name, { type: 'application/pdf' }));
      document.body.dispatchEvent(
        new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
      );
    },
    { name, data: readFileSync(new URL(name, FIXTURES)).toString('base64') },
  );
  await expect(page.locator('[data-page-index="0"]')).toBeVisible();
}

/** The stage's pieces have come to rest. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector<HTMLElement & { inspect?: { settled(): boolean } }>(
      '[data-stage="app"]',
    );
    return el?.inspect?.settled() === true;
  });
}

test('the search control opens find; matches are marked and counted; Escape closes it', async ({
  page,
}) => {
  await openSample(page);
  await button(page, 'Find').click();
  await expect(field(page)).toBeFocused();
  // While find is open the piece is find's: no more menu beside it.
  await expect(button(page, 'More')).toHaveCount(0);
  await expect(button(page, 'Next match')).toBeDisabled();

  await page.keyboard.type('letter');
  await expect(count(page)).toHaveText('1 / 6');
  await expect(marks(page).first()).toBeVisible();
  await expect(current(page)).toHaveCount(1);

  // Typing lands on the first match (page 2's); the first Enter steps to the second (DSN-123).
  await expect(viewport(page)).toHaveAttribute('data-current-page', '1');
  await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText('2 / 6');
  await page.keyboard.press('Shift+Enter');
  await expect(count(page)).toHaveText('1 / 6');
  await page.keyboard.press('F3');
  await expect(count(page)).toHaveText('2 / 6');
  await page.keyboard.press('Control+g');
  await expect(count(page)).toHaveText('3 / 6');
  await button(page, 'Previous match').click();
  await expect(count(page)).toHaveText('2 / 6');
  await button(page, 'Next match').click();
  await expect(count(page)).toHaveText('3 / 6');

  // Escape from a control of the piece closes it too; focus goes back to the search control.
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(0);
  await expect(button(page, 'Find')).toBeFocused();
  await expect(button(page, 'More')).toBeVisible();
});

test('the first Next after typing goes to the second match', async ({ page }) => {
  await openSample(page);
  await button(page, 'Find').click();
  await page.keyboard.type('letter');
  await expect(count(page)).toHaveText('1 / 6');
  await button(page, 'Next match').click();
  await expect(count(page)).toHaveText('2 / 6');
  await button(page, 'Previous match').click();
  await expect(count(page)).toHaveText('1 / 6');
});

test('Mod+F opens find from the pages and Escape gives focus back to them', async ({ page }) => {
  await openSample(page);
  await viewport(page).focus();
  await page.keyboard.press('Control+f');
  await expect(field(page)).toBeFocused();
  await page.keyboard.type('zzqx');
  await expect(count(page)).toHaveText('No matches');
  await expect(button(page, 'Next match')).toBeDisabled();
  // Mod+F again selects what is typed, so a new query replaces it.
  await page.keyboard.press('Control+f');
  await page.keyboard.type('Keeping a light');
  await expect(count(page)).toHaveText('1 / 1');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveCount(0);
  await expect(viewport(page)).toBeFocused();
});

interface Shown {
  __shown: number[];
  __sampling: boolean;
}
for (const motion of ['no-preference', 'reduce'] as const) {
  test(`find and the controls it takes the place of cross, never both gone (${motion})`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion });
    await openSample(page);
    await settled(page);
    /** Every frame from `press` until all is at rest: how much shows of what the piece holds. */
    const frames = async (press: () => Promise<void>) => {
      await page.evaluate(() => {
        const w = window as unknown as Shown;
        w.__shown = [];
        w.__sampling = true;
        const piece = document.querySelector('[data-piece="cluster"]') as HTMLElement;
        const opacity = (el: Element) => Number(getComputedStyle(el).opacity);
        const frame = () => {
          const rows = [...piece.querySelectorAll('button')].map((b) => b.parentElement as Element);
          w.__shown.push(Math.max(0, ...rows.map(opacity)) * opacity(piece));
          if (w.__sampling) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
      await press();
      await settled(page);
      await expect(copies).toHaveCount(0);
      await page.waitForFunction(() => (window as unknown as Shown).__shown.at(-1) === 1);
      return page.evaluate(() => {
        const w = window as unknown as Shown;
        w.__sampling = false;
        return w.__shown;
      });
    };
    const copies = page.locator('[data-piece="cluster"] [aria-hidden][inert]');
    for (const [press, shown] of [
      [() => button(page, 'Find').click(), field(page)],
      [() => page.keyboard.press('Escape'), button(page, 'More')],
    ] as const) {
      const seen = await frames(async () => {
        await press();
        await expect(shown).toBeVisible();
      });
      expect(seen.length).toBeGreaterThan(3);
      expect(Math.min(...seen)).toBeGreaterThan(0.1);
    }
    await expect(button(page, 'Find')).toBeFocused();
  });
}

test('Turkish case, decomposed letters and a line break match as they read', async ({ page }) => {
  await openSample(page);
  await page.keyboard.press('Control+f');
  // "Sarıgül": the dotless ı in capitals, and ü written as u and its mark.
  for (const query of ['SARIGÜL', 'sarıgül']) {
    await field(page).fill(query);
    await expect(count(page)).toHaveText('1 / 3');
  }
  // "in / the spring" breaks after "in" on page 2.
  await field(page).fill('in the spring');
  await expect(count(page)).toHaveText('1 / 1');
  await expect(current(page)).toHaveCount(2);
});

test('the pages mode hands find back to reading; the edit mode keeps its text layer', async ({
  page,
}) => {
  await openSample(page);
  await button(page, 'Pages').click();
  await expect(page.locator('[data-pages-grid]')).toBeVisible();
  await button(page, 'Find').click();
  await expect(field(page)).toBeFocused();
  await expect(viewport(page)).toBeVisible();
  await page.keyboard.type('letter');
  await expect(count(page)).toHaveText('1 / 6');
  // Opening the pages mode closes find.
  await button(page, 'Pages').click();
  await expect(field(page)).toHaveCount(0);

  await button(page, 'Read').click();
  await button(page, 'Edit').click();
  await expect(page.locator('[data-edit-layer]').first()).toBeAttached();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('letter');
  await expect(count(page)).toHaveText('1 / 6');
  await expect(marks(page).first()).toBeVisible();
  await expect(page.locator('[data-edit-layer]').first()).toBeAttached();
  await page.keyboard.press('Escape');
  await expect(marks(page)).toHaveCount(0);
  await expect(page.locator('[data-edit-layer]').first()).toBeAttached();
});

for (const size of ['pointer', 'touch'] as const) {
  test.describe(size, () => {
    test.use({ viewport: VIEWPORT[size], hasTouch: size === 'touch' });

    test('find stays on the top bar, clear of the mode pill, its right end where it was', async ({
      page,
    }) => {
      await openSample(page);
      await settled(page);
      const piece = page.locator('[data-piece="cluster"]');
      const closed = await piece.boundingBox();
      await button(page, 'Find').click();
      await settled(page);
      const open = await piece.boundingBox();
      const mode = await page.locator('[data-piece="mode"]').boundingBox();
      const save = await page.locator('[data-piece="saved"]').boundingBox();
      if (!closed || !open || !mode || !save) throw new Error('a piece is missing');
      expect(open.y).toBe(closed.y);
      expect(open.height).toBe(closed.height);
      expect(open.x + open.width).toBe(closed.x + closed.width);
      expect(open.x).toBeGreaterThanOrEqual(mode.x + mode.width + 8);
      expect(open.x + open.width + 8).toBeLessThanOrEqual(save.x);
    });
  });
}

test('a 400-page document is searched to its full count', async ({ page }) => {
  await openFixture(page, 'many-pages.pdf');
  await page.keyboard.press('Control+f');
  await page.keyboard.type('7');
  await expect(count(page)).toHaveText('1 / 80', { timeout: 30_000 });
});

test('an edit, its undo and its redo search again; the chosen match stays where it was', async ({
  page,
}) => {
  await openFixture(page, 'markdown-source.pdf');
  await button(page, 'Edit').click();
  const heading = page.getByRole('button', { name: /^Edit text: Why fixtures matter/ });
  await expect(heading).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Control+f');
  await page.keyboard.type('fixture');
  await expect(count(page)).toHaveText('1 / 6');
  // The fifth match ("What a good fixture has"), chosen: it comes after the edited heading.
  for (const _ of [1, 2, 3, 4]) await page.keyboard.press('Enter');
  await expect(count(page)).toHaveText('5 / 6');
  const chosen = await current(page).boundingBox();

  const box = await heading.boundingBox();
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' fixture');
  await page.keyboard.press('Escape');
  // The new word is a match before the chosen one, which stays current where it was.
  await expect(count(page)).toHaveText('6 / 7', { timeout: 20_000 });
  await expect(marks(page)).toHaveCount(7);
  expect(await current(page).boundingBox()).toEqual(chosen);

  await page
    .locator('[data-piece="rail"]')
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(count(page)).toHaveText('5 / 6', { timeout: 20_000 });
  await expect(marks(page)).toHaveCount(6);
  expect(await current(page).boundingBox()).toEqual(chosen);
  await page.keyboard.press('Control+Shift+Z');
  await expect(count(page)).toHaveText('6 / 7', { timeout: 20_000 });
  expect(await current(page).boundingBox()).toEqual(chosen);
});
