/**
 * The session writer over the real IndexedDB store: within 2 s of a change, sources written
 * once, `persist()` asked once, a refused write tried again, a Forget everything that is
 * final, and a page turned that writes only the small view record (PF-28). Ported from the old
 * app's `session/writer.test.ts` (which ran over a memory store) without kept records,
 * retention and blobs.
 */
import {
  addSource,
  closeDocument,
  createHistory,
  createSequentialIdGenerator,
  createWorkspace,
  deserializeHistoryTail,
  type DocumentId,
  type EngineEdit,
  type History,
  pushHistory,
  removeSourceIfUnreferenced,
  rotatePages,
  type SourceId,
  undo,
  type Workspace,
} from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseSessionManifest, parseSessionView, type SessionManifest, withView } from './format';
import { listSessions, readKeptManifests } from './restore';
import { buildSessionManifest, buildSessionView, type SnapshotState } from './snapshot';
import { openSessionStorage, type SessionStorage } from './storage';
import {
  SNAPSHOT_DEBOUNCE_MS,
  SNAPSHOT_MAX_WAIT_MS,
  SNAPSHOT_SETTLE_MS,
  SnapshotWriter,
  type WriterDeps,
} from './writer';

const LETTER = { width: 612, height: 792 };
const FLAGS = {
  encrypted: false,
  repaired: false,
  hasAcroForm: false,
  hasXfa: false,
  hasSignatures: false,
  tagged: false,
  linearized: false,
};

function open(names: readonly string[]): { ws: Workspace; docs: DocumentId[] } {
  const ids = createSequentialIdGenerator('w');
  let ws = createWorkspace();
  const docs: DocumentId[] = [];
  for (const name of names) {
    const r = addSource(
      ws,
      {
        name,
        byteLength: 100,
        pageCount: 3,
        pages: [0, 1, 2].map(() => ({ size: LETTER, rotation: 0 as const })),
        fingerprint: `fp-${name}`,
        flags: FLAGS,
        metadata: { policy: 'explicit' },
        outline: [],
      },
      ids,
    );
    ws = r.workspace;
    docs.push(r.documentId);
  }
  return { ws, docs };
}

let dbCount = 0;
let storage: SessionStorage;
let dbName: string;

async function freshStorage(): Promise<SessionStorage> {
  dbName = `recto2:session:test-writer-${++dbCount}-${Date.now()}`;
  const opened = await openSessionStorage({ name: dbName });
  if (!opened.ok) throw new Error(`no storage: ${opened.reason}`);
  return opened.storage;
}

interface Harness {
  readonly writer: SnapshotWriter;
  readonly sourceReads: SourceId[];
  readonly persist: ReturnType<typeof vi.fn>;
  history: History;
  changed: boolean;
  page: number;
}

function harness(history: History, overrides: Partial<WriterDeps> = {}): Harness {
  const sourceReads: SourceId[] = [];
  const persist = vi.fn(() => Promise.resolve(true));
  const h: Harness = {
    sourceReads,
    persist,
    history,
    changed: true,
    page: 2,
    writer: undefined as unknown as SnapshotWriter,
  };
  const state = (): SnapshotState => ({
    history: h.history,
    files: {},
    page: () => h.page,
    changed: () => h.changed,
    facts: () => ({ origin: null, writtenOver: false }),
  });
  (h as { writer: SnapshotWriter }).writer = new SnapshotWriter({
    storage,
    tabId: 'tab-1',
    build: (savedAt) => buildSessionManifest(state(), 'tab-1', savedAt),
    buildView: (savedAt) => buildSessionView(state(), savedAt),
    sourceBytes: (id) => {
      sourceReads.push(id);
      return Promise.resolve(new Blob([`%PDF-${id}`]));
    },
    persist,
    ...overrides,
  });
  return h;
}

/** This tab's manifest as a reload reads it: with its view record over it. */
async function manifest(): Promise<SessionManifest | undefined> {
  const record = (await storage.manifests()).find((m) => m.tabId === 'tab-1');
  if (record === undefined) return undefined;
  const kept = parseSessionManifest(record.text);
  return record.view === undefined ? kept : withView(kept, parseSessionView(record.view));
}

describe('SnapshotWriter', () => {
  beforeEach(async () => {
    storage = await freshStorage();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    storage.close();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
  });

  it('writes within 2 s of a change, even while changes keep coming', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    for (let i = 0; i < 10; i++) {
      h.writer.noteChange('content');
      await vi.advanceTimersByTimeAsync(300);
    }
    // 3 s of changes every 300 ms: written by the 2 s mark, not after the last change only.
    expect(SNAPSHOT_MAX_WAIT_MS).toBeLessThanOrEqual(2000);
    await h.writer.whenIdle();
    expect(await manifest()).toBeDefined();
    expect(h.writer.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    await h.writer.whenIdle();
    expect(h.writer.pending).toBe(false);
  });

  it('writes a change to the documents after a quiet spell within the settle, never back to back', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    await vi.advanceTimersByTimeAsync(SNAPSHOT_DEBOUNCE_MS);
    const commit = vi.spyOn(storage, 'commit');
    const page = ws.documents[docs[0] as DocumentId]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    h.history = pushHistory(h.history, rotatePages(ws, [page], 90), 'Rotate', { now: 1 });
    h.writer.noteChange('content');
    // A page turned within the settle joins its write and does not push it back.
    await vi.advanceTimersByTimeAsync(SNAPSHOT_SETTLE_MS / 2);
    h.page = 1;
    h.writer.noteChange('view');
    await vi.advanceTimersByTimeAsync(SNAPSHOT_SETTLE_MS / 2);
    await h.writer.whenIdle();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(h.writer.pending).toBe(false);
    expect((await manifest())?.documents[0]?.page).toBe(1);
    // The next change, right after that write, waits for the debounce.
    h.history = undo(h.history);
    h.writer.noteChange('content');
    await vi.advanceTimersByTimeAsync(SNAPSHOT_SETTLE_MS);
    await h.writer.whenIdle();
    expect(commit).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SNAPSHOT_DEBOUNCE_MS - SNAPSHOT_SETTLE_MS);
    await h.writer.whenIdle();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(h.writer.pending).toBe(false);
  });

  it('a leave while a write waits for an answer opens that write’s change at once', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    const page = ws.documents[docs[0] as DocumentId]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    h.history = pushHistory(h.history, rotatePages(ws, [page], 90), 'Rotate', { now: 1 });
    h.writer.noteChange('content');
    // The write runs and reads first; the page goes, so the answer never comes.
    const read = vi.spyOn(storage, 'storedSources').mockReturnValue(new Promise(() => undefined));
    void h.writer.flush();
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    h.writer.leave();
    await vi.waitFor(async () => {
      expect(deserializeHistoryTail((await manifest())?.history).past).toHaveLength(1);
    });
  });

  /** One turn of the first page on top of `h`'s history, noted. */
  function turn(h: Harness): void {
    const { workspace } = h.history.present;
    const page = Object.values(workspace.documents)[0]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    const now = h.history.past.length + 1;
    h.history = pushHistory(h.history, rotatePages(workspace, [page], 90), 'Rotate', { now });
    h.writer.noteChange('content');
  }
  const steps = async () => deserializeHistoryTail((await manifest())?.history).past.length;

  it('a leave writes what came after the write that is running, which never lands over it', async () => {
    const h = harness(createHistory(open(['a.pdf']).ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    turn(h);
    let answer: () => void = () => undefined;
    const stored = await storage.storedSources();
    const read = vi
      .spyOn(storage, 'storedSources')
      .mockReturnValueOnce(new Promise((resolve) => (answer = () => resolve(stored))));
    void h.writer.flush();
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    // The second change comes while the first is being written; then the page is left.
    turn(h);
    h.writer.leave();
    await vi.waitFor(async () => expect(await steps()).toBe(2));
    // The page lives a little longer: the older write gets its answer after all.
    const commit = vi.spyOn(storage, 'commit');
    answer();
    await h.writer.whenIdle();
    expect(commit).not.toHaveBeenCalled();
    expect(await steps()).toBe(2);
    expect(h.writer.pending).toBe(false);
  });

  it('a page that lives on after such a leave has it written once more, in the queue', async () => {
    const h = harness(createHistory(open(['a.pdf']).ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    turn(h);
    void h.writer.flush();
    turn(h);
    h.writer.leave();
    turn(h);
    await h.writer.flush();
    await h.writer.whenIdle();
    expect(await steps()).toBe(3);
    expect(h.writer.pending).toBe(false);
  });

  it('a leave takes the place of a write whose transaction would hold it back', async () => {
    const statuses: (string | null)[] = [];
    const h = harness(createHistory(open(['a.pdf']).ws, 'Open', 0), {
      onStatus: (s) => statuses.push(s.writeFailed),
    });
    h.writer.noteChange('content');
    await h.writer.flush();
    turn(h);
    const now = vi.spyOn(storage, 'commitNow');
    // The leave comes with its transaction open, waiting for answers a page that goes never reads.
    const run = storage.commit.bind(storage);
    const commit = vi.spyOn(storage, 'commit').mockImplementationOnce(async (change) => {
      const landed = run(change);
      for (let i = 0; i < 5; i++) await Promise.resolve();
      h.writer.leave();
      return landed;
    });
    const writing = h.writer.flush();
    await vi.waitFor(() => expect(now).toHaveBeenCalled());
    await expect(commit.mock.results[0]?.value).rejects.toMatchObject({ code: 'superseded' });
    await expect(now.mock.results[0]?.value).resolves.toBeUndefined();
    expect(await steps()).toBe(1);
    // No failure to tell, and a page that stays has it written like any other.
    await writing;
    await h.writer.whenIdle();
    expect(h.writer.pending).toBe(false);
    expect(new Set(statuses)).toEqual(new Set([null]));
    expect(await steps()).toBe(1);
  });

  it('a document closed behind a running write is gone when the page is left', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    turn(h);
    const read = vi.spyOn(storage, 'storedSources').mockReturnValue(new Promise(() => undefined));
    void h.writer.flush();
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    h.history = createHistory(closeDocument(ws, docs[0] as DocumentId), 'Close', 5);
    h.writer.noteChange('content');
    h.writer.leave();
    await vi.waitFor(async () => expect(await manifest()).toBeUndefined());
  });

  it('a leave behind Forget everything writes nothing back that was forgotten', async () => {
    const h = harness(createHistory(open(['a.pdf']).ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    turn(h);
    const cleared = h.writer.clearAll();
    h.writer.leave();
    expect(await cleared).toBe(true);
    await h.writer.whenIdle();
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
  });

  it('a leave after a view write found no manifest repeats no view record', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    // The manifest is gone for the view write, and the manifest it writes instead names a
    // source not stored yet: it reads first, and the answer never comes (the page goes).
    vi.spyOn(storage, 'putView').mockResolvedValue(false);
    const read = vi.spyOn(storage, 'storedSources').mockReturnValue(new Promise(() => undefined));
    h.history = createHistory(open(['a.pdf', 'b.pdf']).ws, 'Open', 0);
    h.page = 1;
    h.writer.noteChange('view');
    void h.writer.flush();
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    const now = vi.spyOn(storage, 'commitNow');
    h.writer.leave();
    expect(now).not.toHaveBeenCalled();
  });

  it('takes its delays from the caller', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0), { debounceMs: 0, maxWaitMs: 0 });
    h.writer.noteChange('content');
    await vi.advanceTimersByTimeAsync(0);
    await h.writer.whenIdle();
    expect(await manifest()).toBeDefined();
    expect(h.writer.pending).toBe(false);
  });

  it('writes each source once, the manifest every time, and asks persist() once', async () => {
    const { ws, docs } = open(['a.pdf']);
    const doc = docs[0] as DocumentId;
    let history = createHistory(ws, 'Open', 0);
    const h = harness(history);
    h.writer.noteChange('content');
    await h.writer.flush();
    const page = ws.documents[doc]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    history = pushHistory(history, rotatePages(ws, [page], 90), 'Rotate', { now: 1 });
    h.history = history;
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(h.sourceReads).toHaveLength(1);
    expect(h.persist).toHaveBeenCalledTimes(1);
    const kept = await manifest();
    expect(kept?.documents).toEqual([
      {
        id: doc,
        title: 'a',
        pages: 3,
        page: 2,
        changed: true,
        origin: null,
        writtenOver: false,
      },
    ]);
    const restored = deserializeHistoryTail(kept?.history);
    expect(restored.past).toHaveLength(1);
    expect(undo(restored).present.label).toBe('Open');
  });

  it('a source whose bytes are not to be had costs only its own document; it is tried again', async () => {
    const { ws, docs } = open(['a.pdf', 'b.pdf']);
    const [a] = Object.keys(ws.sources) as SourceId[];
    let gone = true;
    const h = harness(createHistory(ws, 'Open', 0), {
      sourceBytes: (id) => Promise.resolve(gone && id === a ? undefined : new Blob([`%PDF-${id}`])),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.writer.noteChange('content');
    await h.writer.flush();
    expect((await manifest())?.documents.map((d) => d.id)).toEqual(docs);
    expect((await storage.storedSources()).size).toBe(1);
    // Not all of it is on the device: it is said, and the page asks before it is left.
    expect(h.writer.pending).toBe(true);

    gone = false;
    await h.writer.flush();
    expect((await storage.storedSources()).size).toBe(2);
    expect(h.writer.pending).toBe(false);
  });

  it('never waits for persist(): a prompt nobody answers (Firefox) blocks no write', async () => {
    const { ws } = open(['a.pdf']);
    const idle: boolean[] = [];
    const h = harness(createHistory(ws, 'Open', 0), {
      persist: () => new Promise<boolean>(() => undefined),
      onStatus: (s) => idle.push(s.idle),
    });
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(await manifest()).toBeDefined();
    expect(h.writer.idle).toBe(true);
    // A second write is not held up either.
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(h.writer.idle).toBe(true);
    expect(idle.at(-1)).toBe(true);
  });

  it('asks persist() only once a document has changes', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.changed = false;
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(h.persist).not.toHaveBeenCalled();
    h.changed = true;
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(h.persist).toHaveBeenCalledTimes(1);
  });

  it('does not write again when nothing changed (a hide after a write)', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    const commit = vi.spyOn(storage, 'commit');
    h.writer.noteChange('view');
    await h.writer.flush();
    await h.writer.flush();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('writes a source again when another tab forgot everything', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    await storage.clear();
    h.writer.noteChange('view');
    await h.writer.flush();
    expect(h.sourceReads).toHaveLength(2);
    expect((await storage.storedSources()).size).toBe(1);
  });

  it('removes its manifest and the bytes once no document is open', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(await manifest()).toBeDefined();
    const empty = closeDocument(ws, docs[0] as DocumentId);
    h.history = createHistory(empty, 'Close', 1);
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(await manifest()).toBeUndefined();
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
  });

  it('a leave write after this tab swept a source writes its bytes again (PF-30)', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    // Closed: the manifest goes, and the commit sweeps the source nothing names any more.
    h.history = pushHistory(h.history, closeDocument(ws, docs[0] as DocumentId), 'Close', {
      now: 1,
    });
    h.writer.noteChange('content');
    await h.writer.flush();
    expect((await storage.storedSources()).size).toBe(0);
    // Undo brings the document back under the same source id, and the page is left at once.
    h.history = undo(h.history);
    h.writer.noteChange('content');
    h.writer.leave();
    await h.writer.whenIdle();
    const kept = await manifest();
    const stored = await storage.storedSources();
    expect(kept?.sources.map((s) => s.id)).toEqual(['w-src-1']);
    for (const s of kept?.sources ?? []) expect(stored.has(s.id)).toBe(true);
  });

  it('a leave write after the tail let a closed document go writes its bytes again', async () => {
    const { ws, docs } = open(['a.pdf', 'b.pdf']);
    const [a, b] = docs as [DocumentId, DocumentId];
    let history = createHistory(ws, 'Open', 0);
    const h = harness(history);
    h.writer.noteChange('content');
    await h.writer.flush();
    // b closed, then 20 steps on a: b's entry leaves the kept tail, and its source is swept.
    // Closed as the app closes it: the source goes from the workspace with its last page.
    const ref = ws.documents[b]?.pages[0]?.ref;
    if (ref?.kind !== 'source') throw new Error('no source');
    const sourceOfB = ref.source;
    let current = removeSourceIfUnreferenced(closeDocument(ws, b), sourceOfB);
    history = pushHistory(history, current, 'Close', { now: 1 });
    const page = ws.documents[a]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    for (let i = 0; i < 20; i++) {
      current = rotatePages(current, [page], 90);
      history = pushHistory(history, current, `Rotate ${i}`, { now: i + 2 });
    }
    h.history = history;
    h.writer.noteChange('content');
    await h.writer.flush();
    expect((await storage.storedSources()).size).toBe(1);
    // One undo brings b's entry back into the tail, and the page is left at once.
    h.history = undo(h.history);
    h.writer.noteChange('content');
    h.writer.leave();
    await h.writer.whenIdle();
    const kept = await manifest();
    const stored = await storage.storedSources();
    expect(kept?.sources).toHaveLength(2);
    for (const s of kept?.sources ?? []) expect(stored.has(s.id)).toBe(true);
  });

  it('Forget everything is final: a write queued before it never lands after it', async () => {
    const { ws } = open(['a.pdf', 'b.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    // A change is pending (timer armed), and a write is queued, when Forget is pressed.
    h.writer.noteChange('content');
    const writing = h.writer.flush();
    h.writer.noteChange('view');
    const cleared = h.writer.clearAll();
    await writing;
    expect(await cleared).toBe(true);
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    await vi.advanceTimersByTimeAsync(5000);
    await h.writer.flush();
    await h.writer.whenIdle();
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    expect(h.writer.pending).toBe(false);
    // A new change is kept again.
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(await manifest()).toBeDefined();
  });

  it('Forget everything stays final when the write before it fails', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let refuse: (error: Error) => void = () => undefined;
    const commit = vi
      .spyOn(storage, 'commit')
      .mockImplementationOnce(() => new Promise<void>((_resolve, reject) => (refuse = reject)));
    // A write is running when Forget everything is pressed; then the write is refused.
    h.writer.noteChange('content');
    const writing = h.writer.flush();
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    const cleared = h.writer.clearAll();
    refuse(Object.assign(new Error('full'), { name: 'QuotaExceededError' }));
    await writing;
    expect(await cleared).toBe(true);
    // The tab is hidden: nothing to write, nothing written back.
    await h.writer.flush();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(h.writer.pending).toBe(false);
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
  });

  it('reports a refused write with its code and tries again with the next flush', async () => {
    const { ws } = open(['a.pdf']);
    const status: (string | null)[] = [];
    const h = harness(createHistory(ws, 'Open', 0), {
      onStatus: (s) => status.push(s.writeFailed),
    });
    const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    vi.spyOn(storage, 'commit').mockRejectedValueOnce(quota);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    h.writer.noteChange('content');
    await h.writer.flush();
    expect(h.writer.pending).toBe(true);
    expect(status.at(-1)).toBe('quota');
    await h.writer.flush();
    expect(h.writer.pending).toBe(false);
    expect(status.at(-1)).toBeNull();
    expect(await manifest()).toBeDefined();
  });

  it('stores a 20 MB file once: its bytes and a manifest of a few kilobytes', async () => {
    const { ws, docs } = open(['big.pdf']);
    const doc = docs[0] as DocumentId;
    const size = 20 * 1024 * 1024;
    let history = createHistory(ws, 'Open', 0);
    const h = harness(history, {
      sourceBytes: () => Promise.resolve(new Blob([new Uint8Array(size)])),
    });
    h.writer.noteChange('content');
    await h.writer.flush();
    // Twenty more steps: the manifest grows with the tail, the bytes do not.
    const page = ws.documents[doc]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    let current = ws;
    for (let i = 0; i < 20; i++) {
      current = rotatePages(current, [page], 90);
      history = pushHistory(history, current, `Rotate ${i}`, { now: i + 1 });
    }
    h.history = history;
    h.writer.noteChange('content');
    await h.writer.flush();
    const usage = await storage.usage();
    expect(usage.sources).toBe(1);
    expect(usage.bytes).toBeGreaterThan(size);
    expect(usage.bytes - size).toBeLessThan(64 * 1024);
  });
  it('turns 30 pages over three 4 MB photos without rewriting the manifest', async () => {
    const { ws } = open(['photos.pdf']);
    const source = Object.keys(ws.sources)[0] as SourceId;
    // Three replaced photos, their bytes inline as base64 (PF-27): about 16 MB of manifest.
    const photo = 'A'.repeat(Math.ceil((4 * 1024 * 1024) / 3) * 4);
    const photos: EngineEdit[] = [0, 1, 2].map((pageIndex) => ({
      id: `photo-${String(pageIndex)}`,
      source,
      pageIndex,
      kind: 'image.replace',
      payload: { data: photo },
    }));
    const h = harness(createHistory({ ...ws, engineEdits: photos }, 'Replace', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    const commit = vi.spyOn(storage, 'commit');
    const putView = vi.spyOn(storage, 'putView');
    for (let i = 1; i <= 30; i++) {
      h.page = i % 3;
      h.writer.noteChange('view');
      await h.writer.flush();
    }
    expect(commit).not.toHaveBeenCalled();
    expect(putView).toHaveBeenCalledTimes(30);
    for (const [, text] of putView.mock.calls) expect(new Blob([text]).size).toBeLessThan(1024);
    // A reload reads the manifest written with the photos, on the page turned to last.
    const kept = await manifest();
    expect(kept?.documents.map((d) => d.page)).toEqual([0]);
    expect(deserializeHistoryTail(kept?.history).present.workspace.engineEdits).toHaveLength(3);
  });

  it('a change to the documents after a page turn rewrites the manifest, view and all', async () => {
    const { ws, docs } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    h.page = 1;
    h.writer.noteChange('view');
    await h.writer.flush();
    expect((await storage.manifests())[0]?.view).toBeDefined();
    const page = ws.documents[docs[0] as DocumentId]?.pages[0]?.id;
    if (!page) throw new Error('no page');
    h.history = pushHistory(h.history, rotatePages(ws, [page], 90), 'Rotate', { now: 1 });
    h.page = 0;
    h.writer.noteChange('content');
    await h.writer.flush();
    const [record] = await storage.manifests();
    expect(record?.view).toBeUndefined();
    expect(parseSessionManifest(record?.text).documents[0]?.page).toBe(0);
  });

  it('a view record that cannot be read is ignored: the manifest’s own facts stand', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    // A tab killed mid-write never leaves this (a transaction lands whole), but a damaged
    // record must not keep a session from restoring.
    expect(await storage.putView('tab-1', '{"format":1,"savedAt":')).toBe(true);
    const record = (await storage.manifests())[0];
    if (record === undefined) throw new Error('nothing kept');
    expect(() => parseSessionView(record.view ?? '')).toThrow();
    const listed = await listSessions(storage, new Set());
    expect(listed.damaged).toEqual([]);
    expect(listed.sessions[0]?.documents).toHaveLength(1);
    const restored = await readKeptManifests(storage, new Set());
    expect(restored.manifests[0]?.documents[0]?.page).toBe(2);
  });

  it('Forget everything also clears the view record', async () => {
    const { ws } = open(['a.pdf']);
    const h = harness(createHistory(ws, 'Open', 0));
    h.writer.noteChange('content');
    await h.writer.flush();
    h.page = 0;
    h.writer.noteChange('view');
    await h.writer.flush();
    expect((await storage.manifests())[0]?.view).toBeDefined();
    expect(await h.writer.clearAll()).toBe(true);
    expect(await storage.manifests()).toEqual([]);
    expect(await storage.usage()).toEqual({ bytes: 0, sources: 0, manifests: 0 });
    // No view record is ever written without its manifest.
    expect(await storage.putView('tab-1', '{}')).toBe(false);
    expect(await storage.manifests()).toEqual([]);
  });
});
