/**
 * What a person did last is there after a reload, however soon it came (PF-39), against the built
 * app with the engine: a page turned, a stroke, a text edit left, the words of a paragraph and of a
 * text box still open, an undo, and a document closed. The page goes at a few moments after the last
 * input event; what came back is read from this tab's kept session, which the launch writes from
 * the documents it restored.
 */
import { readFileSync } from 'node:fs';

import { expect, type Page, test } from '@playwright/test';

import { chromiumLaunchOptions } from '../../../tooling/playwright-chromium.ts';

/** Headless Chromium draws WebGL2 through SwiftShader. */
const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const FIXTURE = readFileSync(
  new URL('../../../test/fixtures/markdown-source.pdf', import.meta.url),
);

/** When the page goes, ms after the last input: at once, as the engine works, behind a write. */
const MOMENTS = [0, 60, 150];

test.describe.configure({ timeout: 60_000 });
test.use({
  launchOptions: { ...chromiumLaunchOptions(), args: GL_ARGS },
  deviceScaleFactor: 1,
  locale: 'en-US',
  viewport: { width: 1440, height: 900 },
});

test.beforeEach(({ page }) => {
  // A reload while a change is not on the device yet asks first; the person leaves.
  page.on('dialog', (dialog) => void dialog.accept());
});

const firstPage = (page: Page) => page.locator('[data-page-index="0"] canvas[data-layer="page"]');
const home = (page: Page) => page.getByRole('button', { name: 'Open a PDF' });
const edit = (page: Page) => page.getByRole('button', { name: 'Edit', exact: true });
const rail = (page: Page, tool: string) =>
  page.locator(`[data-piece="rail"] [data-tool="${tool}"]`);

async function open(page: Page): Promise<void> {
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const raw = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([raw], 'source.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, FIXTURE.toString('base64'));
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
}

/** The turn of the first page and the edits of the document as this tab keeps them; null: none. */
function kept(page: Page): Promise<{ turn: number; edits: string } | null> {
  return page.evaluate(async () => {
    const answer = <T>(request: IDBRequest<T>) =>
      new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('no answer'));
      });
    const db = await answer(indexedDB.open('recto2:session:v1'));
    const tab = sessionStorage.getItem('recto2:session:tab:v1') ?? '';
    const store = db.transaction('recto2:manifests').objectStore('recto2:manifests');
    const record = (await answer(store.get(tab))) as { text: string } | undefined;
    db.close();
    if (record === undefined) return null;
    const { history } = JSON.parse(record.text) as {
      history: {
        present: number;
        entries: { documents: number[]; engineEdits: number[] }[];
        documents: { pages: number[] }[];
        pages: { rotation: number }[];
        edits: { kind: string; payload: unknown }[];
      };
    };
    const entry = history.entries[history.present];
    const document = history.documents[entry?.documents[0] ?? -1];
    if (entry === undefined || document === undefined) return null;
    const edits = entry.engineEdits.map((i) => history.edits[i]);
    return {
      turn: history.pages[document.pages[0] ?? -1]?.rotation ?? 0,
      edits: JSON.stringify(edits.map((e) => [e?.kind, e?.payload])),
    };
  });
}

/** Does `last`, and has the page reload itself `moment` ms after the `event` it ends with. */
async function goesAfter(
  page: Page,
  moment: number,
  event: string,
  last: () => Promise<unknown>,
): Promise<void> {
  await page.evaluate(
    ({ event, moment }) => {
      (window as { left?: boolean }).left = false;
      const go = (e: Event) => {
        // The key of a shortcut, not the Control before it.
        if ((e as KeyboardEvent).key === 'Control') return;
        removeEventListener(event, go, true);
        setTimeout(() => location.reload(), moment);
      };
      addEventListener(event, go, true);
    },
    { event, moment },
  );
  // The page may go before the input is answered.
  await last().catch(() => undefined);
  await page.waitForFunction(() => (window as { left?: boolean }).left === undefined);
  await expect(firstPage(page).or(home(page)).first()).toBeVisible({ timeout: 30_000 });
}

/** The document is back on screen, and its session is this tab's again. */
async function back(page: Page): Promise<{ turn: number; edits: string }> {
  await expect(firstPage(page)).toHaveAttribute('data-state', 'rendered', { timeout: 30_000 });
  await expect(page.locator('[data-notice]')).toHaveCount(0);
  await expect.poll(() => kept(page), { timeout: 10_000 }).not.toBeNull();
  const now = await kept(page);
  if (now === null) throw new Error('not kept');
  return now;
}

async function start(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await open(page);
  await back(page);
}

async function readyToTurn(page: Page) {
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await page.locator('[role="option"][aria-posinset="1"]').click();
  const rotate = page.getByRole('button', { name: 'Rotate', exact: true });
  await rotate.waitFor();
  return rotate;
}

/** The page's running title, with room behind it, open in the edit mode, the caret at its end. */
async function openTitle(page: Page): Promise<void> {
  await edit(page).click();
  const title = page.getByRole('button', { name: /^Edit text: Fixture Handbook/ }).first();
  await expect(title).toBeVisible({ timeout: 30_000 });
  const box = await title.boundingBox();
  if (!box) throw new Error('The title has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  // The press may land before the last letter, when it is narrow.
  await page.keyboard.press('End');
}

test('a page turned, and a turn undone', async ({ page }) => {
  await start(page);
  for (const moment of MOMENTS) {
    const { turn } = await back(page);
    const rotate = await readyToTurn(page);
    await goesAfter(page, moment, 'click', () => rotate.click());
    expect((await back(page)).turn, `turned, ${moment} ms`).toBe((turn + 90) % 360);

    await (await readyToTurn(page)).click();
    await expect.poll(async () => (await kept(page))?.turn).toBe((turn + 180) % 360);
    await goesAfter(page, moment, 'keydown', () => page.keyboard.press('Control+z'));
    expect((await back(page)).turn, `undone, ${moment} ms`).toBe((turn + 90) % 360);
  }
});

test('a stroke', async ({ page }) => {
  await start(page);
  for (const [n, moment] of MOMENTS.entries()) {
    await edit(page).click();
    await rail(page, 'pen').click();
    await page.locator('[data-mark-layer="0"]').waitFor();
    const sheet = await page.locator('[data-page-index="0"]').boundingBox();
    if (!sheet) throw new Error('no page');
    const y = Math.max(sheet.y, 90) + 200 + n * 60;
    await page.mouse.move(sheet.x + 120, y);
    await page.mouse.down();
    for (let i = 1; i < 8; i++) await page.mouse.move(sheet.x + 120 + i * 14, y + (i % 2) * 12);
    await goesAfter(page, moment, 'pointerup', () => page.mouse.up());
    const { edits } = await back(page);
    expect(edits.split('annotation.create'), `${moment} ms`).toHaveLength(n + 2);
  }
});

/** The title as the engine reads it from the page: the words are not only in the store. */
async function titleOnPage(page: Page, name: string): Promise<void> {
  await edit(page).click();
  const title = page.getByRole('button', { name: /^Edit text: Fixture Handbook/ }).first();
  await expect(title).toHaveAccessibleName(`Edit text: ${name}`, { timeout: 30_000 });
}

test('a text edit just left', async ({ page }) => {
  await start(page);
  for (const [n, moment] of MOMENTS.entries()) {
    await openTitle(page);
    await page.keyboard.type(` L${n}`);
    await goesAfter(page, moment, 'keydown', () => page.keyboard.press('Escape'));
    expect((await back(page)).edits, `${moment} ms`).toContain(` L${n}`);
  }
  await titleOnPage(page, 'Fixture Handbook L0 L1 L2');
});

test('the words of a paragraph still open', async ({ page }) => {
  await start(page);
  for (const [n, moment] of MOMENTS.entries()) {
    await openTitle(page);
    await page.keyboard.type(' O');
    await goesAfter(page, moment, 'input', () => page.keyboard.press(String(n)));
    expect((await back(page)).edits, `${moment} ms`).toContain(` O${n}`);
  }
  await titleOnPage(page, 'Fixture Handbook O0 O1 O2');
});

test('the words of a text box still open', async ({ page }) => {
  await start(page);
  for (const [n, moment] of MOMENTS.entries()) {
    await edit(page).click();
    await rail(page, 'textbox').click();
    const sheet = await page.locator('[data-page-index="0"]').boundingBox();
    if (!sheet) throw new Error('no page');
    await page.mouse.click(sheet.x + 200, Math.max(sheet.y, 90) + 250 + n * 60);
    await expect(page.locator('[data-textbox-editor]')).toBeFocused();
    await page.keyboard.type('Box');
    await goesAfter(page, moment, 'input', () => page.keyboard.press(String(n)));
    expect((await back(page)).edits, `${moment} ms`).toContain(`"Box${n}"`);
  }
});

test('a document closed stays closed', async ({ page }) => {
  await start(page);
  for (const moment of MOMENTS) {
    await page.getByRole('button', { name: 'More' }).click();
    const close = page.getByRole('menuitem', { name: 'Close document' });
    await close.waitFor();
    await goesAfter(page, moment, 'click', () => close.click());
    await expect(home(page), `${moment} ms`).toBeVisible();
    expect(await kept(page)).toBeNull();
    await open(page);
    await back(page);
  }
});
