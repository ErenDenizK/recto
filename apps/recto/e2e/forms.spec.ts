/**
 * Filling a file's own form while reading (DSN-165), against the built app with the engine: every
 * kind of field, the way from one to the next over the pages, one undo step for each, what is
 * saved, and what is kept when the page goes with a field open. The form is written here
 * (`raw-form.ts`).
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';
import { rawForm } from './raw-form';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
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
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, rawForm());
});

async function drop(page: Page, bytes: Buffer): Promise<void> {
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'form.pdf', { type: 'application/pdf' }));
    window.document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, bytes.toString('base64'));
  await expect(field(page, 'name')).toBeVisible({ timeout: 30_000 });
}

/** A field's control by the name the file gives it, and which of its boxes. */
const field = (page: Page, name: string, box = 0) =>
  page.locator(`[data-stop$=" ${String(box)} ${name}"]`);
const saveButton = (page: Page) => page.getByRole('button', { name: /^Saved?$/ });
const option = (page: Page, name: string) => page.getByRole('option', { name, exact: true });

/** The page's own picture shows every value: no field draws its words any more. */
const settled = (page: Page) =>
  expect
    .poll(() =>
      page
        .locator('input[data-stop], textarea[data-stop]')
        .evaluateAll((all) => all.every((el) => getComputedStyle(el).color === 'rgba(0, 0, 0, 0)')),
    )
    .toBe(true);

async function saved(page: Page): Promise<Buffer> {
  const download = page.waitForEvent('download');
  await page.keyboard.press('ControlOrMeta+s');
  return readFileSync(await (await download).path());
}

test('every kind is filled from the keys, saved, and there when the file is opened again', async ({
  page,
}) => {
  await expect(page.getByRole('textbox', { name: 'Your name' })).toBeVisible();
  await expect(field(page, 'total')).toHaveCount(0);
  await field(page, 'name').click();
  await page.keyboard.type('Şükrü Iğdırlı');
  await page.keyboard.press('Tab');
  await page.keyboard.type('TR12ĞİŞ9012 and no more');
  await page.keyboard.press('Tab');
  await page.keyboard.type('gizli');
  await page.keyboard.press('Tab');
  await page.keyboard.type('İlk satır\nikinci');
  await page.keyboard.press('Tab');
  await expect(field(page, 'city')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'Berlin')).toBeVisible();
  await page.keyboard.press('i');
  await page.keyboard.press('Enter');
  await expect(option(page, 'Berlin')).toHaveCount(0);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Öğretmen');
  await page.keyboard.press('Tab');
  await option(page, 'Tue').click();
  await option(page, 'Thu').click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  // The next one is on the page after.
  await page.keyboard.press('Tab');
  await expect(field(page, 'place')).toBeFocused();
  await expect(field(page, 'place')).toBeInViewport();
  await page.keyboard.type('Iğdır');

  const filled = async () => {
    await expect(field(page, 'name')).toHaveValue('Şükrü Iğdırlı');
    await expect(field(page, 'iban')).toHaveValue('TR12ĞİŞ901');
    await expect(field(page, 'secret')).toHaveValue('gizli');
    await expect(field(page, 'secret')).toHaveAttribute('type', 'password');
    await expect(field(page, 'notes')).toHaveValue('İlk satır\nikinci');
    await expect(field(page, 'city')).toHaveText('Istanbul');
    await expect(field(page, 'job')).toHaveValue('Öğretmen');
    await expect(option(page, 'Tue')).toHaveAttribute('aria-selected', 'true');
    await expect(option(page, 'Wed')).toHaveAttribute('aria-selected', 'false');
    await expect(option(page, 'Thu')).toHaveAttribute('aria-selected', 'true');
    await expect(field(page, 'agree')).toBeChecked();
    await expect(field(page, 'way')).not.toBeChecked();
    await expect(field(page, 'way', 1)).toBeChecked();
    await expect(field(page, 'place')).toHaveValue('Iğdır');
  };
  await filled();
  // The last field is still open: Save takes its words.
  const bytes = await saved(page);
  await expect(saveButton(page)).toHaveText('Saved');
  await page.reload();
  await page.getByRole('button', { name: 'recto' }).first().click();
  await page.getByRole('button', { name: 'Open a PDF' }).waitFor();
  await drop(page, bytes);
  await filled();
});

test('one undo step for each field, from the next field and from the page', async ({ page }) => {
  await field(page, 'name').click();
  await page.keyboard.type('Ayşe');
  await page.keyboard.press('Tab');
  await field(page, 'agree').click();
  await field(page, 'way').click();
  await field(page, 'way', 1).click();
  await expect(field(page, 'way', 1)).toBeChecked();
  await settled(page);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'way')).toBeChecked();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'way')).not.toBeChecked();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'agree')).not.toBeChecked();
  await field(page, 'iban').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(field(page, 'name')).toHaveValue('');
  await expect(saveButton(page)).toHaveText('Saved');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(field(page, 'name')).toHaveValue('Ayşe');
});

test('words typed and not left are there when the page comes back', async ({ page }) => {
  await field(page, 'name').click();
  await page.keyboard.type('Ayşe Gül');
  await page.reload();
  await expect(field(page, 'name')).toHaveValue('Ayşe Gül', { timeout: 30_000 });
  await expect(saveButton(page)).toHaveText('Save');
});

test('a letter no face here has is said, and the words stay', async ({ page }) => {
  await field(page, 'name').click();
  await page.keyboard.insertText('漢 Ayşe');
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-notice="field"]')).toBeVisible();
  await expect(field(page, 'name')).toHaveValue('漢 Ayşe');
  await field(page, 'name').fill('Ayşe');
  await page.keyboard.press('Tab');
  await settled(page);
  await saved(page);
  await expect(saveButton(page)).toHaveText('Saved');
});

test('links and the text beside the fields go on working, and other modes have no fields', async ({
  page,
}) => {
  await expect(page.getByRole('link', { name: 'https://example.com/' })).toBeVisible();
  const line = page.locator('[data-line]', { hasText: 'agree' });
  const box = await line.boundingBox();
  if (!box) throw new Error('no text');
  // Over the checkbox and beyond it.
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 100, box.y + box.height / 2, { steps: 3 });
  await page.mouse.move(box.x + 260, box.y + box.height / 2, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString().trim())).toMatch(/^agree/);
  await expect(field(page, 'agree')).not.toBeChecked();
  await field(page, 'name').click();
  await page.keyboard.type('Ayşe');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('[data-stop]')).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(field(page, 'name')).toHaveValue('Ayşe');
});

test('the wheel over a field of many lines or a list moves the page', async ({ page }) => {
  for (const name of ['notes', 'days']) {
    await field(page, name).hover();
    const top = async () => (await field(page, name).boundingBox())?.y ?? 0;
    const before = await top();
    // A list goes through its own rows first.
    await expect(async () => {
      await page.mouse.wheel(0, 120);
      expect(await top()).toBeLessThan(before);
    }).toPass({ timeout: 10_000 });
  }
});

test('choices that read alike are named as they read, and a value no face here has is shown', async ({
  page,
}) => {
  const alike = '/Opt [[(a) (Other)] [(b) (Other)]]';
  const form = rawForm({
    name: '/FT /Tx /V <FEFF6F225B57>',
    city: `/FT /Ch /Ff 131072 ${alike}`,
    job: `/FT /Ch /Ff 393216 ${alike}`,
    days: `/FT /Ch ${alike}`,
  });
  await drop(page, form);
  await expect(field(page, 'name')).toHaveValue('漢字', { timeout: 30_000 });
  await expect(field(page, 'name')).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  expect(await field(page, 'days').getByRole('option').allTextContents()).toEqual([
    'Other',
    'Other',
  ]);
  for (const name of ['city', 'job']) {
    await field(page, name).click();
    const second = page.locator('[role="listbox"]:not([data-stop]) [role="option"]').last();
    expect(await second.textContent()).toBe('Other');
    await second.click();
  }
  await expect(field(page, 'job')).toHaveValue('Other');
  expect(await field(page, 'city').textContent()).toBe('Other');
});
