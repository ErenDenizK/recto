/**
 * Save and the session (DSN-110), against the built app: a text edit comes back after a reload,
 * Save hands over a file that reopens with it, and Forget everything leaves the first launch
 * with nothing of the new app's on the device. A change made just before a reload is kept: the
 * reloads here never wait for the session's write (PF-30).
 *
 * The edit is the engine's work, so this spec runs it. The save picker is taken away, as in a
 * browser without one, so Save downloads and the file can be read back.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url);

test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

const heading = (page: Page) => page.getByRole('button', { name: /^Edit text: Working with PDF/ });
const saveButton = (page: Page) => page.getByRole('button', { name: /^Saved?$/ });
const firstPage = (page: Page) => page.locator('[data-page-index="0"] canvas[data-layer="page"]');

/** Drops `bytes` on the window as `name`, as a drag from the desktop would. */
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
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

/** The heading's text as the edit mode reads it from the engine. */
async function headingIn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });
}

/** How many sessions the device keeps (manifests the session wrote). */
function keptSessions(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const open = indexedDB.open('recto2:session:v1');
    await new Promise((resolve) => {
      open.onsuccess = open.onerror = resolve;
    });
    const db = open.result;
    const count = db
      .transaction('recto2:manifests', 'readonly')
      .objectStore('recto2:manifests')
      .count();
    await new Promise((resolve) => {
      count.onsuccess = count.onerror = resolve;
    });
    db.close();
    return count.result;
  });
}

async function openMenu(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More' }).click();
  await page.locator('[data-piece="menu"]').waitFor();
}

test('an edit comes back after a reload, and the saved file holds it', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  // The open document is kept; its edit is what the reload must not lose.
  await expect.poll(() => keptSessions(page), { timeout: 10_000 }).toBe(1);
  // Nothing changed yet: everything is in the file.
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(saveButton(page)).toBeDisabled();

  await headingIn(page);
  const box = await heading(page).boundingBox();
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' ok');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-editor]')).toHaveCount(0, { timeout: 20_000 });
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ok');
  await expect(saveButton(page)).toHaveText('Save');
  await expect(saveButton(page)).toBeEnabled();

  // A reload at once brings the document back with its edit, still to be saved.
  await page.reload();
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toHaveCount(0);
  await expect(page.locator('[data-notice]')).toHaveCount(0);
  await expect(saveButton(page)).toHaveText('Save');
  await headingIn(page);
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ok');
  await page.getByRole('button', { name: 'Read', exact: true }).click();

  // Save (Mod+S): without a save picker the file is downloaded; then all is in the file.
  const download = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const saved = await download;
  expect(saved.suggestedFilename()).toBe('markdown-source.pdf');
  await expect(saveButton(page)).toHaveText('Saved');
  const bytes = readFileSync(await saved.path());

  // The saved file, opened alone, holds the edit.
  await openMenu(page);
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
  await drop(page, 'saved.pdf', bytes);
  await headingIn(page);
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ok');
});

/** The page grid's page ids in order. */
async function pageOrder(page: Page): Promise<string[]> {
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  const first = page.locator('[role="option"][aria-posinset="1"]');
  await expect(first).toBeVisible();
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')]
      .sort(
        (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
      )
      .map((el) => el.dataset.pageId ?? ''),
  );
}

test('a page moved just before a reload stays moved', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  // The open document is kept; its move is what the reload must not lose.
  await expect.poll(() => keptSessions(page), { timeout: 10_000 }).toBe(1);
  const ids = await pageOrder(page);
  await page.locator('[role="option"][aria-posinset="2"]').click();
  await page.keyboard.press('Alt+ArrowLeft');
  const moved = [ids[1], ids[0], ...ids.slice(2)];
  await expect.poll(() => pageOrder(page)).toEqual(moved);

  await page.reload();
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  expect(await pageOrder(page)).toEqual(moved);
});

test('a document closed just before a reload stays closed', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  // The open document is kept; its close is what the reload must not lose.
  await expect.poll(() => keptSessions(page), { timeout: 10_000 }).toBe(1);
  await openMenu(page);
  await page.getByRole('menuitem', { name: 'Close document' }).click();
  await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(firstPage(page)).toHaveCount(0);
});

/** Every `recto2:` name on the device, with what it holds: keys, databases' records, caches. */
async function ourData(page: Page) {
  return page.evaluate(async () => {
    const ours = (name: string) => name.startsWith('recto2:');
    const settled = (req: IDBRequest) =>
      new Promise<void>((resolve) => {
        req.onsuccess = req.onerror = () => resolve();
      });
    const local = Object.keys(localStorage).filter(ours);
    const records: Record<string, number> = {};
    for (const { name } of await indexedDB.databases()) {
      if (name === undefined || !ours(name)) continue;
      const open = indexedDB.open(name);
      await settled(open);
      const db = open.result;
      let total = 0;
      for (const store of [...db.objectStoreNames]) {
        const count = db.transaction(store, 'readonly').objectStore(store).count();
        await settled(count);
        total += count.result;
      }
      db.close();
      if (total > 0) records[name] = total;
    }
    const cached = (await caches.keys()).filter(ours);
    return { local, records, cached };
  });
}

test('forget everything leaves the first launch and nothing of ours', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  // A choice kept on the device, and the open document kept by the session.
  await openMenu(page);
  await page.getByRole('menuitem', { name: 'Night' }).click();
  await expect(page.locator('[data-theme="night"]').first()).toBeAttached();
  const before = await ourData(page);
  expect(before.local).toContain('recto2:appearance');

  await openMenu(page);
  await page.getByRole('menuitem', { name: 'Forget everything' }).click();
  const card = page.getByRole('form', { name: 'Forget everything on this device?' });
  await expect(card).toContainText('Open documents close.');
  // The careful answer has the focus; Escape keeps everything.
  await expect(card.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  await expect(firstPage(page)).toBeVisible();

  await openMenu(page);
  await page.getByRole('menuitem', { name: 'Forget everything' }).click();
  // The opening screen shows on the old page too, as its documents close before the reload:
  // what follows reads the reloaded page.
  const reloaded = page.waitForEvent('load');
  await card.getByRole('button', { name: 'Forget' }).click();
  await reloaded;
  // The page reloads as on first launch: the opening screen, no document, the device's look.
  await expect(page.getByRole('button', { name: 'Open the sample' })).toBeVisible({
    timeout: 30_000,
  });
  await expect(firstPage(page)).toHaveCount(0);
  await expect(page.locator('[data-theme="night"]')).toHaveCount(0);
  expect(await ourData(page)).toEqual({ local: [], records: {}, cached: [] });
});
