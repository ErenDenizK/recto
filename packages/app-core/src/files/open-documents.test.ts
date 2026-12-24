/**
 * Opening files the person chose, end to end against the real PDFium worker and this
 * browser's IndexedDB: each opened file is remembered in Recents under the `recto2:` database,
 * the sample is not, a file that fails is not, and "Clear recents" forgets them all, on screen
 * and in storage.
 */
import type { EngineEdit, SourceId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { resetEditRunner, runAction, whenIdle } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import { STORAGE_PREFIX } from '../index';
import { resetSave } from '../save/save';
import { resetSavedMarks, watchSavedMarks } from '../save/saved-marks';
import { resetPasswords } from '../workspace/password';
import { bootTestEngine, fixtureFile } from '../workspace/test-engine';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { openDocuments, recentOf } from './open-documents';
import { rememberFileHandle } from './open-files';
import {
  clearRecents,
  indexedDbRecentsBackend,
  parseRecentEntry,
  RECENTS_DB_NAME,
  recentsStore,
  setRecentsBackend,
} from './recents';
import { sampleFile } from './sample';

/** What the database holds, read through a connection of its own, as after a reload. */
async function storedNames(): Promise<string[]> {
  const records = await indexedDbRecentsBackend(indexedDB, RECENTS_DB_NAME).list();
  return records.map((record) => parseRecentEntry(record)?.name ?? '?').sort();
}

beforeAll(() => {
  bootTestEngine();
});

beforeEach(async () => {
  resetWorkspace();
  // The default backend: IndexedDB under the app's own name.
  setRecentsBackend(undefined);
  await clearRecents();
});

afterEach(() => {
  resetPasswords();
  resetSave();
  resetWorkspace();
  setRecentsBackend(undefined);
});

describe('openDocuments', () => {
  it('remembers each opened file in recto2: storage, and Clear recents forgets them', async () => {
    expect(RECENTS_DB_NAME.startsWith(STORAGE_PREFIX)).toBe(true);
    const picked = await fixtureFile('page-labels.pdf', 'labels.pdf');
    const handle = {
      kind: 'file' as const,
      name: picked.name,
      getFile: () => Promise.resolve(picked),
    };
    rememberFileHandle(picked, handle);
    const junk = new File([new Uint8Array(512).fill(1)], 'junk.pdf', { type: 'application/pdf' });
    const sample = sampleFile('en', await (await fixtureFile('simple-text.pdf')).arrayBuffer(), []);

    const report = await openDocuments([
      await fixtureFile('simple-text.pdf', 'report.pdf'),
      picked,
      junk,
      sample,
    ]);
    expect(report.opened.map((o) => o.name)).toEqual(['report.pdf', 'labels.pdf', sample.name]);
    expect(report.skipped.map((s) => s.name)).toEqual(['junk.pdf']);

    const entries = recentsStore.getState().entries;
    expect(entries.map((e) => [e.name, e.pages])).toEqual([
      ['labels.pdf', 8],
      ['report.pdf', 3],
    ]);
    expect(entries[0]?.handle).toBe(handle);
    expect(await storedNames()).toEqual(['labels.pdf', 'report.pdf']);
    expect((await indexedDB.databases()).map((db) => db.name)).toContain('recto2:recents:v1');

    expect(await clearRecents()).toBe(true);
    expect(recentsStore.getState().entries).toEqual([]);
    expect(await storedNames()).toEqual([]);
  });

  it('a file that is open already is shown again, with its work; changed on the disk it is another', async () => {
    const unwatch = watchSavedMarks();
    const model = () => workspaceStore.getState();
    const file = await fixtureFile('simple-text.pdf', 'a.pdf');
    const [a] = (await openDocuments([file])).opened;
    if (a === undefined) throw new Error('not opened');
    const page = model().workspace.documents[a.documentId]?.pages[0];
    if (page === undefined) throw new Error('no page');
    model().rotatePages([page.id], 90);
    await openDocuments([await fixtureFile('page-labels.pdf', 'b.pdf')]);
    expect(model().workspace.activeDocument).not.toBe(a.documentId);

    // The same file chosen again, alone or among others: the open one, its turned page kept.
    const again = await openDocuments([file]);
    expect(again.opened).toEqual([{ name: 'a.pdf', documentId: a.documentId, file }]);
    expect(model().workspace.activeDocument).toBe(a.documentId);
    expect(model().workspace.documents[a.documentId]?.pages[0]?.rotation).toBe(90);
    expect(model().workspace.documentOrder).toHaveLength(2);
    expect(recentOf(a.documentId)?.name).toBe('a.pdf');

    const saved = new File([await file.arrayBuffer()], 'a.pdf', {
      type: 'application/pdf',
      lastModified: file.lastModified + 1000,
    });
    await openDocuments([saved]);
    expect(model().workspace.documentOrder).toHaveLength(3);
    unwatch();
    resetSavedMarks();
  });

  it('a copy of an open file in another folder, dated alike, is a document of its own', async () => {
    const unwatch = watchSavedMarks();
    const bytes = await (await fixtureFile('simple-text.pdf')).arrayBuffer();
    const copy = () => {
      const file = new File([bytes], 'form.pdf', { type: 'application/pdf', lastModified: 1000 });
      const handle = {
        kind: 'file' as const,
        name: 'form.pdf',
        folder: {},
        getFile: () => Promise.resolve(file),
        createWritable: () => Promise.reject(new Error('not written here')),
        isSameEntry: (other: { folder?: object }) =>
          Promise.resolve(other.folder === handle.folder),
      };
      rememberFileHandle(file, handle);
      return file;
    };
    const [one, two] = [copy(), copy()];
    const [a] = (await openDocuments([one])).opened;
    const [b] = (await openDocuments([two])).opened;
    expect(b?.documentId).not.toBe(a?.documentId);
    expect((await openDocuments([one])).opened[0]?.documentId).toBe(a?.documentId);
    expect(workspaceStore.getState().workspace.documentOrder).toHaveLength(2);
    unwatch();
    resetSavedMarks();
  });

  it('of two files with one name in one drop, the one that opens keeps its own handle', async () => {
    const file = await fixtureFile('simple-text.pdf', 'form.pdf');
    const junk = new File([new Uint8Array(512).fill(1)], 'form.pdf', { type: 'application/pdf' });
    const handleOf = (of: File) => {
      const handle = { kind: 'file' as const, name: of.name, getFile: () => Promise.resolve(of) };
      rememberFileHandle(of, handle);
      return handle;
    };
    handleOf(junk);
    const own = handleOf(file);
    const { opened, skipped } = await openDocuments([junk, file]);
    expect([opened.length, skipped.length]).toEqual([1, 1]);
    expect(recentsStore.getState().entries.map((entry) => entry.handle)).toEqual([own]);
  });

  it('a mark being made as a dropped file finishes opening is kept, on its own document', async () => {
    const model = () => workspaceStore.getState();
    const [a] = (await openDocuments([await fixtureFile('simple-text.pdf', 'a.pdf')])).opened;
    const source = Object.keys(model().workspace.sources)[0] as SourceId;
    const mark = (id: string, wait: Promise<void>) =>
      runAction(async () => {
        await wait;
        const edit = { id, source, pageIndex: 0, kind: 'annotation.create', payload: {} };
        return { edits: [edit as unknown as EngineEdit], label: 'mark', value: id };
      }, 'untold');
    let finish: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const first = mark('first', slow);
    const opening = openDocuments([await fixtureFile('simple-text.pdf', 'dropped.pdf')]);
    // The file is read and ready; the pen is still down, and draws once more.
    await expect.poll(() => Object.keys(model().files)).toHaveLength(2);
    const second = mark('second', Promise.resolve());
    finish();
    expect(await Promise.all([first, second])).toEqual(['first', 'second']);
    const [dropped] = (await opening).opened;
    expect(model().workspace.engineEdits.map((edit) => edit.id)).toEqual(['first', 'second']);
    expect(model().workspace.activeDocument).toBe(dropped?.documentId);
    expect(model().undo()).toBeUndefined();
    model().focusDocument(a?.documentId ?? null);
    expect(model().undo()).toBe('mark');
    await whenIdle();
    resetEditRunner();
  });

  it('says of a file that asked for a password that it is locked', async () => {
    const service = getEngineService();
    service.setPasswordPrompt(() => Promise.resolve('user'));
    await openDocuments([await fixtureFile('encrypted-aes-256.pdf', 'locked.pdf')]);
    service.setPasswordPrompt(undefined);
    expect(recentsStore.getState().entries[0]).toMatchObject({ name: 'locked.pdf', locked: true });
  });

  it('a reopen from Recents moves its row rather than adding one', async () => {
    await openDocuments([await fixtureFile('simple-text.pdf', 'a.pdf')]);
    const [row] = recentsStore.getState().entries;
    if (row === undefined) throw new Error('not remembered');
    // The file changed on disk since (another size): still the same row.
    await openDocuments([await fixtureFile('page-labels.pdf', 'a.pdf')], { replaces: row.id });
    const entries = recentsStore.getState().entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]?.pages).toBe(8);
    expect(await storedNames()).toEqual(['a.pdf']);
  });
});
