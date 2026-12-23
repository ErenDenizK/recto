/**
 * Changed work that is kept and not open (DSN-150), against the built app: it is said at every
 * start until the person opens it or throws it away, once over a document and otherwise by its
 * own sheet; throwing away asks first, and nothing else ends it.
 */
import { expect, type Page, test } from '@playwright/test';

import { addBox, boxTexts, keptChanges, ON_PHONE, openLarge } from './pocket-kit';

test.use({
  ...ON_PHONE,
  hasTouch: false,
  viewport: { width: 1180, height: 820 },
});

// Each opens several tabs, and one waits for the line's clock.
test.slow();

const line = (page: Page) => page.locator('[data-waiting]');
const question = (page: Page) => page.getByRole('form', { name: 'Discard unsaved changes?' });
const sheet = (page: Page, name: string) =>
  page.locator('[data-row="recent"]').filter({ hasText: name });
const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** A tab for each of `names`, each left with its own change; answers the next start. */
async function leave(page: Page, names: readonly string[]): Promise<Page> {
  const tabs = [page];
  for (const [i, name] of names.entries()) {
    const tab = i === 0 ? page : await page.context().newPage();
    if (i > 0) tabs.push(tab);
    await openLarge(tab, name);
    await addBox(tab, name);
    await expect.poll(() => keptChanges(tab), { timeout: 10_000 }).toBe(i + 1);
  }
  const next = await page.context().newPage();
  for (const tab of tabs) await tab.close();
  await next.setViewportSize({ width: 1180, height: 820 });
  await start(next);
  return next;
}

async function start(page: Page): Promise<void> {
  await page.goto('./');
  await page.locator('[data-row="recent"], [data-reader-viewport]').first().waitFor();
}

async function home(page: Page): Promise<void> {
  await page.locator('[data-wordmark]').click();
  await sheet(page, 'simple-text').waitFor();
}

test('said over a document at every start; it goes by itself, and nothing with it', async ({
  page,
}) => {
  const next = await leave(page, ['simple-text.pdf', 'markdown-source.pdf']);
  await expect(line(next)).toContainText('simple-text is not saved yet.');
  await next.mouse.move(20, 400);
  await expect(line(next)).toHaveCount(0, { timeout: 15_000 });
  expect(await keptChanges(next)).toBe(2);
  // Closed, the same.
  await start(next);
  await line(next).getByRole('button', { name: 'Close' }).click();
  await expect(line(next)).toHaveCount(0);
  expect(await keptChanges(next)).toBe(2);
  await start(next);
  await expect(line(next)).toBeVisible();
});

test('only an answered question deletes it', async ({ page }) => {
  const next = await leave(page, ['simple-text.pdf', 'markdown-source.pdf']);
  // The question is answered by "Cancel" whichever way it is left, and first by Enter.
  const discard = line(next).getByRole('button', { name: 'Discard' });
  const cancels = [
    () => next.keyboard.press('Enter'),
    () => next.keyboard.press('Escape'),
    () => next.mouse.click(40, 700),
  ];
  for (const cancel of cancels) {
    await discard.focus();
    await next.keyboard.press('Enter');
    await expect(question(next)).toContainText('The changes in simple-text are deleted.');
    await expect(question(next).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await cancel();
    await expect(question(next)).toHaveCount(0);
    expect(await keptChanges(next)).toBe(2);
  }
  await discard.click();
  await question(next).getByRole('button', { name: 'Discard' }).click();
  await expect.poll(() => keptChanges(next)).toBe(1);
  await start(next);
  await home(next);
  await expect(sheet(next, 'simple-text')).not.toContainText('Not saved');
  await expect(line(next)).toHaveCount(0);
});

test('its sheet says it, opens the changed work, and lets only that file go', async ({ page }) => {
  const next = await leave(page, [
    'simple-text.pdf',
    'outline-named-dests.pdf',
    'markdown-source.pdf',
  ]);
  await expect(line(next)).toContainText('2 documents are not saved yet.');
  await home(next);
  await expect(sheet(next, 'simple-text')).toContainText('Not saved');
  await expect(sheet(next, 'outline-named-dests')).toContainText('Not saved');
  await expect(line(next)).toHaveCount(0);

  await sheet(next, 'outline-named-dests').focus();
  await next.keyboard.press('Delete');
  await expect(question(next)).toContainText('outline-named-dests');
  await expect(question(next)).not.toContainText('simple-text');
  await question(next).getByRole('button', { name: 'Discard' }).click();
  await expect(sheet(next, 'outline-named-dests')).not.toContainText('Not saved');
  expect(await keptChanges(next)).toBe(2);

  await sheet(next, 'simple-text').click();
  await expect(action(next, 'Save')).toBeVisible();
  expect(await boxTexts(next)).toEqual(['simple-text.pdf']);
});

test('on the opening screen the line is there only while a sheet is out of view', async ({
  page,
}) => {
  const next = await leave(page, ['simple-text.pdf', 'markdown-source.pdf']);
  await home(next);
  await next.setViewportSize({ width: 760, height: 420 });
  const body = sheet(next, 'simple-text');
  await body.evaluate((el) => {
    const list = el.closest('ul')?.parentElement;
    if (list) list.style.transform = 'translateY(2000px)';
  });
  await expect(line(next)).toContainText('simple-text is not saved yet.');
  await body.evaluate((el) => {
    const list = el.closest('ul')?.parentElement;
    if (list) list.style.transform = '';
  });
  await expect(line(next)).toHaveCount(0);
});
