/**
 * Save and the session (DSN-110), against the built app: a text edit comes back after a reload,
 * Save hands over a file that reopens with it, and Forget everything leaves the first launch
 * with nothing of the new app's on the device. A change made just before a reload is kept: the
 * reloads here never wait for the session's write (PF-30). Documents left open on the opening
 * screen come back there, each with its own changes (DSN-137).
 *
 * The edit is the engine's work, so this spec runs it. The save picker is taken away, as in a
 * browser without one, so Save downloads and the file can be read back.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

const FIXTURE = new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url);

test.use({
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
const saveButton = (page: Page) => page.getByRole('button', { name: /^Sav(e|ed|ing)$/ });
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

test('a locked file is saved with its password, and nothing is asked (PF-51)', async ({
  page,
  context,
}) => {
  // What locks a file is fetched for that alone, not for an open file and not ahead.
  const fetched: string[] = [];
  context.on('request', (request) => {
    if (/\/qpdf-[^/]*\.wasm$/.test(request.url())) fetched.push(request.url());
  });
  const turnAndSave = async () => {
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await page.locator('[role="option"][aria-posinset="1"]').click();
    await page.getByRole('button', { name: 'Rotate', exact: true }).click();
    const download = page.waitForEvent('download');
    await saveButton(page).click();
    await expect(saveButton(page)).toHaveText('Saved');
    await expect(page.locator('[data-notice]')).toHaveCount(0);
    const bytes = readFileSync(await (await download).path());
    await openMenu(page);
    await page.getByRole('menuitem', { name: 'Close document' }).click();
    await expect(page.getByRole('button', { name: 'Open a PDF' })).toBeVisible();
    return bytes;
  };
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  expect((await turnAndSave()).includes('/Encrypt')).toBe(false);
  expect(fetched).toEqual([]);

  const locked = readFileSync(new URL('encrypted-aes-256.pdf', FIXTURE));
  const unlock = async (password: string) => {
    await page.getByRole('textbox', { name: 'Password' }).fill(password);
    await page.keyboard.press('Enter');
  };
  // `drop` waits for the page, which the password holds back.
  const opened = drop(page, 'locked.pdf', locked);
  await unlock('user');
  await opened;
  const bytes = await turnAndSave();
  expect(fetched).toHaveLength(1);
  expect(bytes.includes('/Encrypt')).toBe(true);
  // The owner's password, never typed here, opens the saved file as it did the first.
  const again = drop(page, 'saved.pdf', bytes);
  await unlock('owner');
  await again;
});

test('Save says what it does in one body, and only a slow save says Saving', async ({ page }) => {
  // A save picker that takes as long as the test says (`__pick()`), and a file that does
  // (`__finishSave()`); the page's clock stands still but for what the test runs.
  await page.clock.install();
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    let bytes = new Uint8Array();
    const handle = {
      kind: 'file',
      name: 'saved.pdf',
      getFile: () => Promise.resolve(new File([bytes], 'saved.pdf', { type: 'application/pdf' })),
      createWritable: () => {
        const parts: Uint8Array[] = [];
        return Promise.resolve({
          write: (data: Uint8Array) => {
            parts.push(new Uint8Array(data));
            return Promise.resolve();
          },
          close: () =>
            new Promise<void>((resolve) => {
              w.__finishSave = () => {
                const all = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
                let at = 0;
                for (const p of parts) {
                  all.set(p, at);
                  at += p.byteLength;
                }
                bytes = all;
                resolve();
              };
            }),
          abort: () => Promise.resolve(),
        });
      },
    };
    w.showSaveFilePicker = () =>
      new Promise((resolve) => {
        w.__pick = () => resolve(handle);
      });
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'markdown-source.pdf', readFileSync(FIXTURE));
  // A change to save: the first page turned in the pages mode.
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.locator('[role="option"][aria-posinset="1"]').click();
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await expect(saveButton(page)).toHaveText('Save');

  const ready = (name: string) =>
    page.waitForFunction((n) => typeof (window as never)[n] === 'function', name);
  const call = (name: string) => page.evaluate((n) => (window as never as Calls)[n]?.(), name);
  type Calls = Record<string, (() => void) | undefined>;
  const box = await saveButton(page).boundingBox();
  // The one element it stays, so nothing is swapped under the eye or the focus.
  const same = await saveButton(page).elementHandle();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveAttribute('aria-busy', 'true');
  await ready('__pick');
  // While the picker is open it asks and does not save, however long that takes.
  await page.clock.runFor(5000);
  await expect(saveButton(page)).toHaveText('Save');
  await call('__pick');
  await ready('__finishSave');
  await page.clock.runFor(200);
  await expect(saveButton(page)).toHaveText('Save');
  await page.clock.runFor(200);
  await expect(saveButton(page)).toHaveText('Saving');
  await page.clock.resume();
  // It keeps its pressed look while the file is written: the transform and darkening of a press.
  await expect(saveButton(page)).toHaveAttribute('aria-busy', 'true');
  await expect(saveButton(page)).toHaveCSS('cursor', 'progress');
  await expect(saveButton(page)).toHaveCSS('filter', 'brightness(0.88)');
  await call('__finishSave');
  await expect(saveButton(page)).toHaveText('Saved');
  await expect(saveButton(page)).toBeDisabled();
  await expect(saveButton(page)).toHaveAccessibleName('Saved');
  await expect.poll(() => saveButton(page).boundingBox()).toEqual(box);
  expect(await saveButton(page).evaluate((el, was) => el === was, same)).toBe(true);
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

/** Turns the first page of the document on screen. */
async function turn(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.locator('[role="option"][aria-posinset="1"]').click();
  await page.getByRole('button', { name: 'Rotate', exact: true }).click();
  await expect(saveButton(page)).toHaveText('Save');
}

test('the sample left open at home shows its cover again after a reload, as changed (DSN-192)', async ({
  page,
}) => {
  const cover = page.locator('[data-row="recent"] img');
  /** Wider than high: its first page as it was turned. */
  const turned = () =>
    cover.evaluateAll((all) =>
      (all as HTMLImageElement[]).some((img) => img.naturalWidth > img.naturalHeight),
    );
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await turn(page);
  await page.getByRole('button', { name: 'recto: Home' }).click();
  await expect.poll(turned, { timeout: 15_000 }).toBe(true);

  await page.reload();
  await expect(page.locator('[data-row="recent"]')).toHaveAccessibleName(
    'Recto sample, Not saved · 8 pages',
    { timeout: 30_000 },
  );
  await expect.poll(turned, { timeout: 15_000 }).toBe(true);
});

test('documents left open at home come back there after a reload, each with its own changes', async ({
  page,
}) => {
  const title = page.locator('[data-title]');
  const sheets = page.locator('[data-row="recent"]');
  const home = page.getByRole('button', { name: 'recto: Home' });
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await drop(page, 'first.pdf', readFileSync(FIXTURE));
  await turn(page);
  await home.click();
  await expect(sheets).toHaveAccessibleName('first, Not saved · 2 pages');
  await drop(page, 'second.pdf', readFileSync(FIXTURE));
  await expect(title).toHaveText('second');
  await turn(page);
  await home.click();
  await expect(sheets).toHaveCount(2);

  await page.reload();
  // The opening screen it was, with both open and neither saved.
  await expect(sheets).toHaveCount(2, { timeout: 30_000 });
  await expect(sheets.nth(0)).toHaveAccessibleName('second, Not saved · 2 pages');
  await expect(sheets.nth(1)).toHaveAccessibleName('first, Not saved · 2 pages');
  for (const name of ['first', 'second']) {
    await sheets.filter({ hasText: name }).click();
    await expect(title).toHaveText(name);
    // One step of its own to take back, whatever was changed last.
    await expect(saveButton(page)).toHaveText('Save');
    await page.getByRole('button', { name: 'Pages', exact: true }).click();
    await expect(page.locator('[role="option"]').first()).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled();
    if (name === 'first') await home.click();
  }
  // A reload with one of them on screen comes back to it, and Back still goes home.
  await page.reload();
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await expect(title).toHaveText('second');
  await page.goBack();
  await expect(sheets).toHaveCount(2);
  await expect(sheets.nth(0)).toHaveAccessibleName(/^second, /);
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
  await expect(card).toContainText('cannot be undone');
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
