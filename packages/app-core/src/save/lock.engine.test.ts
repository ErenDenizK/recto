/**
 * Which saved file has a password (PF-51), against the real engine: a locked document keeps its
 * own, whatever is added to it and wherever its pages go; an open one gets none, and says so where
 * locked pages stand in it; after a reload too; and Print has none in its way.
 */
import type { DocumentId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { deletePages, duplicatePagesInPlace, extractPages, insertPdfPages } from '../pages';
import { printPages } from '../print/print-pages';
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

  it('is kept after a reload, when only a copied page is left of the file', async () => {
    const name = `lock-${String(Date.now())}`;
    const session = async () => {
      const opened = await openSessionStorage({ name });
      if (!opened.ok) throw new Error(opened.reason);
      return openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
    };
    const before = await session();
    const id = await open(LOCKED);
    const [first] = pagesOf(id);
    const copied = await duplicatePagesInPlace(first === undefined ? [] : [first]);
    if (!copied.ok) throw new Error(copied.code);
    deletePages(pagesOf(id).filter((page) => !copied.pages.includes(page)));
    await before.flush();
    await before.stop();
    await reset();
    const after = await session();
    try {
      expect(await after.restore(before.tabId)).toMatchObject({ ok: true });
      expect(pagesOf(id)).toEqual(copied.pages);
      expect(saveLosses(id).password).toBe(false);
      expect(await written(id)).toEqual({ locked: true, pages: 1 });
    } finally {
      await after.stop();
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
