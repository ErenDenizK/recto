/**
 * Which saved file has a password (PF-51), against the real engine: a locked document keeps its
 * own, whatever is added to it and wherever its pages go; an open one gets none, and says so where
 * locked pages stand in it; after a reload too; and Print has none in its way.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import {
  deletePages,
  duplicatePagesInPlace,
  extractPages,
  insertBlankPage,
  insertPdfPages,
} from '../pages';
import { printPages } from '../print/print-pages';
import { wakeDocument } from '../session';
import { openSession } from '../session/session';
import { openSessionStorage } from '../session/storage';
import { documentSources, resetWorkspace, workspaceStore } from '../workspace';
import { fixtureFile } from '../workspace/test-engine';
import { defaultExportDependencies, prepareExport, saveLosses } from './export';
import { resetSavedMarks, watchSavedMarks } from './saved-marks';
import { bootSaveTestEngine } from './test-engine';

const LOCKED = 'encrypted-aes-256.pdf';
const model = () => workspaceStore.getState();
const pagesOf = (id: DocumentId) => model().workspace.documents[id]?.pages.map((p) => p.id) ?? [];
const typing = (password: string | null) =>
  getEngineService().setPasswordPrompt(() => Promise.resolve(password));

async function open(name: string): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile(name)]);
  if (!opened[0]) throw new Error(`${name} did not open`);
  return opened[0].documentId;
}

/** Whether the file a save of `id` writes asks for the password `user`, and its page count. */
async function written(
  id: DocumentId,
): Promise<{ readonly locked: boolean; readonly pages: number }> {
  // On the screen a document just made is opened by its first page.
  const doc = model().workspace.documents[id];
  for (const source of doc === undefined ? [] : documentSources(doc)) {
    await getEngineService().ensureOpen(source);
  }
  const built = await prepareExport(id, {}, defaultExportDependencies());
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  const service = getEngineService();
  let asked = false;
  service.setPasswordPrompt(() => {
    asked = true;
    return Promise.resolve('user');
  });
  const again = await service.open(new File([built.value.bytes], 'saved.pdf'));
  typing('user');
  if (!again.ok) throw new Error(again.error.message);
  await service.close(again.value.id);
  expect(built.value.sourceNotes.securityRemoved).toEqual(
    asked || !saveLosses(id).password ? [] : [LOCKED],
  );
  return { locked: asked, pages: again.value.document.pageCount };
}

async function reset(): Promise<void> {
  await whenIdle();
  resetWorkspace();
  resetEditRunner();
  resetSavedMarks();
}

beforeAll(bootSaveTestEngine);
beforeEach(() => {
  watchSavedMarks();
  typing('user');
});
afterEach(async () => {
  await reset();
  getEngineService().setPasswordPrompt(undefined);
});

describe('the password of a saved file', { timeout: 40_000 }, () => {
  it('is the locked file’s, with pages of another in it, in front too', async () => {
    const id = await open(LOCKED);
    const count = pagesOf(id).length;
    const added = await insertPdfPages([await fixtureFile('simple-text.pdf')], {
      document: id,
      index: 0,
    });
    expect(added.ok).toBe(true);
    expect(saveLosses(id).password).toBe(false);
    expect(await written(id)).toEqual({ locked: true, pages: count + 3 });
  });

  it('is not put on an open file by locked pages: that is said', async () => {
    const id = await open('simple-text.pdf');
    await insertPdfPages([await fixtureFile(LOCKED)], { document: id, index: 0 });
    expect(saveLosses(id).password).toBe(true);
    expect((await written(id)).locked).toBe(false);
  });

  it('goes along with pages taken out into a new document, a copied one too', async () => {
    const id = await open(LOCKED);
    const [first] = pagesOf(id);
    if (first === undefined) throw new Error('no page');
    const taken = extractPages([first], { title: 'taken', keep: true });
    if (!taken.ok) throw new Error(taken.code);
    expect(await written(taken.documentId)).toEqual({ locked: true, pages: 1 });

    const copied = await duplicatePagesInPlace([first]);
    if (!copied.ok) throw new Error(copied.code);
    const copy = extractPages(copied.pages, { title: 'a copy' });
    if (!copy.ok) throw new Error(copy.code);
    expect(saveLosses(copy.documentId).password).toBe(false);
    // The locked file itself is no longer open.
    model().closeDocument(taken.documentId);
    model().closeDocument(id);
    expect(saveLosses(copy.documentId).password).toBe(false);
    expect(await written(copy.documentId)).toEqual({ locked: true, pages: 1 });
  });

  it('stays on pages taken out, with a blank page or another file put before them', async () => {
    const id = await open(LOCKED);
    const [first, second] = pagesOf(id);
    if (first === undefined || second === undefined) throw new Error('no pages');
    const taken = extractPages([first], { title: 'taken', keep: true });
    if (!taken.ok) throw new Error(taken.code);
    expect((await insertBlankPage({ document: taken.documentId, index: 0 })).ok).toBe(true);
    expect(saveLosses(taken.documentId).password).toBe(false);
    await insertPdfPages([await fixtureFile('simple-text.pdf')], {
      document: taken.documentId,
      index: 0,
    });
    expect(saveLosses(taken.documentId).password).toBe(false);
    expect(await written(taken.documentId)).toEqual({ locked: true, pages: 5 });
    // A blank page that was there before them is no file's either.
    await insertBlankPage({ document: id, index: 0 });
    const [blank] = pagesOf(id);
    if (blank === undefined) throw new Error('no page');
    const both = extractPages([blank, second], { title: 'both', keep: true });
    if (!both.ok) throw new Error(both.code);
    expect(await written(both.documentId)).toEqual({ locked: true, pages: 2 });
  });

  it('is not put on pages taken out of an open file by locked ones before them', async () => {
    const id = await open('simple-text.pdf');
    const taken = extractPages(pagesOf(id).slice(0, 1), { title: 'taken', keep: true });
    if (!taken.ok) throw new Error(taken.code);
    await insertPdfPages([await fixtureFile(LOCKED)], { document: taken.documentId, index: 0 });
    expect(saveLosses(taken.documentId).password).toBe(true);
    expect((await written(taken.documentId)).locked).toBe(false);
  });

  /** A session on a database of the test's own, as a page load opens it. */
  async function session(name: string) {
    const opened = await openSessionStorage({ name });
    if (!opened.ok) throw new Error(opened.reason);
    return openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
  }
  /** The locked file with only a copy of its first page left, kept; answers with its session. */
  async function onlyCopyKept(name: string) {
    const before = await session(name);
    const id = await open(LOCKED);
    const [first] = pagesOf(id);
    const copied = await duplicatePagesInPlace(first === undefined ? [] : [first]);
    if (!copied.ok) throw new Error(copied.code);
    deletePages(pagesOf(id).filter((page) => !copied.pages.includes(page)));
    await before.flush();
    await before.stop();
    await reset();
    return { id, pages: copied.pages, tabId: before.tabId };
  }

  it.each([false, true])(
    'is kept after a reload, when only a copied page is left of the file (quiet: %s)',
    async (quiet) => {
      const name = `lock-${String(Date.now())}`;
      const { id, pages, tabId } = await onlyCopyKept(name);
      const after = await session(name);
      let asked = 0;
      getEngineService().setPasswordPrompt(() => {
        asked++;
        return Promise.resolve('user');
      });
      try {
        expect((await after.list()).sessions[0]?.documents[0]?.locked).toBe(true);
        expect(await after.restore(tabId, { quiet })).toMatchObject({ ok: true });
        // A quiet start shows no locked document by itself, so it asks for nothing (DSN-150).
        expect(asked).toBe(quiet ? 0 : 1);
        expect(model().workspace.activeDocument).toBe(quiet ? undefined : id);
        expect(await wakeDocument(id)).toEqual({ ok: true });
        expect(asked).toBe(1);
        expect(pagesOf(id)).toEqual(pages);
        expect(saveLosses(id).password).toBe(false);
        expect(await written(id)).toEqual({ locked: true, pages: 1 });
      } finally {
        await after.stop();
        indexedDB.deleteDatabase(name);
      }
    },
  );

  it('is asked for again later where it was not given: such a copy does not come back open', async () => {
    const name = `lock-${String(Date.now())}`;
    const { id, tabId } = await onlyCopyKept(name);
    let last = await session(name);
    try {
      typing(null);
      expect(await last.restore(tabId)).toMatchObject({ ok: false, code: 'nothing-loaded' });
      await last.stop();
      typing('user');
      // Beside another document that came back, what waits is written anew.
      last = await session(name);
      const beside = await open('simple-text.pdf');
      expect(await last.restore(tabId, { join: true })).toMatchObject({ ok: true });
      expect(pagesOf(beside)).toHaveLength(3);
      expect(await written(id)).toEqual({ locked: true, pages: 1 });
    } finally {
      await last.stop();
      indexedDB.deleteDatabase(name);
    }
  });

  it('is in no one’s way when a changed locked file is printed', async () => {
    const id = await open(LOCKED);
    const [first] = pagesOf(id);
    if (first !== undefined) model().rotatePages([first], 90);
    typing(null);
    const count = pagesOf(id).length;
    const sizes: number[] = [];
    const printed = await printPages(id, (page) => {
      sizes.push(page.size.width);
      page.bitmap.close();
      return Promise.resolve();
    });
    expect(printed).toEqual({ ok: true, pageCount: count });
    expect(sizes).toHaveLength(count);
  });
});
