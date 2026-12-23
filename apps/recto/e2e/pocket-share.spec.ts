/**
 * Handing a document over from the phone (DSN-149): the file the share sheet is given opens again
 * with its changes and the document is saved from then on; closing the sheet changes nothing; a
 * file that took too long waits for a second press; one the sheet refuses, and a browser whose
 * sheet takes no files, are saved to the device; and a full device has its way out in the bar.
 *
 * The system's sheet itself is outside the browser: `navigator.share` is stood in for, and says
 * what it was given. So is the age of the press: Playwright's own calls count as presses.
 */
import { expect, type Page, test } from '@playwright/test';

import {
  bar,
  broken,
  button,
  FIXTURES,
  forgetSession,
  form,
  noPicker,
  ON_PHONE,
  addBox,
  boxTexts,
  goSmall,
  openChangedSample,
  openLarge,
  openFixture,
  openSample,
  reader,
  still,
} from './pocket-kit';

test.skip(({ browserName }) => browserName !== 'chromium', 'touches go through the CDP');
test.use({ ...ON_PHONE, acceptDownloads: true });

interface Sheet {
  /** What the sheet does with a file: takes it, or fails with this error's name. */
  answer: string;
  /** Whether the person's last press still counts. */
  fresh: boolean;
  readonly given: { readonly name: string; readonly bytes: string }[];
}
type WithSheet = Window & { sheet: Sheet };

/** The system's sheet, stood in for; `files` false for a browser whose sheet takes none. */
async function putSheet(page: Page, files = true): Promise<void> {
  await page.addInitScript((files) => {
    const sheet: Sheet = { answer: '', fresh: false, given: [] };
    (window as unknown as WithSheet).sheet = sheet;
    const press = (event: Event) => {
      if (event.isTrusted) sheet.fresh = true;
    };
    window.addEventListener('pointerup', press, { capture: true });
    Object.defineProperty(navigator, 'userActivation', {
      get: () => ({ isActive: sheet.fresh, hasBeenActive: true }),
    });
    Object.assign(Navigator.prototype, {
      canShare: () => files,
      share: async (data: { files: File[] }) => {
        const [file] = data.files;
        if (!sheet.fresh) throw new DOMException('no press', 'NotAllowedError');
        if (file === undefined || Object.keys(data).length > 1) throw new TypeError('not a file');
        const bytes = new Uint8Array(await file.arrayBuffer());
        let text = '';
        for (const byte of bytes) text += String.fromCharCode(byte);
        sheet.given.push({ name: file.name, bytes: btoa(text) });
        if (sheet.answer !== '') throw new DOMException('', sheet.answer);
      },
    });
  }, files);
}
const given = (page: Page) =>
  page.evaluate(() => (window as unknown as WithSheet).sheet.given.map((one) => ({ ...one })));
const answer = (page: Page, name: string) =>
  page.evaluate((name) => {
    (window as unknown as WithSheet).sheet.answer = name;
  }, name);

/** The control of a document that is in a file. */
const shared = (page: Page) => page.getByRole('button', { name: 'Share', exact: true });
const NEW = 'Share, not saved yet';
const holds = async (page: Page, state: string) => {
  await still(page);
  expect(await broken(page), state).toEqual([]);
};

test.beforeEach(({ page }) => noPicker(page));

test('what is shared opens again with its changes, and is saved from then on', async ({ page }) => {
  await putSheet(page);
  await openChangedSample(page);
  await expect(page.locator('header')).toContainText('Not saved');
  await holds(page, 'reading a changed document');
  await button(page, NEW).tap();
  await expect(shared(page)).toBeVisible();
  const [sent] = await given(page);
  expect(sent?.name).toMatch(/\.pdf$/);
  await expect(page.locator('header')).not.toContainText('Not saved');
  await expect(form(page, 'reading')).toBeVisible();
  await page.goBack();
  await form(page, 'home').waitFor();
  await expect(page.locator('[data-sheet]').first()).not.toContainText('Not saved');
  // What was sent, opened as a file of its own: seven pages of eight.
  await still(page);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open a PDF').tap();
  await (await chooser).setFiles({
    name: 'sent.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(sent?.bytes ?? '', 'base64'),
  });
  await expect(button(page, /^Page 1 of 7/)).toBeVisible();
});

test('an untouched file goes out as it is, its password with it', async ({ page }) => {
  await putSheet(page);
  await page.goto('./');
  await openFixture(page, 'encrypted-aes-256.pdf');
  await page.getByLabel('Password', { exact: true }).fill('user');
  await button(page, 'Open').tap();
  await form(page, 'reading').waitFor();
  await still(page);
  await shared(page).tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  const { readFileSync } = await import('node:fs');
  expect((await given(page))[0]?.bytes).toBe(
    readFileSync(`${FIXTURES}encrypted-aes-256.pdf`).toString('base64'),
  );
});

test('closing the sheet is no error and saves nothing', async ({ page }) => {
  await putSheet(page);
  await openChangedSample(page);
  await answer(page, 'AbortError');
  await still(page);
  await button(page, NEW).tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  await still(page);
  await expect(form(page, 'reading')).toBeVisible();
  await expect(button(page, NEW)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a file that took too long waits for a second press', async ({ page }) => {
  await putSheet(page);
  await page.addInitScript(() => {
    const post = Reflect.get(Worker.prototype, 'postMessage') as (...args: unknown[]) => void;
    const held: (() => void)[] = [];
    let free = false;
    const goOn = () => {
      free = true;
      for (const run of held.splice(0)) run();
    };
    Object.assign(window, { goOn });
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      const [message] = args as [{ path?: string[] } | undefined];
      if (message?.path?.at(-1) === 'assemble' && !free) held.push(() => post.apply(this, args));
      else post.apply(this, args);
    };
  });
  await openChangedSample(page);
  await still(page);
  await button(page, NEW).tap();
  await form(page, 'share-preparing').waitFor();
  await holds(page, 'preparing');
  // Taken back, with Back and in the bar, and asked for again.
  await page.goBack();
  await expect(form(page, 'reading')).toBeVisible();
  await still(page);
  await button(page, NEW).tap();
  await form(page, 'share-preparing').waitFor();
  await still(page);
  await button(page, 'Cancel').tap();
  await expect(form(page, 'reading')).toBeVisible();
  await still(page);
  await button(page, NEW).tap();
  await form(page, 'share-preparing').waitFor();
  // The press grows old, and only then is the file there.
  await page.evaluate(() => {
    (window as unknown as WithSheet).sheet.fresh = false;
  });
  await page.evaluate(() => (window as unknown as { goOn: () => void }).goOn());
  await form(page, 'share-ready').waitFor();
  expect(await given(page)).toEqual([]);
  await holds(page, 'ready');
  await form(page, 'share-ready').getByRole('button', { name: 'Share' }).tap();
  await form(page, 'reading').waitFor();
  expect(await given(page)).toHaveLength(1);
});

test('a file the sheet refuses can be saved to the device', async ({ page }) => {
  await putSheet(page);
  await openChangedSample(page);
  await answer(page, 'NotAllowedError');
  await still(page);
  await button(page, NEW).tap();
  await form(page, 'share-refused').waitFor();
  await holds(page, 'refused');
  const download = page.waitForEvent('download');
  await form(page, 'share-refused').getByRole('button', { name: 'Save' }).tap();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await form(page, 'share-saved').waitFor();
  await expect(form(page, 'reading')).toBeVisible();
  await expect(shared(page)).toBeVisible();
});

test('without a sheet for files the document is saved to the device', async ({ page }) => {
  await putSheet(page, false);
  await openSample(page);
  const download = page.waitForEvent('download');
  await button(page, 'Save to device').tap();
  await download;
  await expect(form(page, 'reading')).toBeVisible();
});

test('a full device says what is at stake and sends the file from the bar', async ({ page }) => {
  await putSheet(page);
  await openChangedSample(page);
  await still(page);
  await page.evaluate(() => {
    const full = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    IDBObjectStore.prototype.put = full;
    IDBObjectStore.prototype.add = full;
  });
  // Something to write: the page being read.
  await reader(page).evaluate((el) => el.scrollBy(0, 1200));
  await form(page, 'notice-session-full').waitFor();
  await holds(page, 'a full device');
  await expect(bar(page)).toContainText('Share the file so you do not lose them');
  // The sheet is closed again: the changes are still only in memory, and it is still said.
  await answer(page, 'AbortError');
  const share = form(page, 'notice-session-full').getByRole('button', { name: 'Share' });
  await share.tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  await still(page);
  await expect(form(page, 'notice-session-full')).toBeVisible();
  // Closed, it comes back with the next screen.
  await button(page, 'Close').tap();
  await form(page, 'reading').waitFor();
  await still(page);
  await button(page, 'Documents').tap();
  await form(page, 'notice-session-full').waitFor();
  await still(page);
  await button(page, 'Open the file').tap();
  await form(page, 'notice-session-full').waitFor();
  await answer(page, '');
  await still(page);
  await share.tap();
  await expect.poll(async () => (await given(page)).length).toBe(2);
  // Shared: nothing is at stake, and nothing more is said.
  await form(page, 'reading').waitFor();
  await still(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('changes that could not be kept for another reason are said, and can leave', async ({
  page,
}) => {
  await putSheet(page);
  await openChangedSample(page);
  // What comes back at the next start is written again, and is refused.
  await page.addInitScript(() => {
    const open = IDBDatabase.prototype as { transaction: (...asked: unknown[]) => unknown };
    const { transaction } = open;
    open.transaction = function (...asked) {
      if (asked[1] === 'readwrite' && [asked[0]].flat().includes('recto2:manifests')) {
        throw new Error('not written');
      }
      return transaction.apply(this, asked);
    };
  });
  await page.reload();
  const said = form(page, 'notice-session-unkept');
  await said.waitFor();
  await holds(page, 'a refused write');
  await expect(bar(page)).toContainText('Share the file so you do not lose them');
  await answer(page, '');
  await said.getByRole('button', { name: 'Share' }).tap();
  await expect.poll(async () => (await given(page)).length).toBe(1);
  // Shared: nothing is at stake, and nothing more is said.
  await form(page, 'reading').waitFor();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a sheet that never answers leaves Share alive, and the file can be saved', async ({
  page,
}) => {
  await putSheet(page);
  await openChangedSample(page);
  await page.evaluate(() => {
    let open = false;
    Navigator.prototype.share = () => {
      if (open) return Promise.reject(new DOMException('', 'InvalidStateError'));
      open = true;
      return new Promise(() => undefined);
    };
  });
  await still(page);
  await button(page, NEW).tap();
  await still(page);
  await button(page, NEW).tap();
  await form(page, 'share-refused').waitFor();
  const download = page.waitForEvent('download');
  await form(page, 'share-refused').getByRole('button', { name: 'Save' }).tap();
  await download;
  await expect(shared(page)).toBeVisible();
});

test('a mark and a text edit are in the file that is shared', async ({ page }) => {
  await putSheet(page);
  page.on('dialog', (dialog) => void dialog.accept());
  await openLarge(page, 'markdown-source.pdf');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Working with PDF/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  await body.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-edit-field]')).toBeFocused({ timeout: 20_000 });
  await page.keyboard.press('End');
  // Short enough for its line: one that runs into the text below is asked about first.
  for (const _ of 'Fixtures') await page.keyboard.press('Backspace');
  await page.keyboard.type('Notes');
  await page.keyboard.press('Escape');
  const edited = page.getByRole('button', { name: 'Edit text: Working with PDF Notes' });
  await expect(edited).toBeVisible({ timeout: 20_000 });
  await addBox(page, 'a mark of mine');
  await expect(page.locator('[data-selection-box]')).toBeVisible();
  await goSmall(page, 2);
  await form(page, 'reading').waitFor();
  await still(page);
  await button(page, NEW).tap();
  await expect(shared(page)).toBeVisible();
  const [sent] = await given(page);

  // On a device that has nothing of it.
  await forgetSession(page);
  await openLarge(page, 'sent.pdf', Buffer.from(sent?.bytes ?? '', 'base64'));
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(edited).toBeVisible({ timeout: 30_000 });
  expect(await boxTexts(page)).toEqual(['a mark of mine']);
});
