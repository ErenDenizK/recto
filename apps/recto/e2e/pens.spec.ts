/**
 * The four pens (DSN-187), against the built app with the engine: a tap takes a pen, a press on
 * the taken one opens its colour and width, a change reaches that pen only and is there after a
 * reload; the press on the page that closes the flyout draws at once; the keys go in and out of
 * it; two tabs keep one set of pens; and what version 1.0 kept of its one pen is carried over.
 *
 * The layer says what the page holds in `data-ink` (colour first, `pen.spec.ts`).
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

test.use({
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(({ page }) => {
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

const rail = (page: Page) => page.locator('[data-piece="rail"]');
const pill = (page: Page) => page.locator('[data-piece="mark"]');
const flyout = (page: Page) => page.locator('[data-piece="flyout"]');
/** The pen in place `i` of the row. */
const pen = (page: Page, i: number) => pill(page).locator(`[data-pen="${i}"]`);
const layer = (page: Page) => page.locator('[data-mark-layer="0"]');

/** Drops the fixture on the window, as a drag from the desktop would. */
async function open(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  const bytes = readFileSync(
    new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url),
  );
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'pens.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await rendered(page);
}

const rendered = (page: Page) =>
  expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );

async function useTool(page: Page, tool: string): Promise<void> {
  if ((await rail(page).count()) === 0) {
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
  }
  const button = rail(page).locator(`[data-tool="${tool}"]`);
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

/** Draws a line across the page `y` of the way down its layer with the mouse. */
async function draw(page: Page, y: number): Promise<void> {
  const box = await layer(page).boundingBox();
  if (!box) throw new Error('No layer');
  const at = { x: box.x + box.width * 0.2, y: box.y + box.height * y };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 60, at.y + 30);
  await page.mouse.move(at.x + 120, at.y);
  await page.mouse.up();
}

/** The colours of the page's inks, in the order they were drawn. */
const colours = async (page: Page) =>
  ((await layer(page).getAttribute('data-ink')) ?? '')
    .split('; ')
    .filter((ink) => ink !== '')
    .map((ink) => ink.split(' ')[0]);

const drawn = (page: Page, inks: readonly string[]) =>
  expect.poll(() => colours(page), { timeout: 20_000 }).toEqual(inks);

/** Each pen as the pill holds it: its colour and its width in points. */
const pens = (page: Page) =>
  pill(page)
    .locator('[data-pen]')
    .evaluateAll((dots) =>
      (dots as HTMLElement[]).map((dot) => `${dot.dataset.colour} ${dot.dataset.width}`),
    );

test('a press on the taken pen opens its colour and width; the change is that pen’s alone and is kept', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'pen');
  expect(await pens(page)).toEqual(['#1A1A1A 2', '#1760EE 2', '#DB1C22 1', '#02853C 4']);
  // The first press takes the pen and opens nothing.
  await pen(page, 2).click();
  await expect(pen(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await expect(pen(page, 2)).toHaveAccessibleName('Red, thin: press to change');
  await expect(pen(page, 0)).toHaveAccessibleName('Black, medium');
  await expect(flyout(page)).toBeHidden();
  await pen(page, 2).click();
  await expect(pen(page, 2)).toHaveAttribute('aria-expanded', 'true');
  await expect(flyout(page).getByRole('button')).toHaveCount(7);

  // It stays open, so that both can be set.
  await flyout(page).getByRole('button', { name: 'Green' }).click();
  await flyout(page).getByRole('button', { name: 'Thick' }).click();
  await expect(pen(page, 2)).toHaveAttribute('aria-expanded', 'true');
  const changed = ['#1A1A1A 2', '#1760EE 2', '#02853C 4', '#02853C 4'];
  expect(await pens(page)).toEqual(changed);

  // The press that closes it draws.
  await draw(page, 0.2);
  await drawn(page, ['#02853C']);
  await expect(flyout(page)).toBeHidden();
  await pen(page, 0).click();
  await draw(page, 0.3);
  await drawn(page, ['#02853C', '#1A1A1A']);
  await pen(page, 2).click();

  await page.reload();
  await rendered(page);
  await useTool(page, 'pen');
  expect(await pens(page)).toEqual(changed);
  await expect(pen(page, 2)).toHaveAttribute('aria-pressed', 'true');
});

test('another pen, a slide onto one or another tool closes the flyout', async ({ page }) => {
  await open(page);
  await useTool(page, 'pen');
  await pen(page, 0).click();
  await expect(flyout(page)).toBeVisible();
  await pen(page, 1).click();
  await expect(pen(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(flyout(page)).toBeHidden();

  await pen(page, 1).click();
  await expect(flyout(page)).toBeVisible();
  const from = await pen(page, 1).boundingBox();
  const to = await pen(page, 3).boundingBox();
  if (!from || !to) throw new Error('No pens');
  const y = from.y + from.height / 2;
  await page.mouse.move(from.x + from.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, y, { steps: 8 });
  await page.mouse.up();
  await expect(pen(page, 3)).toHaveAttribute('aria-pressed', 'true');
  await expect(flyout(page)).toBeHidden();

  // By key: the rail's button gets no press that would close it.
  await pen(page, 3).click();
  await expect(flyout(page)).toBeVisible();
  await rail(page).locator('[data-tool="highlighter"]').press('Enter');
  await expect(pill(page).getByRole('button', { name: 'Yellow' })).toBeVisible();
  await expect(flyout(page)).toBeHidden();
  await useTool(page, 'pen');
  await expect(pen(page, 3)).toHaveAttribute('aria-expanded', 'false');
  await expect(flyout(page)).toBeHidden();
});

test('by key: Enter opens the taken pen, Tab goes in, Escape closes and comes back to it', async ({
  page,
}) => {
  await open(page);
  await useTool(page, 'pen');
  await pen(page, 0).focus();
  await page.keyboard.press('ArrowRight');
  await expect(pen(page, 1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pen(page, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(flyout(page)).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(flyout(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(flyout(page).getByRole('button', { name: 'Black' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pen(page, 1)).toHaveAccessibleName('Black, medium: press to change');
  await page.keyboard.press('Escape');
  await expect(flyout(page)).toBeHidden();
  await expect(pen(page, 1)).toBeFocused();
});

test('with a mouse or by key, no other pen’s tooltip lies over the open flyout', async ({
  page,
  browserName,
}) => {
  await open(page);
  await useTool(page, 'pen');
  // The pointer goes away, so only focus brings a tooltip; it opens in the focus's own task.
  await page.mouse.move(700, 450);
  await pen(page, 0).focus();
  const tip = page.locator('[data-tip]');
  await page.keyboard.press('ArrowRight');
  // Firefox shows no label for a focus that came after a press of the mouse (`popups.spec.ts`).
  if (browserName !== 'firefox') await expect(tip).toHaveText('Blue, medium');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect(flyout(page)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(pen(page, 1)).toBeFocused();
  await expect(pen(page, 1)).toHaveAccessibleName('Blue, medium');
  await expect(tip).toHaveCount(0);
  // The flyout's own controls keep theirs.
  await flyout(page).getByRole('button', { name: 'Green' }).hover();
  await expect(tip).toHaveText('Green');
});

test('two open tabs: a choice in one keeps the pens the other set up, and its own taken pen', async ({
  page,
  context,
}) => {
  await open(page);
  await useTool(page, 'pen');
  const other = await context.newPage();
  other.on('dialog', (dialog) => void dialog.accept());
  await open(other);
  await useTool(other, 'pen');

  await pen(page, 2).click();
  await pen(page, 2).click();
  await flyout(page).getByRole('button', { name: 'Thick' }).click();
  const changed = ['#1A1A1A 2', '#1760EE 2', '#DB1C22 4', '#02853C 4'];
  await expect.poll(() => pens(other)).toEqual(changed);
  await expect(pen(other, 0)).toHaveAttribute('aria-pressed', 'true');

  await useTool(other, 'highlighter');
  await pill(other).getByRole('button', { name: 'Pink' }).click();
  await page.reload();
  await rendered(page);
  await useTool(page, 'pen');
  expect(await pens(page)).toEqual(changed);
});

test('what version 1.0 kept is carried over: the ink taken, its width in every pen, the shapes too', async ({
  page,
}) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('recto2:mark') !== null) return;
    localStorage.setItem(
      'recto2:mark',
      '{"penColour":2,"penWidth":2,"highlight":3,"textColour":0,"textSize":1,"shape":1}',
    );
  });
  await open(page);
  await useTool(page, 'pen');
  expect(await pens(page)).toEqual(['#1A1A1A 4', '#1760EE 4', '#DB1C22 4', '#02853C 4']);
  await expect(pen(page, 2)).toHaveAttribute('aria-pressed', 'true');
  await draw(page, 0.2);
  await drawn(page, ['#DB1C22']);
  await pen(page, 0).click();
  await useTool(page, 'highlighter');
  await expect(pill(page).getByRole('button', { name: 'Blue' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The shapes keep the ink they had when the pen takes another.
  await useTool(page, 'shapes');
  const chosen = page.locator('[data-piece="shapes"] [aria-pressed="true"]');
  await expect(chosen).toHaveCount(3);
  await expect(chosen.nth(1)).toHaveAttribute('data-colour', '#DB1C22');
  await expect(chosen.nth(2)).toHaveAttribute('data-width', '4');
});
