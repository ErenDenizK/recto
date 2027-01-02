/**
 * The session and the save end to end, with the real engine (PDFium and the assembly worker)
 * and the real IndexedDB: a change made through the workspace is kept, a second session on
 * the same database (as a reload makes) lists and restores it exactly, a discard and Forget
 * everything leave nothing, and the restored document saves as a verified PDF that carries the
 * change, with the dirty flag clearing on save and coming back on the next change. Ported in
 * part from the old app's `session/restore.test.ts` (kept records, Start fresh, locks and the
 * compact edition are not in this outcome).
 */
import {
  checkWorkspaceInvariants,
  deserializeHistoryTail,
  type DocumentId,
  type PageId,
  rotatePages,
  serializeHistoryTail,
  setMetadata,
  type SourceId,
  type VirtualDocument,
  type Workspace,
} from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAnnotations } from '../annotations/actions';
import {
  onEditFailure,
  readAnnotations,
  registerEditPreparer,
  resetEditRunner,
  scheduleReconcile,
  wakeDocument,
  whenIdle,
} from '../annotations/edit-runner';
import { getEngineService, getAssembler } from '../engine';
import { openDocuments } from '../files/open-documents';
import { rememberFileHandle } from '../files/open-files';
import {
  clearRecents,
  loadRecents,
  memoryRecentsBackend,
  type RecentEntry,
  recentsStore,
  REMOVALS_KEY,
  setRecentsBackend,
} from '../files/recents';
import { finishRemovals } from '../files/removals';
import { STORAGE_PREFIX } from '../index';
import {
  resetSave,
  rememberDocumentHandle,
  saveDocument,
  type WritableFileHandle,
} from '../save/save';
import { readyFile } from '../save/share';
import { isInFile, resetSavedMarks, savedStore } from '../save/saved-marks';
import { bootSaveTestEngine } from '../save/test-engine';
import { documentFingerprint, recallPosition } from '../viewer/navigation';
import { viewStore } from '../viewer/view-store';
import { fixtureFile } from '../workspace/test-engine';
import { documentSources, resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { NewerFormatError, parseSessionManifest, parseSessionView, SESSION_FORMAT } from './format';
import { openSession, type Session } from './session';
import {
  MANIFESTS_STORE,
  openSessionStorage,
  type SessionStorage,
  SESSION_DB_NAME,
  SOURCES_STORE,
  VIEWS_STORE,
} from './storage';
import { claimTabLock, claimThisTab, TAB_ID_KEY } from './tabs';
import { listSessions, restoreSession } from './restore';
import { buildSessionManifest } from './snapshot';

const model = () => workspaceStore.getState();

let dbName: string;
const sessions: Session[] = [];

/** A session on the test database, as a page load opens it. */
async function load(): Promise<Session> {
  return (await loadWithStorage()).session;
}

/** The same, and its storage, for a fault put into it. */
async function loadWithStorage(): Promise<{ session: Session; storage: SessionStorage }> {
  const opened = await openSessionStorage({ name: dbName });
  if (!opened.ok) throw new Error(`IndexedDB unavailable: ${opened.reason}`);
  const session = await openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
  sessions.push(session);
  return { session, storage: opened.storage };
}

/** The page goes away: its session stops writing and lets its lock go; the stores empty. */
async function reload(session: Session): Promise<Session> {
  await leave(session);
  return load();
}

async function leave(session: Session): Promise<void> {
  await session.flush();
  await session.stop();
  resetWorkspace();
  resetEditRunner();
  resetSavedMarks();
  resetSave();
  viewStore.getState().resetView();
}

async function openFixtures(): Promise<DocumentId[]> {
  const { opened } = await model().openFiles([
    await fixtureFile('simple-text.pdf'),
    await fixtureFile('outline-named-dests.pdf', 'outline.pdf'),
  ]);
  return opened.map((o) => o.documentId);
}

/** `count` rotations of the first page of `doc`, one history step each. */
function rotate(doc: DocumentId, count: number): void {
  for (let i = 0; i < count; i++) {
    const page = model().workspace.documents[doc]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    model().applyOperation((ws) => rotatePages(ws, [page], 90), `Rotate ${i}`);
  }
}

/** The raw records of both stores of the test database. */
async function rawCounts(): Promise<{ manifests: number; sources: number }> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(dbName);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('open failed'));
  });
  const count = (store: string) =>
    new Promise<number>((resolve, reject) => {
      const req = db.transaction(store, 'readonly').objectStore(store).count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('count failed'));
    });
  const counts = { manifests: await count(MANIFESTS_STORE), sources: await count(SOURCES_STORE) };
  db.close();
  return counts;
}

/** A file handle in memory, as the open path gives one for a picked file. */
function memoryHandle(name: string): WritableFileHandle & { bytes: Uint8Array<ArrayBuffer> } {
  const handle = {
    kind: 'file' as const,
    name,
    bytes: new Uint8Array(0),
    getFile: () => Promise.resolve(new File([handle.bytes], name, { type: 'application/pdf' })),
    createWritable: () => {
      const chunks: Uint8Array[] = [];
      return Promise.resolve({
        write: (data: BufferSource) => {
          const view = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
          chunks.push(view.slice());
          return Promise.resolve();
        },
        close: () => {
          handle.bytes = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
          let at = 0;
          for (const chunk of chunks) {
            handle.bytes.set(chunk, at);
            at += chunk.byteLength;
          }
          return Promise.resolve();
        },
        abort: () => Promise.resolve(),
      });
    },
    queryPermission: () => Promise.resolve('granted' as const),
    requestPermission: () => Promise.resolve('granted' as const),
  };
  return handle;
}

const sound = (ws: Workspace) => expect(checkWorkspaceInvariants(ws)).toEqual([]);

const replace = { confirmReplace: () => Promise.resolve(true), pickerDescription: 'PDF' };

/** Opens `bytes` in the engine and reads the page rotations, then closes it. */
async function reopened(bytes: Uint8Array): Promise<number[]> {
  const service = getEngineService();
  const opened = await service.open(new File([bytes.slice()], 'saved.pdf'));
  if (!opened.ok) throw new Error(opened.error.message);
  const rotations = opened.value.document.pages.map((p) => p.rotation);
  await service.close(opened.value.id);
  return rotations;
}

// Real PDFium: 25 steps, a write and a restore take seconds when other files share the browser.
describe('the session', { timeout: 40_000 }, () => {
  beforeAll(() => {
    bootSaveTestEngine();
  });
  beforeEach(() => {
    dbName = `${SESSION_DB_NAME}-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    resetWorkspace();
    resetSavedMarks();
    resetSave();
    viewStore.getState().resetView();
    sessionStorage.removeItem(TAB_ID_KEY);
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const session of sessions.splice(0)) await session.stop();
    resetWorkspace();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  });

  it('brings a session back exactly after a reload: same ids, 20 undo steps, its pages', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 25);
    // Document b was shown last at page 1; a (active again) at page 2.
    model().setActive(b);
    viewStore.getState().setCurrentPage(1);
    model().setActive(a);
    viewStore.getState().setCurrentPage(2);
    await first.flush();
    expect(first.status.getState()).toMatchObject({ keeping: 'on', idle: true, writeFailed: null });
    const before = model().history;
    const sources = Object.keys(model().workspace.sources);

    const second = await reload(first);
    expect(model().workspace.documentOrder).toEqual([]);
    const listed = await second.list();
    expect(listed.damaged).toEqual([]);
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]).toMatchObject({
      tabId: first.tabId,
      previous: true,
      documents: [
        { id: a, title: 'simple-text', changed: true },
        { id: b, title: 'outline', changed: false },
      ],
    });
    expect(await second.restore(first.tabId)).toEqual({
      ok: true,
      restored: [a, b],
      failed: [],
      withHistory: true,
      replayFailed: [],
      refused: [],
    });
    // The workspace and its last 20 steps are what they were. The model's source pages also
    // carry the engine's crop box, which the model's serializer does not keep (the engine
    // reads it again on open): it is left out of the comparison.
    const ws = model().workspace;
    const was = before.present.workspace;
    expect(ws.documentOrder).toEqual(was.documentOrder);
    expect(ws.documents).toEqual(was.documents);
    expect(ws.engineEdits).toEqual(was.engineEdits);
    const withoutCrop = (w: typeof ws) =>
      Object.values(w.sources).map((s) => ({
        ...s,
        pages: s.pages.map(({ size, rotation, label }) => ({ size, rotation, label })),
      }));
    expect(withoutCrop(ws)).toEqual(withoutCrop(was));
    expect(serializeHistoryTail(model().history)).toEqual(
      serializeHistoryTail(deserializeHistoryTail(serializeHistoryTail(before))),
    );
    expect(model().workspace.activeDocument).toBe(a);
    expect(Object.keys(model().files).sort()).toEqual([...sources].sort());
    // The engine has the bytes under the old ids: renders and saves can read them.
    for (const id of sources) {
      expect((await getEngineService().sourceBytes(id as SourceId)).ok).toBe(true);
    }
    // Each document's page: the active one in view, the other remembered for when it shows.
    expect(viewStore.getState().currentPage).toBe(2);
    const docB = model().workspace.documents[b];
    const print = docB && documentFingerprint(model().workspace, docB);
    expect(print && recallPosition(print)).toEqual({ page: 1 });
    // The dirty flag as it was: a has changes its file does not hold, b is its file.
    expect(isInFile(model().workspace, a)).toBe(false);
    expect(isInFile(model().workspace, b)).toBe(true);
    // Undo walks the 20 kept steps, and no further.
    for (let i = 0; i < 20; i++) expect(model().undo()).toBeDefined();
    expect(model().undo()).toBeUndefined();
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe((5 * 90) % 360);

    // The old manifest went in the write that keeps the documents under the new tab.
    await second.flush();
    const after = await second.list();
    expect(after.sessions).toEqual([]);
    expect((await rawCounts()).manifests).toBe(1);
  });

  it('brings several documents back as they were left, on the opening screen, twice over', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    model().focusDocument(a);
    rotate(a, 2);
    viewStore.getState().setCurrentPage(2);
    model().focusDocument(b);
    rotate(b, 1);
    viewStore.getState().setCurrentPage(1);
    // The opening screen, with both open (DSN-137): that is where a reload comes back to.
    model().focusDocument(null);
    await first.flush();

    let session = first;
    for (let time = 0; time < 2; time++) {
      const kept = session.tabId;
      session = await reload(session);
      expect(await session.restore(kept)).toMatchObject({ ok: true, restored: [b, a] });
      expect(model().workspace.activeDocument).toBeUndefined();
      for (const [id, page] of [
        [a, 2],
        [b, 1],
      ] as const) {
        const doc = model().workspace.documents[id];
        const print = doc && documentFingerprint(model().workspace, doc);
        expect(print && recallPosition(print)).toMatchObject({ page });
        expect(isInFile(model().workspace, id)).toBe(false);
      }
    }
    // Each still undoes its own changes only.
    model().focusDocument(a);
    expect(model().undo()).toBe('Rotate 1');
    expect(model().undo()).toBe('Rotate 0');
    expect(model().undo()).toBeUndefined();
    expect(model().workspace.documents[b]?.pages[0]?.rotation).toBe(90);
    model().focusDocument(b);
    expect(model().undo()).toBe('Rotate 0');
    expect(model().undo()).toBeUndefined();
  });

  it('a document closed with an undone step costs the others nothing', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    model().focusDocument(b);
    rotate(b, 1);
    model().focusDocument(a);
    rotate(a, 1);
    model().undo();
    // From the opening screen, as the app closes one.
    model().focusDocument(null);
    model().closeDocument(a);
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({
      ok: true,
      restored: [b],
      failed: [],
    });
    expect(model().workspace.documents[b]?.pages[0]?.rotation).toBe(90);
    expect(isInFile(model().workspace, b)).toBe(false);
  });

  it('keeps and brings back the good documents when one is broken', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    model().focusDocument(b);
    rotate(b, 1);
    // A fault of ours: document a shows a source the workspace does not have.
    const source = documentSources(model().workspace.documents[a] as VirtualDocument)[0];
    const broken = (ws: Workspace): Workspace => {
      const { [source as SourceId]: _gone, ...sources } = ws.sources;
      return { ...ws, sources };
    };
    const { history } = model();
    const present = { ...history.present, workspace: broken(history.present.workspace) };
    const damaged = { ...history, present };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    // The writer: a, which could not be read again, is not in it; b is.
    const state = {
      history: damaged,
      files: model().files,
      page: () => 0,
      changed: () => true,
      facts: () => ({ origin: null, writtenOver: false }),
    };
    const written = buildSessionManifest(state, 'tab', 1);
    expect(written?.documents.map((d) => d.id)).toEqual([b]);
    expect(() => deserializeHistoryTail(written?.history)).not.toThrow();

    // The reader: a manifest that holds such a document all the same gives back the other.
    await first.flush();
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const [record] = await opened.storage.manifests();
    const kept = parseSessionManifest(record?.text);
    const bad = { ...kept, history: serializeHistoryTail(damaged) };
    await first.stop();
    resetWorkspace();
    expect(await restoreSession(opened.storage, bad, () => undefined)).toMatchObject({
      ok: true,
      restored: [b],
      failed: ['simple-text'],
    });
    opened.storage.close();
    expect(model().workspace.documents[b]?.pages[0]?.rotation).toBe(90);
    sound(model().workspace);
  });

  it('an undone or old step that is broken costs only the steps from it on', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId, DocumentId];
    model().focusDocument(a);
    rotate(a, 3);
    model().undo();
    await first.flush();
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const [record] = await opened.storage.manifests();
    const kept = parseSessionManifest(record?.text);
    const { entries } = kept.history;
    const last = entries.length - 1;
    const bad = {
      ...kept,
      history: {
        ...kept.history,
        entries: entries.map((e, i) => (i === last ? { ...e, sources: [] } : e)),
      },
    };
    await first.stop();
    resetWorkspace();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await restoreSession(opened.storage, bad, () => undefined)).toMatchObject({
      ok: true,
      failed: [],
      withHistory: true,
    });
    opened.storage.close();
    expect(model().redo()).toBeUndefined();
    expect(model().undo()).toBe('Rotate 1');
  });

  it('pages moved to another document before theirs was closed leave a session that restores', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    const pagesOf = (id: DocumentId) => model().workspace.documents[id]?.pages ?? [];
    const turned = () => pagesOf(b).map((page) => page.rotation);
    model().focusDocument(a);
    model().movePages([pagesOf(b)[0]?.id as PageId], { document: a, index: 0 });
    model().movePages([pagesOf(a)[1]?.id as PageId], { document: b, index: 0 });
    model().undo();
    model().focusDocument(null);
    model().closeDocument(a);
    model().focusDocument(b);
    const was = turned();
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({
      ok: true,
      restored: [b],
      failed: [],
    });
    expect(turned()).toEqual(was);
    sound(model().workspace);
  });

  it('Save writes into the document’s own file, also after a reload, and asks when it cannot tell', async () => {
    // Two files of one name and one size, from two folders.
    const bytes = await (await fixtureFile('simple-text.pdf')).arrayBuffer();
    const kept = (lastModified: number) => {
      const file = new File([bytes], 'form.pdf', { type: 'application/pdf', lastModified });
      const handle = memoryHandle('form.pdf');
      rememberFileHandle(file, handle);
      return { file, handle };
    };
    const [one, two] = [kept(1000), kept(2000)];
    const picked = memoryHandle('form (2).pdf');
    const picker = vi.fn(() => Promise.resolve(picked));
    vi.stubGlobal('showSaveFilePicker', picker);

    const first = await load();
    const a = (await openDocuments([one.file])).opened[0]?.documentId as DocumentId;
    rotate(a, 1);
    const b = (await openDocuments([two.file])).opened[0]?.documentId as DocumentId;
    rotate(b, 1);
    model().focusDocument(a);
    expect(await saveDocument(a, replace)).toMatchObject({ kind: 'saved', route: 'in-place' });
    expect(one.handle.bytes.length).toBeGreaterThan(0);
    expect(two.handle.bytes).toHaveLength(0);
    rotate(a, 1);

    // After a reload only Recents holds a handle, the one of the file opened last: b's own, and
    // not a's, which is asked where to go.
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true });
    one.handle.bytes = new Uint8Array(0);
    expect(await saveDocument(a, replace)).toMatchObject({ kind: 'saved', route: 'picker' });
    expect(two.handle.bytes).toHaveLength(0);
    expect(await saveDocument(b, replace)).toMatchObject({ kind: 'saved', route: 'in-place' });
    expect(two.handle.bytes.length).toBeGreaterThan(0);
    expect(one.handle.bytes).toHaveLength(0);
    expect(picker).toHaveBeenCalledTimes(1);

    // Saved elsewhere, it is the file it was opened from no longer.
    rotate(a, 1);
    const third = await reload(second);
    expect(await third.restore(second.tabId)).toMatchObject({ ok: true });
    expect(await saveDocument(a, replace)).toMatchObject({ kind: 'saved', route: 'picker' });
    vi.unstubAllGlobals();
    await clearRecents();
  });

  it('Save asks where when another tab has opened a file of the same name and size since', async () => {
    const backend = memoryRecentsBackend();
    setRecentsBackend(backend);
    const picked = memoryHandle('form (2).pdf');
    const picker = vi.fn(() => Promise.resolve(picked));
    vi.stubGlobal('showSaveFilePicker', picker);
    const file = await fixtureFile('simple-text.pdf', 'form.pdf');
    const [mine, theirs] = [memoryHandle('form.pdf'), memoryHandle('form.pdf')];
    rememberFileHandle(file, mine);

    const first = await load();
    const a = (await openDocuments([file])).opened[0]?.documentId as DocumentId;
    rotate(a, 1);
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true });
    // The reloaded tab reads its list; the other one then puts its own file in the entry.
    setRecentsBackend(backend);
    await loadRecents();
    const entry = recentsStore.getState().entries[0] as RecentEntry;
    await backend.put({ ...entry, openedAt: entry.openedAt + 1, handle: theirs });

    expect(await saveDocument(a, replace)).toMatchObject({ kind: 'saved', route: 'picker' });
    expect(theirs.bytes).toHaveLength(0);
    expect(picker).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
    setRecentsBackend(undefined);
  });

  it('a page turned or another document shown rewrites only the view record', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 1);
    await first.flush();
    // Every record written from here, at the storage seam.
    const stores: string[] = [];
    const putRecord = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, 'put')?.value as (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) => IDBRequest<IDBValidKey>;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) {
      stores.push(this.name);
      return putRecord.apply(this, args);
    });
    viewStore.getState().setCurrentPage(2);
    await first.flush();
    model().setActive(b);
    viewStore.getState().setCurrentPage(1);
    await first.flush();
    vi.restoreAllMocks();
    expect(stores).toEqual([VIEWS_STORE, VIEWS_STORE]);

    // A reload brings back the view as it was last, over the manifest written before it.
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true, restored: [a, b] });
    expect(model().workspace.activeDocument).toBe(b);
    expect(viewStore.getState().currentPage).toBe(1);
    const docA = model().workspace.documents[a];
    const print = docA && documentFingerprint(model().workspace, docA);
    expect(print && recallPosition(print)).toEqual({ page: 2 });
    expect(isInFile(model().workspace, a)).toBe(false);
  });

  it('a tab reorder, made without an undo step, rewrites the manifest', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await first.flush();
    // Like a tab switch, a reorder replaces the present entry and keeps past, future and label.
    expect(model().reorderDocuments(b, 0)).toBe(true);
    await first.flush();
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const [record] = await opened.storage.manifests();
    opened.storage.close();
    expect(record?.view).toBeUndefined();
    expect(parseSessionManifest(record?.text).documents.map((d) => d.id)).toEqual([b, a]);
  });

  it('a change made just before the page is left is written before any answer, and kept', async () => {
    // No debounce write in this test: only a flush or the leave writes (PF-30).
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const first = await openSession({ storage: opened.storage, debounceMs: 60_000 });
    sessions.push(first);
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await first.flush();
    rotate(a, 1);
    // A page that is left lives on only until the next page answers: a write that waits for an
    // answer of its own (a read, the engine) may never be made. So the leave's transaction must
    // open before any IndexedDB request answers. Both are noted at the storage seam.
    const seen: string[] = [];
    const transaction = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, 'transaction')
      ?.value as (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ) => IDBTransaction;
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ) {
      if (args[1] === 'readwrite') seen.push('write opened');
      return transaction.apply(this, args);
    });
    for (const read of ['get', 'getAll', 'getAllKeys', 'getKey'] as const) {
      const original = Object.getOwnPropertyDescriptor(IDBObjectStore.prototype, read)?.value as (
        this: IDBObjectStore,
        ...args: unknown[]
      ) => IDBRequest;
      vi.spyOn(IDBObjectStore.prototype, read).mockImplementation(function (
        this: IDBObjectStore,
        ...args: unknown[]
      ) {
        const request = original.apply(this, args);
        request.addEventListener('success', () => seen.push('answer'));
        return request;
      } as never);
    }
    const leave = new Event('beforeunload', { cancelable: true });
    globalThis.dispatchEvent(leave);
    // Asked all the same: the change is not on the device yet.
    expect(leave.defaultPrevented).toBe(true);
    // The microtask checkpoint the browser runs after the event's listeners; then the page goes.
    await Promise.resolve();
    await first.stop();
    vi.restoreAllMocks();
    expect(seen[0]).toBe('write opened');

    resetWorkspace();
    resetSavedMarks();
    viewStore.getState().resetView();
    const second = await load();
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true, restored: [a, b] });
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe(90);
  });

  it('restores a session kept in a database of version 1, before the view record', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 2);
    model().setActive(b);
    viewStore.getState().setCurrentPage(1);
    await first.flush();
    // What an earlier build kept: the same records, in a database without the view store.
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const [record] = await opened.storage.manifests();
    if (record?.sources === undefined) throw new Error('nothing kept');
    const sources = await Promise.all(
      record.sources.map(async (id) => ({
        id,
        blob: await opened.storage.readSource(id as SourceId),
      })),
    );
    opened.storage.close();
    await first.stop();
    resetWorkspace();
    resetEditRunner();
    resetSavedMarks();
    resetSave();
    viewStore.getState().resetView();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(MANIFESTS_STORE);
        req.result.createObjectStore(SOURCES_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('open failed'));
    });
    await new Promise((resolve, reject) => {
      const tx = old.transaction([MANIFESTS_STORE, SOURCES_STORE], 'readwrite');
      const { tabId, text } = record;
      tx.objectStore(MANIFESTS_STORE).put({ tabId, text, sources: record.sources }, tabId);
      for (const { id, blob } of sources) {
        tx.objectStore(SOURCES_STORE).put({ blob, size: blob?.size }, id);
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error ?? new Error('write failed'));
    });
    old.close();

    const second = await load();
    expect(await second.restore(first.tabId)).toEqual({
      ok: true,
      restored: [a, b],
      failed: [],
      withHistory: true,
      replayFailed: [],
      refused: [],
    });
    expect(model().workspace.activeDocument).toBe(b);
    expect(viewStore.getState().currentPage).toBe(1);
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe(180);
    // Its next write keeps the documents under this tab; the old record goes with it.
    await second.flush();
    expect((await second.list()).sessions).toEqual([]);
    expect(await rawCounts()).toEqual({ manifests: 1, sources: 2 });
  });

  it('replays the kept marks on restore, undoable as before', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId];
    const page = model().workspace.documents[a]?.pages[0];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    const target = { source: page.ref.source, pageIndex: 0, pageId: page.id, position: 1 };
    const made = await createAnnotations(target, [
      {
        kind: 'text',
        pageIndex: 0,
        rect: { x: 400, y: 600, width: 20, height: 20 },
        contents: 'Kept',
        color: '#FFCC00',
        opacity: 1,
        icon: 'Comment',
      },
    ]);
    const id = made?.[0]?.id;
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({
      ok: true,
      withHistory: true,
      replayFailed: [],
    });
    // The engine holds the mark again, under its id, and the document is still dirty.
    expect((await readAnnotations(target.source, 0)).map((m) => m.id)).toEqual([id]);
    expect(model().dirtySources.has(target.source)).toBe(true);
    expect(isInFile(model().workspace, a)).toBe(false);
    model().undo();
    await whenIdle();
    expect(await readAnnotations(target.source, 0)).toEqual([]);
    model().redo();
    await whenIdle();
    expect((await readAnnotations(target.source, 0)).map((m) => m.id)).toEqual([id]);
  });

  it('says which document did not replay, restored all the same with its history', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    const page = model().workspace.documents[a]?.pages[0];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    const target = { source: page.ref.source, pageIndex: 0, pageId: page.id, position: 1 };
    await createAnnotations(target, [
      {
        kind: 'text',
        pageIndex: 0,
        rect: { x: 400, y: 600, width: 20, height: 20 },
        contents: 'Kept',
        color: '#FFCC00',
        opacity: 1,
        icon: 'Comment',
      },
    ]);
    const steps = model().history.past.length;
    const second = await reload(first);
    // The engine refuses every mark it is given back.
    const refuse = registerEditPreparer('annotation.create', () =>
      Promise.reject(new Error('refused')),
    );
    const failures: string[] = [];
    const offFailure = onEditFailure((failure) => failures.push(failure));
    try {
      expect(await second.restore(first.tabId)).toEqual({
        ok: true,
        restored: [a, b],
        failed: [],
        withHistory: true,
        replayFailed: [a],
        refused: [],
      });
    } finally {
      refuse();
      offFailure();
    }
    expect(failures).toContain('replay');
    // Nothing is lost: the step is in the history and the document is still changed.
    expect(model().history.past.length).toBe(steps);
    expect(model().workspace.engineEdits).toHaveLength(1);
    expect(isInFile(model().workspace, a)).toBe(false);
    expect(second.shouldWarnBeforeUnload()).toBe(true);
    // The next try replays it.
    await scheduleReconcile();
    expect(await readAnnotations(target.source, 0)).toHaveLength(1);
  });

  it('a takeover write that fails during a restore is tried again before the lock goes', async () => {
    const first = await load();
    await openFixtures();
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    await first.flush();
    await first.stop();
    resetWorkspace();
    resetSavedMarks();
    viewStore.getState().resetView();
    const second = await openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
    sessions.push(second);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    vi.spyOn(opened.storage, 'commit').mockRejectedValueOnce(quota);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true });
    vi.restoreAllMocks();
    const listed = await listSessions(opened.storage, new Set());
    expect(listed.sessions.map((s) => s.tabId)).toEqual([second.tabId]);
  });

  it('a write while the restored edits replay takes the session over: it is never listed twice', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId];
    const page = model().workspace.documents[a]?.pages[0];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    const target = { source: page.ref.source, pageIndex: 0, pageId: page.id, position: 1 };
    await createAnnotations(target, [
      {
        kind: 'text',
        pageIndex: 0,
        rect: { x: 400, y: 600, width: 20, height: 20 },
        contents: 'Kept',
        color: '#FFCC00',
        opacity: 1,
        icon: 'Comment',
      },
    ]);
    const second = await reload(first);
    // The replay waits until released: the restored documents are in the workspace meanwhile.
    let replaying!: () => void;
    const started = new Promise<void>((resolve) => (replaying = resolve));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const hold = registerEditPreparer('annotation.create', async (edit) => {
      replaying();
      await held;
      return edit;
    });
    try {
      const restoring = second.restore(first.tabId);
      await started;
      // A write lands during the replay (the debounce, or the leave); then the page goes.
      await second.flush();
      const opened = await openSessionStorage({ name: dbName });
      if (!opened.ok) throw new Error('no storage');
      const next = await listSessions(opened.storage, new Set());
      opened.storage.close();
      expect(next.sessions.map((s) => s.tabId)).toEqual([second.tabId]);
      release();
      expect(await restoring).toMatchObject({ ok: true, replayFailed: [] });
    } finally {
      release();
      hold();
    }
    expect(await rawCounts()).toEqual({ manifests: 1, sources: 2 });
  });

  /** Leaves a note saying `text` on the first page of `doc`. */
  async function note(doc: DocumentId, text: string): Promise<void> {
    const page = model().workspace.documents[doc]?.pages[0];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    await createAnnotations(
      { source: page.ref.source, pageIndex: 0, pageId: page.id, position: 1 },
      [
        {
          kind: 'text',
          pageIndex: 0,
          rect: { x: 400, y: 600, width: 20, height: 20 },
          contents: text,
          color: '#FFCC00',
          opacity: 1,
          icon: 'Comment',
        },
      ],
    );
  }
  /** The notes on the first page of what is handed out for `doc`, or why nothing is. */
  async function handedOut(doc: DocumentId): Promise<readonly string[] | string> {
    const made = await readyFile(doc);
    if (!made.ok) return made.code;
    const service = getEngineService();
    const opened = await service.open(made.ready.file);
    if (!opened.ok) throw new Error(opened.error.message);
    const notes = await (await service.editor()).listAnnotations(opened.value.id, 0);
    await service.close(opened.value.id);
    return notes.flatMap(({ kind, contents }) => (kind === 'text' ? [contents ?? ''] : []));
  }
  const asleep = (doc: DocumentId) => {
    const shown = model().workspace.documents[doc];
    if (shown === undefined) throw new Error('not there');
    return documentSources(shown).every((source) => getEngineService().isAsleep(source));
  };
  /** The documents of the kept session `id`, and whether each has changes. */
  async function kept(session: Session, id: string) {
    const listed = (await session.list()).sessions.find(({ tabId }) => tabId === id);
    return listed?.documents.map(({ title, changed }) => [title, changed]);
  }

  it('a quiet start opens the document in view; one shared unopened carries its changes', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await note(a, 'in a');
    model().focusDocument(b);
    await note(b, 'in b');
    const second = await reload(first);
    const open = vi.spyOn(await getEngineService().engine(), 'open');
    expect(await second.restore(first.tabId, { quiet: true })).toMatchObject({
      ok: true,
      failed: [],
      replayFailed: [],
    });
    expect(open).toHaveBeenCalledOnce();
    expect([asleep(a), asleep(b)]).toEqual([true, false]);
    expect([a, b].map((id) => isInFile(model().workspace, id))).toEqual([false, false]);
    // Work on the open one leaves the other alone.
    await note(b, 'more');
    expect(asleep(a)).toBe(true);
    // Straight from the opening screen, never shown.
    model().focusDocument(null);
    expect(await handedOut(a)).toEqual(['in a']);
    expect(await handedOut(b)).toEqual(['in b', 'more']);
  });

  it('two changed documents, one of them never shown, keep their changes over two quiet starts', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await note(a, 'in a');
    model().focusDocument(b);
    await note(b, 'in b');
    let session = first;
    for (let time = 0; time < 2; time++) {
      const before = session.tabId;
      session = await reload(session);
      await session.restore(before, { quiet: true });
      expect([asleep(a), asleep(b)]).toEqual([true, false]);
      viewStore.getState().setCurrentPage(time);
      await session.flush();
    }
    expect(await wakeDocument(a)).toEqual({ ok: true });
    model().focusDocument(a);
    const source = documentSources(model().workspace.documents[a] as VirtualDocument)[0];
    expect((await readAnnotations(source as SourceId, 0)).map((n) => n.contents)).toEqual(['in a']);
    expect(await handedOut(a)).toEqual(['in a']);
    expect(await handedOut(b)).toEqual(['in b']);
  });

  it('a replay that fails as a document is opened late is said, and its changes stay kept', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await note(a, 'in a');
    model().focusDocument(b);
    const second = await reload(first);
    await second.restore(first.tabId, { quiet: true });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const refuse = registerEditPreparer('annotation.create', () =>
      Promise.reject(new Error('refused')),
    );
    try {
      expect(await wakeDocument(a)).toEqual({ ok: false, code: 'not-replayed' });
      // Open now, and still without them: opening it again does not pass for whole.
      expect(asleep(a)).toBe(false);
      expect(await wakeDocument(a)).toEqual({ ok: false, code: 'not-replayed' });
      // Nothing of it goes out without them, and it is not taken for saved.
      expect(await handedOut(a)).toBe('edits-not-applied');
      expect(isInFile(model().workspace, a)).toBe(false);
    } finally {
      refuse();
      warned.mockRestore();
    }
    const third = await reload(second);
    expect(await kept(third, second.tabId)).toContainEqual(['simple-text', true]);
    await third.restore(second.tabId, { quiet: true });
    expect(await handedOut(a)).toEqual(['in a']);
  });

  it('a quiet start asks for no password; one not given later leaves the changes kept', async () => {
    const service = getEngineService();
    const prompt = vi.fn(() => Promise.resolve<string | null>('user'));
    service.setPasswordPrompt(prompt);
    try {
      const first = await load();
      const { opened } = await model().openFiles([
        await fixtureFile('encrypted-aes-256.pdf', 'locked.pdf'),
      ]);
      const locked = opened[0]?.documentId as DocumentId;
      await note(locked, 'behind the lock');
      const second = await reload(first);
      prompt.mockClear();
      expect(await second.restore(first.tabId, { quiet: true })).toMatchObject({
        ok: true,
        restored: [locked],
        failed: [],
        replayFailed: [],
      });
      expect(prompt).not.toHaveBeenCalled();
      // It was in view, and waits on the opening screen now.
      expect(model().workspace.activeDocument).toBeUndefined();
      prompt.mockResolvedValue(null);
      expect(await wakeDocument(locked)).toMatchObject({
        ok: false,
        code: 'not-opened',
        error: { code: 'password-cancelled' },
      });
      expect(await handedOut(locked)).toBe('edits-not-applied');
      expect(asleep(locked)).toBe(true);
      const third = await reload(second);
      expect(await kept(third, second.tabId)).toEqual([['locked', true]]);
      await third.restore(second.tabId, { quiet: true });
      // A wrong one is asked again.
      prompt.mockClear();
      prompt.mockResolvedValueOnce('wrong').mockResolvedValueOnce('user');
      expect(await wakeDocument(locked)).toEqual({ ok: true });
      expect(prompt.mock.calls).toEqual([
        [{ fileName: 'locked.pdf', incorrect: false }],
        [{ fileName: 'locked.pdf', incorrect: true }],
      ]);
      // What is handed over has its password (PF-51), and opens with it.
      prompt.mockClear();
      prompt.mockResolvedValue('user');
      expect(await handedOut(locked)).toEqual(['behind the lock']);
      expect(prompt).toHaveBeenCalledTimes(1);
    } finally {
      service.setPasswordPrompt(undefined);
    }
  });

  /** The browser took the bytes of `doc`; its session is still kept. */
  async function evict(source: SourceId): Promise<void> {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction(SOURCES_STORE, 'readwrite');
      tx.objectStore(SOURCES_STORE).delete(source);
      tx.oncomplete = resolve;
    });
    db.close();
  }
  const sourceOf = (doc: DocumentId) =>
    documentSources(model().workspace.documents[doc] as VirtualDocument)[0] as SourceId;
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  /**
   * A changed document `a` brought back beside two changed locked ones, `locked` and `other` (of
   * the same bytes), whose password is not given, on a device that is full: the session they come from stays kept as it was.
   */
  async function broughtBackOnFullDevice() {
    const service = getEngineService();
    const first = await load();
    service.setPasswordPrompt(() => Promise.resolve('user'));
    const { opened } = await model().openFiles([
      await fixtureFile('simple-text.pdf'),
      await fixtureFile('encrypted-aes-256.pdf', 'locked.pdf'),
      await fixtureFile('encrypted-aes-256.pdf', 'other.pdf'),
    ]);
    const all = opened.map((o) => o.documentId);
    const [a, locked, other] = all as [DocumentId, DocumentId, DocumentId];
    for (const doc of all) rotate(doc, 1);
    await leave(first);
    service.setPasswordPrompt(() => Promise.resolve(null));
    const { session, storage } = await loadWithStorage();
    const warned = quiet();
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const full = vi.spyOn(storage, 'commit').mockRejectedValue(quota);
    expect(await session.restore(first.tabId, { join: true })).toMatchObject({
      ok: true,
      restored: [a],
      failed: ['locked', 'other'],
    });
    expect(session.status.getState().writeFailed).toBe('quota');
    full.mockRestore();
    return { session, storage, id: first.tabId, a, locked, other, warned };
  }

  it('a discard keeps what is open here, its only copy on a full device, and writing goes on', async () => {
    const { session, id, a, locked, other, warned } = await broughtBackOnFullDevice();
    expect(await session.discard(id, [a])).toBe(false);
    expect(await session.discard(id, [a, locked])).toBe(true);
    expect(await kept(session, id)).toEqual([
      ['simple-text', true],
      ['other', true],
    ]);
    // There is room again: the next change is kept, and what was thrown away does not come back.
    rotate(a, 1);
    await session.flush();
    expect(session.status.getState()).toMatchObject({ writeFailed: null, unsaved: false });
    expect(await kept(session, id)).toEqual([['other', true]]);
    expect(await session.discard(id, [other])).toBe(true);
    rotate(a, 1);
    await session.flush();
    expect(session.status.getState()).toMatchObject({ writeFailed: null, unsaved: false });
    const third = await reload(session);
    expect((await third.list()).sessions.map(({ tabId }) => tabId)).toEqual([session.tabId]);
    expect(await kept(third, session.tabId)).toEqual([['simple-text', true]]);
    warned.mockRestore();
  });

  it('what another tab forgot meanwhile is not put back, and writing goes on', async () => {
    const { session, storage, a, warned } = await broughtBackOnFullDevice();
    await storage.clear();
    rotate(a, 1);
    await session.flush();
    expect(session.status.getState().writeFailed).toBeNull();
    const third = await reload(session);
    expect((await third.list()).sessions.map(({ tabId }) => tabId)).toEqual([session.tabId]);
    warned.mockRestore();
  });

  it('bytes that could not be read this once are not gone: the document waits with its changes', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    await note(b, 'in b');
    const source = sourceOf(b);
    await leave(first);
    const { session, storage } = await loadWithStorage();
    const warned = quiet();
    const read = storage.readSource.bind(storage);
    const fault = vi
      .spyOn(storage, 'readSource')
      .mockImplementation((id) =>
        id === source ? Promise.reject(new Error('read failed')) : read(id),
      );
    expect(await session.restore(first.tabId)).toMatchObject({
      ok: true,
      restored: [a],
      failed: ['outline'],
    });
    fault.mockRestore();
    warned.mockRestore();
    rotate(a, 1);
    await session.flush();
    expect(await kept(session, first.tabId)).toEqual([['outline', true]]);
    expect(await session.restore(first.tabId, { join: true })).toMatchObject({
      ok: true,
      restored: [b],
    });
    expect(await handedOut(b)).toEqual(['in b']);
  });

  it('a document brought back is no longer one a closed tab was removing', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 1);
    const second = await reload(first);
    const noted = (document: DocumentId) => ({ id: document, tab: 'closed-tab', document });
    localStorage.setItem(REMOVALS_KEY, JSON.stringify([noted(a), noted('other' as DocumentId)]));
    await second.restore(first.tabId, { join: true });
    expect(JSON.parse(localStorage.getItem(REMOVALS_KEY) ?? '[]')).toEqual([
      noted('other' as DocumentId),
    ]);
    rotate(a, 1);
    const third = await reload(second);
    await third.restore(second.tabId);
    await finishRemovals();
    expect(model().workspace.documentOrder).toEqual([a, b]);
  });

  it('a discard beside a document whose bytes are gone still goes through', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 1);
    rotate(b, 1);
    const source = sourceOf(b);
    const second = await reload(first);
    await evict(source);
    expect(await second.discard(first.tabId, [a])).toBe(true);
    expect(await kept(second, first.tabId)).toEqual([['outline', true]]);
    // Alone it can never come back: that is said, and what is left of it can be thrown away.
    expect(await second.restore(first.tabId, { quiet: true })).toEqual({
      ok: false,
      code: 'nothing-loaded',
      failed: ['outline'],
      lost: ['outline'],
      gone: [b],
    });
    expect(await second.discard(first.tabId, [b])).toBe(true);
    expect(await rawCounts()).toEqual({ manifests: 0, sources: 0 });
  });

  it('restores only into an empty workspace, and a discard leaves nothing behind', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId];
    rotate(a, 1);
    const second = await reload(first);
    await model().openFiles([await fixtureFile('rotated-pages.pdf')]);
    expect(await second.restore(first.tabId)).toEqual({ ok: false, code: 'not-empty', failed: [] });
    model().closeDocument(model().workspace.documentOrder[0] as DocumentId);
    await second.flush();

    expect(await second.discard(first.tabId)).toBe(true);
    expect((await second.list()).sessions).toEqual([]);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: false, code: 'missing' });
    expect(await rawCounts()).toEqual({ manifests: 0, sources: 0 });
  });

  it('restores the documents that remain when a source is missing, without the tail', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 2);
    const bSource = model().workspace.documents[b]?.pages[0]?.ref;
    if (bSource?.kind !== 'source') throw new Error('no source');
    const second = await reload(first);
    // The browser evicted one file's bytes.
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open(dbName);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction(SOURCES_STORE, 'readwrite');
      tx.objectStore(SOURCES_STORE).delete(bSource.source);
      tx.oncomplete = resolve;
    });
    db.close();
    expect(await second.restore(first.tabId)).toEqual({
      ok: true,
      restored: [a],
      failed: ['outline'],
      withHistory: false,
      replayFailed: [],
      refused: [],
      lost: ['outline'],
    });
    expect(model().history.past).toHaveLength(0);
    // Its bytes are gone, so it can never come back: the old manifest goes with the write.
    await second.flush();
    expect((await second.list()).sessions).toEqual([]);
  });

  it('throws away one document of a kept session and keeps the changes of the others', async () => {
    const first = await load();
    const [a, b] = (await openFixtures()) as [DocumentId, DocumentId];
    rotate(a, 1);
    model().focusDocument(b);
    rotate(b, 1);
    const second = await reload(first);
    const { sessions: listed } = await second.list();
    expect(listed[0]?.documents).toMatchObject([
      { id: b, changed: true, locked: false, file: { name: 'outline.pdf' } },
      { id: a, changed: true, locked: false, file: { name: 'simple-text.pdf' } },
    ]);
    expect(await second.discard(first.tabId, [a])).toBe(true);
    const rest = (await second.list()).sessions;
    expect(rest.map((s) => s.documents.map((d) => [d.id, d.changed]))).toEqual([[[b, true]]]);
    // The bytes of the other went with it, and what is left comes back whole.
    expect(await rawCounts()).toEqual({ manifests: 1, sources: 1 });
    expect(await second.restore(first.tabId)).toMatchObject({
      ok: true,
      restored: [b],
      failed: [],
    });
    expect(model().workspace.documents[b]?.pages[0]?.rotation).toBe(90);
    expect(isInFile(model().workspace, b)).toBe(false);
  });

  it('keeps nothing of a session once none of its changes are wanted', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId];
    rotate(a, 1);
    const second = await reload(first);
    expect(await second.discard(first.tabId, [a])).toBe(true);
    expect(await second.list()).toEqual({ sessions: [], damaged: [], newer: [] });
    expect(await rawCounts()).toEqual({ manifests: 0, sources: 0 });
  });

  it('lists a damaged session so it can be discarded, and restores none of it', async () => {
    const first = await load();
    await openFixtures();
    const second = await reload(first);
    const opened = await openSessionStorage({ name: dbName });
    if (!opened.ok) throw new Error('no storage');
    const record = (await opened.storage.manifests())[0];
    if (record === undefined) throw new Error('nothing kept');
    const broken = JSON.parse(record.text) as { history: { present: number } };
    broken.history.present = 99;
    await opened.storage.commit({
      put: [
        { tabId: record.tabId, text: JSON.stringify(broken), sources: record.sources as never },
      ],
    });
    await opened.storage.commit({
      put: [{ tabId: 'cut-short', text: '{"format":1,', sources: [] }],
    });
    opened.storage.close();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // A manifest a newer app wrote is not damaged: listed apart, and not restored here.
    const later = JSON.stringify({ format: SESSION_FORMAT + 1, tabId: 'later', savedAt: 1 });
    const again = await openSessionStorage({ name: dbName });
    if (!again.ok) throw new Error('no storage');
    await again.storage.commit({ put: [{ tabId: 'later', text: later, sources: [] }] });
    again.storage.close();
    expect(await second.list()).toMatchObject({ damaged: ['cut-short'], newer: ['later'] });
    expect(await second.restore('later')).toMatchObject({ ok: false, code: 'newer' });
    expect(await second.restore(first.tabId)).toMatchObject({ ok: false, code: 'damaged' });
    expect(await second.restore('cut-short')).toMatchObject({ ok: false, code: 'damaged' });
    expect(model().workspace.documentOrder).toEqual([]);
    expect(await second.discard('cut-short')).toBe(true);
    expect((await second.list()).damaged).toEqual([]);
  });

  it('a restored document whose change left its pages as opened stays unsaved, and saves', async () => {
    const first = await load();
    const { opened } = await model().openFiles([await fixtureFile('simple-text.pdf')]);
    const doc = opened[0]?.documentId as DocumentId;
    model().applyOperation(
      (ws) => setMetadata(ws, doc, { subject: 'Kept across a reload' }),
      'Subject',
    );
    expect(isInFile(model().workspace, doc)).toBe(false);
    const second = await reload(first);
    expect((await second.list()).sessions[0]?.documents[0]).toMatchObject({ changed: true });
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true, restored: [doc] });
    // Its pages are as opened, but the kept flag says changed: still unsaved.
    expect(isInFile(model().workspace, doc)).toBe(false);
    expect(second.shouldWarnBeforeUnload()).toBe(true);
    const handle = memoryHandle('simple-text.pdf');
    rememberDocumentHandle(doc, handle);
    expect(await saveDocument(doc, replace, {})).toMatchObject({
      kind: 'saved',
      route: 'in-place',
    });
    const service = getEngineService();
    const saved = await service.open(new File([handle.bytes.slice()], 'saved.pdf'));
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value.document.metadata).toMatchObject({ subject: 'Kept across a reload' });
    await service.close(saved.value.id);
    expect(isInFile(model().workspace, doc)).toBe(true);
  });

  it('a partly restored session keeps only the documents that did not come back', async () => {
    const service = getEngineService();
    service.setPasswordPrompt(() => Promise.resolve('user'));
    try {
      const first = await load();
      const { opened } = await model().openFiles([
        await fixtureFile('simple-text.pdf'),
        await fixtureFile('encrypted-aes-256.pdf', 'locked.pdf'),
      ]);
      const [plain, locked] = opened.map((o) => o.documentId) as [DocumentId, DocumentId];
      const second = await reload(first);
      // The person skips the password this time.
      service.setPasswordPrompt(() => Promise.resolve(null));
      expect(await second.restore(first.tabId)).toEqual({
        ok: true,
        restored: [plain],
        failed: ['locked'],
        withHistory: false,
        replayFailed: [],
        refused: [],
        // Not lost: its password was not given (DSN-149).
        lost: [],
      });
      const third = await reload(second);
      const listed = await third.list();
      // No document is listed twice: the old session keeps only the one that did not come back.
      const ids = listed.sessions.flatMap((s) => s.documents.map((d) => d.id));
      expect([...ids].sort()).toEqual([plain, locked].sort());
      expect(
        listed.sessions.find((s) => s.tabId === first.tabId)?.documents.map((d) => d.id),
      ).toEqual([locked]);
      // Another try with the password: only that document comes back, and its session goes.
      service.setPasswordPrompt(() => Promise.resolve('user'));
      expect(await third.restore(first.tabId)).toEqual({
        ok: true,
        restored: [locked],
        failed: [],
        withHistory: false,
        replayFailed: [],
        refused: [],
      });
      await third.flush();
      expect((await third.list()).sessions.map((s) => s.tabId)).toEqual([second.tabId]);
    } finally {
      service.setPasswordPrompt(undefined);
    }
  });

  it('two documents of one name: the lost one is not hidden by the one that waits', async () => {
    const service = getEngineService();
    service.setPasswordPrompt(() => Promise.resolve('user'));
    try {
      const first = await load();
      const { opened } = await model().openFiles([
        await fixtureFile('simple-text.pdf', 'Report.pdf'),
        await fixtureFile('encrypted-aes-256.pdf', 'Report.pdf'),
      ]);
      const plain = opened[0]?.documentId as DocumentId;
      const ref = model().workspace.documents[plain]?.pages[0]?.ref;
      if (ref?.kind !== 'source') throw new Error('no source');
      const second = await reload(first);
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolve(req.result);
      });
      await new Promise((resolve) => {
        const tx = db.transaction(SOURCES_STORE, 'readwrite');
        tx.objectStore(SOURCES_STORE).delete(ref.source);
        tx.oncomplete = resolve;
      });
      db.close();
      service.setPasswordPrompt(() => Promise.resolve(null));
      expect(await second.restore(first.tabId)).toEqual({
        ok: false,
        code: 'nothing-loaded',
        failed: ['Report', 'Report'],
        lost: ['Report'],
        gone: [plain],
      });
    } finally {
      service.setPasswordPrompt(undefined);
    }
  });

  it('joins open documents when asked: changes and marks with it, theirs untouched', async () => {
    const first = await load();
    const [a] = (await openFixtures()) as [DocumentId];
    rotate(a, 1);
    const page = model().workspace.documents[a]?.pages[1];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    const target = { source: page.ref.source, pageIndex: 1, pageId: page.id, position: 2 };
    const rect = { x: 100, y: 100, width: 20, height: 20 };
    const note = { kind: 'text', pageIndex: 1, rect, contents: 'Kept' } as const;
    const look = { color: '#FFCC00', opacity: 1, icon: 'Comment' } as const;
    const made = await createAnnotations(target, [{ ...note, ...look }]);
    await whenIdle();
    const second = await reload(first);
    const { opened } = await model().openFiles([await fixtureFile('rotated-pages.pdf')]);
    const own = opened[0]?.documentId as DocumentId;
    rotate(own, 1);
    const turned = model().workspace.documents[own];

    // Given up, nothing has come and it is kept whole.
    const given = new AbortController();
    given.abort();
    expect(await second.restore(first.tabId, { join: true, signal: given.signal })).toEqual({
      ok: false,
      code: 'aborted',
      failed: [],
    });
    expect(model().workspace.documentOrder).toEqual([own]);

    const outcome = await second.restore(first.tabId, { join: true });
    expect(outcome).toMatchObject({ ok: true, failed: [], replayFailed: [] });
    sound(model().workspace);
    expect(model().workspace.documentOrder).toContain(own);
    expect(model().workspace.documentOrder).toHaveLength(3);
    expect(model().workspace.documents[own]).toBe(turned);
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe(90);
    expect((await readAnnotations(target.source, 1)).map((m) => m.id)).toEqual([made?.[0]?.id]);
    expect(isInFile(model().workspace, a)).toBe(false);
    // Undo never makes one of them go, and the open one's step is still its own.
    model().focusDocument(a);
    model().undo();
    expect(model().workspace.documentOrder).toHaveLength(3);
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe(90);
    model().focusDocument(own);
    model().undo();
    expect(model().workspace.documents[own]).not.toBe(turned);
    expect(model().workspace.documents[a]?.pages[0]?.rotation).toBe(90);
    // One session now, with all of them.
    const third = await reload(second);
    const { sessions: listed } = await third.list();
    expect(listed.map((s) => s.tabId)).toEqual([second.tabId]);
    expect(listed[0]?.documents).toHaveLength(3);
    expect(listed[0]?.documents.find((d) => d.id === a)?.changed).toBe(true);
  });

  it('saves the restored document as a verified PDF that carries the change', async () => {
    const first = await load();
    const { opened } = await model().openFiles([await fixtureFile('simple-text.pdf')]);
    const doc = opened[0]?.documentId as DocumentId;
    const pages = model().workspace.documents[doc]?.pages.length ?? 0;
    expect(isInFile(model().workspace, doc)).toBe(true);
    rotate(doc, 1);
    expect(isInFile(model().workspace, doc)).toBe(false);
    expect(first.shouldWarnBeforeUnload()).toBe(true);
    const second = await reload(first);
    expect(await second.restore(first.tabId)).toMatchObject({ ok: true, restored: [doc] });
    expect(isInFile(model().workspace, doc)).toBe(false);

    // Output cut short before verification: refused with a code, nothing written, still dirty.
    const handle = memoryHandle('simple-text.pdf');
    rememberDocumentHandle(doc, handle);
    const truncating = async () => {
      const whole = await getAssembler();
      return {
        ...whole,
        assemble: async (...args: Parameters<typeof whole.assemble>) => {
          const out = await whole.assemble(...args);
          return { ...out, bytes: out.bytes.slice(0, Math.floor(out.bytes.byteLength / 2)) };
        },
      };
    };
    const refused = await saveDocument(doc, replace, {
      deps: { assembler: truncating },
    });
    expect(refused).toMatchObject({ kind: 'failed', code: 'unverified' });
    expect(refused.kind === 'failed' ? refused.problems : []).not.toEqual([]);
    expect(handle.bytes.byteLength).toBe(0);
    expect(isInFile(model().workspace, doc)).toBe(false);

    // The real save: written, read back, verified; the dirty flag clears.
    expect(await saveDocument(doc, replace, {})).toMatchObject({
      kind: 'saved',
      route: 'in-place',
    });
    const rotations = await reopened(handle.bytes);
    expect(rotations).toHaveLength(pages);
    expect(rotations[0]).toBe(90);
    expect(rotations.slice(1).every((r) => r === 0)).toBe(true);
    expect(isInFile(model().workspace, doc)).toBe(true);
    expect(savedStore.getState().marks[doc]?.handleKept).toBe(true);
    expect(second.shouldWarnBeforeUnload()).toBe(false);
    // Its manifest says the file now holds it.
    await second.flush();
    const third = await reload(second);
    expect((await third.list()).sessions[0]?.documents).toMatchObject([
      { id: doc, title: 'simple-text', pages, changed: false },
    ]);
    expect(await third.restore(second.tabId)).toMatchObject({ ok: true });
    expect(isInFile(model().workspace, doc)).toBe(true);

    // The next change makes it dirty again.
    rotate(doc, 1);
    expect(isInFile(model().workspace, doc)).toBe(false);
  });

  it('Forget everything leaves the database empty, and keeps only new changes', async () => {
    const first = await load();
    await openFixtures();
    await first.flush();
    const second = await reload(first);
    await model().openFiles([await fixtureFile('rotated-pages.pdf')]);
    await second.flush();
    expect(await rawCounts()).toMatchObject({ manifests: 2 });
    expect(await second.forgetEverything()).toBe(true);
    expect(await rawCounts()).toEqual({ manifests: 0, sources: 0 });
    expect(await second.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    expect((await second.list()).sessions).toEqual([]);
    // Nothing queued before it lands after it; the next change is kept again.
    await second.flush();
    expect(await rawCounts()).toEqual({ manifests: 0, sources: 0 });
    rotate(model().workspace.documentOrder[0] as DocumentId, 1);
    await second.flush();
    expect(await rawCounts()).toEqual({ manifests: 1, sources: 1 });
  });

  it('opens only the new app’s storage, never the old app’s', async () => {
    const dbOpens: string[] = [];
    const keys: string[] = [];
    const lockNames: string[] = [];
    const open = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementation((name, version) => {
      dbOpens.push(name);
      return open(name, version);
    });
    const directory = vi.spyOn(navigator.storage, 'getDirectory');
    for (const area of [localStorage, sessionStorage]) {
      for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
        const original = area[method].bind(area) as (key: string, value?: string) => unknown;
        vi.spyOn(area, method).mockImplementation((key: string, value?: string) => {
          keys.push(key);
          return original(key, value);
        });
      }
    }
    const request = navigator.locks.request.bind(navigator.locks) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    vi.spyOn(navigator.locks, 'request').mockImplementation((name: string, ...rest: unknown[]) => {
      lockNames.push(name);
      return request(name, ...rest);
    });

    // The default database, as the app opens it.
    const session = await openSession({ debounceMs: 0, maxWaitMs: 0 });
    sessions.push(session);
    const [a] = (await openFixtures()) as [DocumentId];
    rotate(a, 1);
    await session.flush();
    await session.list();
    await session.discard('nobody');
    expect(await session.forgetEverything()).toBe(true);
    expect(await session.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });

    expect(dbOpens).toContain(SESSION_DB_NAME);
    for (const name of [...dbOpens, ...keys, ...lockNames]) {
      expect(name.startsWith(STORAGE_PREFIX)).toBe(true);
    }
    expect([...dbOpens, ...keys, ...lockNames].some((name) => name.includes('pdf-editor'))).toBe(
      false,
    );
    expect(directory).not.toHaveBeenCalled();
    await session.stop();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(SESSION_DB_NAME);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  });
});

describe('which tab lists which session', () => {
  /** A manifest with nothing in it: the list reads only its header. */
  const manifest = (tabId: string, savedAt: number) =>
    JSON.stringify({ format: 1, tabId, savedAt, history: {}, documents: [], sources: [] });

  it('a reloaded tab lists its previous session first; a live tab’s is never listed', async () => {
    const opened = await openSessionStorage({ name: `${SESSION_DB_NAME}-tabs-${Date.now()}` });
    if (!opened.ok) throw new Error('no storage');
    const storage = opened.storage;
    await storage.commit({ put: [{ tabId: 'tab-b', text: manifest('tab-b', 1), sources: [] }] });
    await storage.commit({ put: [{ tabId: 'tab-a', text: manifest('tab-a', 2), sources: [] }] });
    const ids = (list: Awaited<ReturnType<typeof listSessions>>) =>
      list.sessions.map((s) => s.tabId);
    // Tab B reloads: its previous id comes first.
    expect(ids(await listSessions(storage, new Set(['tab-new']), 'tab-b'))).toEqual([
      'tab-b',
      'tab-a',
    ]);
    // A new tab lists the newest first.
    expect(ids(await listSessions(storage, new Set(['tab-new'])))).toEqual(['tab-a', 'tab-b']);
    // A session another open tab holds is never listed.
    expect(ids(await listSessions(storage, new Set(['tab-a', 'tab-c'])))).toEqual(['tab-b']);
    // A later format is newer, not damaged; only an unreadable one is damaged.
    await storage.commit({
      put: [
        {
          tabId: 'tab-later',
          text: JSON.stringify({ format: SESSION_FORMAT + 1, tabId: 'tab-later' }),
          sources: [],
        },
        { tabId: 'tab-cut', text: '{"format":1,"tab', sources: [] },
      ],
    });
    expect(await listSessions(storage, new Set())).toMatchObject({
      damaged: ['tab-cut'],
      newer: ['tab-later'],
    });
    await storage.clear();
    storage.close();
  });

  it('only one tab can claim a session to restore it', async () => {
    const release = await claimTabLock('tab-claimed');
    expect(release).toBeDefined();
    // A second tab launching at the same moment finds it taken.
    expect(await claimTabLock('tab-claimed')).toBeUndefined();
    await release?.();
    const again = await claimTabLock('tab-claimed');
    expect(again).toBeDefined();
    await again?.();
  });

  it('remembers this tab’s id for a reload; a duplicated tab never takes the live one', async () => {
    sessionStorage.removeItem(TAB_ID_KEY);
    const first = await claimThisTab();
    expect(first.previous).toBeUndefined();
    expect(sessionStorage.getItem(TAB_ID_KEY)).toBe(first.tabId);
    // Duplicate tab copies sessionStorage while the first tab still lives: a new id, and the
    // first tab's lock is still held, so its session is not listed there.
    const duplicate = await claimThisTab();
    expect(duplicate.previous).toBe(first.tabId);
    expect(duplicate.tabId).not.toBe(first.tabId);
    expect(await claimTabLock(first.tabId)).toBeUndefined();
    // The page goes away and comes back in the same tab: it knows its previous id.
    await duplicate.release();
    const reloaded = await claimThisTab();
    expect(reloaded.previous).toBe(duplicate.tabId);
    await first.release();
    await reloaded.release();
    sessionStorage.removeItem(TAB_ID_KEY);
  });
});

describe('the format a paragraph style change (PF-33) and shared bytes (DSN-137) raised', () => {
  const header = { tabId: 'tab', savedAt: 1, history: {}, documents: [], sources: [] };

  it('is 3: a manifest of format 1 or 2 reads as before, one of 4 is newer', () => {
    expect(SESSION_FORMAT).toBe(3);
    for (const format of [1, 2, 3]) {
      expect(parseSessionManifest({ ...header, format })).toMatchObject({
        format: 3,
        tabId: 'tab',
      });
    }
    expect(() => parseSessionManifest({ ...header, format: 4 })).toThrow(NewerFormatError);
    const view = { savedAt: 1, active: null, documents: [] };
    for (const format of [1, 2, 3]) {
      expect(parseSessionView(JSON.stringify({ ...view, format }))).toMatchObject({ format: 3 });
    }
  });
});
