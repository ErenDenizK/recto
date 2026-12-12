/**
 * Edit text (DSN-109), against the built app: the mode pill's middle button opens the edit mode
 * with its rail (every tool shown, only edit text working), a paragraph opens under a press and
 * from the keyboard, typed Turkish letters the font lacks are said in one line, Escape commits,
 * undo and redo step through the edit one action at a time, and reading again keeps it.
 *
 * Edit text is the engine's work (its paragraphs, its dry run, its writes), so this spec runs it.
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

const targets = (page: Page) => page.locator('[data-edit-target]');
const heading = (page: Page) => page.getByRole('button', { name: /^Edit text: Working with PDF/ });
const rail = (page: Page) => page.locator('[data-piece="rail"]');
const editor = (page: Page) => page.locator('[data-edit-editor]');

/** Opens the fixture by a drop, as a drag from the desktop would, and waits for its first page. */
async function openFixture(page: Page): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).waitFor();
  await page.evaluate((data) => {
    const transfer = new DataTransfer();
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([bytes], 'markdown-source.pdf', { type: 'application/pdf' }));
    document.body.dispatchEvent(
      new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
  }, readFileSync(FIXTURE).toString('base64'));
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
}

/** The committed editor is gone once the page shows the change. */
async function committed(page: Page): Promise<void> {
  await expect(editor(page)).toHaveCount(0, { timeout: 20_000 });
}

test('the edit mode shows every tool, and every one is enabled', async ({ page }) => {
  await openFixture(page);
  await expect(rail(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(rail(page)).toBeVisible();

  const tools = rail(page).locator('[data-tool]');
  await expect(tools).toHaveCount(9);
  const text = rail(page).locator('[data-tool="text"]');
  await expect(text).toHaveAttribute('aria-pressed', 'true');
  await expect(text).toBeEnabled();
  for (const tool of await tools.all()) await expect(tool).toBeEnabled();
  // Nothing to undo yet: opening the file is not an edit.
  await expect(rail(page).getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(rail(page).getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  await expect(targets(page)).toHaveCount(0);
});

test('a heading takes Turkish letters, commits, undoes, redoes and stays', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toBeVisible({ timeout: 30_000 });

  // A press at the heading's end puts the caret there.
  const box = await heading(page).boundingBox();
  if (!box) throw new Error('The heading has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height / 2);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type(' ğşıİ');
  // The heading's font has none of them: one line says which, and the face they are set in.
  await expect(page.locator('[data-edit-note]')).toContainText('This font has no');
  await expect(page.locator('[data-edit-preview]')).toBeVisible();
  // The line stands in the frame's bottom band, over none of the page's text (DSN-109).
  // The pill rises into place (DSN-119): read it once the stage is still.
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLElement & { inspect?: { settled(): boolean } }>('[data-stage="app"]')
        ?.inspect?.settled() === true,
  );
  const note = await page.locator('[data-piece="edit"]').boundingBox();
  if (!note) throw new Error('The note has no box');
  expect(note.y + note.height).toBe(900 - 16);
  const covered = await targets(page).evaluateAll(
    (els, n) =>
      els
        .map((el) => el.getBoundingClientRect())
        .filter(
          (b) =>
            b.left < n.x + n.width && b.right > n.x && b.top < n.y + n.height && b.bottom > n.y,
        ).length,
    note,
  );
  expect(covered).toBe(0);
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');

  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures');
  await expect(undo).toBeDisabled();
  await expect(redo).toBeEnabled();
  await page.keyboard.press('Control+Shift+Z');
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');
  await expect(redo).toBeDisabled();

  // Reading again keeps the edit; coming back finds it.
  await page.getByRole('button', { name: 'Read', exact: true }).click();
  await expect(rail(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(heading(page)).toHaveAccessibleName('Edit text: Working with PDF Fixtures ğşıİ');
});

test('a press right after redo opens the paragraph, as redone, at once', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: (A )?Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const field = page.locator('[data-edit-field]');
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + 4, box.y + 6);
  await expect(field).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.type('A ');
  await page.keyboard.press('Escape');
  await committed(page);
  await expect(body).toHaveAccessibleName(/^Edit text: A Test/);

  const undo = rail(page).getByRole('button', { name: 'Undo', exact: true });
  const redo = rail(page).getByRole('button', { name: 'Redo', exact: true });
  await undo.click();
  await expect(body).toHaveAccessibleName(/^Edit text: Test/, { timeout: 20_000 });
  // The press lands while the redo is still being written to the page: it opens the paragraph
  // once the page holds it, with the redone text, without a second press.
  await redo.click();
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  await expect(field).toBeFocused({ timeout: 20_000 });
  await expect(field).toHaveValue(/^A Test fixtures are small/);
});

test('the keyboard opens a paragraph, and text no font has is refused in one line', async ({
  page,
}) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  await body.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  await page.keyboard.type('漢');
  await expect(page.locator('[data-edit-note]')).toHaveText('This font cannot write 漢.');
  await expect(page.getByRole('status').filter({ hasText: 'This font cannot write' })).toHaveCount(
    1,
  );
  // Escape cannot write it: the editor stays, with the line. Undo drops the draft instead.
  await page.keyboard.press('Escape');
  await expect(editor(page)).toHaveCount(1);
  await page.keyboard.press('Control+Z');
  await committed(page);
  await expect(body).toHaveAccessibleName(/^Edit text: Test fixtures are small/);
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);
});

test('what was typed shows while the question of running over stands', async ({ page }) => {
  await openFixture(page);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const body = page.getByRole('button', { name: /^Edit text: Test fixtures are small/ });
  await expect(body).toBeVisible({ timeout: 30_000 });
  const box = await body.boundingBox();
  if (!box) throw new Error('The paragraph has no box');
  await page.mouse.click(box.x + box.width - 3, box.y + box.height - 4);
  await expect(page.locator('[data-edit-field]')).toBeFocused();
  // The moment the question comes, the engine's preview of the text and the editor's laid-out
  // lines, as boxes.
  const asked = page.evaluate(
    () =>
      new Promise<{ preview: DOMRect | null; area: DOMRect | null }>((resolve) => {
        const read = () => {
          if (!document.querySelector('[data-edit-note]')?.textContent?.includes('runs into')) {
            return false;
          }
          observer.disconnect();
          const preview = document.querySelector<HTMLCanvasElement>('[data-edit-preview]');
          resolve({
            preview: preview && !preview.hidden ? preview.getBoundingClientRect() : null,
            area: document.querySelector('[data-edit-editor]')?.getBoundingClientRect() ?? null,
          });
          return true;
        };
        const observer = new MutationObserver(read);
        observer.observe(document.body, { subtree: true, childList: true, characterData: true });
      }),
  );
  await page.keyboard.type(' and then some more words to make it run long'.repeat(4));
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-edit-note]')).toContainText('The text runs into what is below.');
  const { preview, area } = await asked;
  if (!area) throw new Error('No editor');
  // The preview reaches the last laid-out line: it is the text as typed, not an older one.
  expect(preview).not.toBeNull();
  expect((preview?.bottom ?? 0) + 6).toBeGreaterThanOrEqual(area.bottom);
  await expect(editor(page)).toHaveCount(1);
});

test('a page whose text cannot be changed says so once and offers nothing (PF-29)', async ({
  page,
}) => {
  // The sample's cover paints its title through a text clip, so none of its text is editable.
  await page.goto('./');
  await page.getByRole('button', { name: 'Open the sample' }).click();
  await expect(page.locator('[data-page-index="0"] canvas[data-layer="page"]')).toHaveAttribute(
    'data-state',
    'rendered',
    { timeout: 30_000 },
  );
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.locator('[data-edit-note]')).toHaveText(
    "This page's design cannot be kept if its text changes, so it is left as it is.",
    { timeout: 30_000 },
  );
  await expect(page.locator('[data-edit-layer="0"] [data-edit-target]')).toHaveCount(0);

  // The next page alone in view: its text offers itself and the line goes.
  await page.locator('[data-reader-viewport]').evaluate((el) => {
    const next = el.querySelector('[data-page-index="1"]')?.getBoundingClientRect();
    el.scrollTop += (next?.top ?? 0) - el.getBoundingClientRect().top;
  });
  await expect(page.locator('[data-edit-layer="1"] [data-edit-target]').first()).toBeAttached({
    timeout: 30_000,
  });
  await expect(page.locator('[data-edit-note]')).toHaveCount(0);
});
