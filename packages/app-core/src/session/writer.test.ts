/**
 * The session writer over the real IndexedDB store: within 2 s of a change, sources written
 * once, `persist()` asked once, a refused write tried again, and a Forget everything that is
 * final. Ported from the old app's `session/writer.test.ts` (which ran over a memory store)
 * without kept records, retention and blobs.
 */
import {
  addSource,
  closeDocument,
  createHistory,
  createSequentialIdGenerator,
  createWorkspace,
  deserializeHistoryTail,
  type DocumentId,
  type History,
  pushHistory,
  rotatePages,
  type SourceId,
  undo,
  type Workspace,
} from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseSessionManifest, type SessionManifest } from './format';
import { buildSessionManifest } from './snapshot';
import { openSessionStorage, type SessionStorage } from './storage';
import { SNAPSHOT_MAX_WAIT_MS, SnapshotWriter, type WriterDeps } from './writer';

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
}

function harness(history: History, overrides: Partial<WriterDeps> = {}): Harness {
  const sourceReads: SourceId[] = [];
  const persist = vi.fn(() => Promise.resolve(true));
  const h: Harness = {
    sourceReads,
    persist,
    history,
    changed: true,
    writer: undefined as unknown as SnapshotWriter,
  };
  (h as { writer: SnapshotWriter }).writer = new SnapshotWriter({
    storage,
    tabId: 'tab-1',
    build: (savedAt) =>
      buildSessionManifest(
        {
          history: h.history,
          files: {},
          page: () => 2,
          changed: () => h.changed,
          facts: () => ({ origin: null, writtenOver: false }),
        },
        'tab-1',
        savedAt,
      ),
    sourceBytes: (id) => {
      sourceReads.push(id);
      return Promise.resolve(new Blob([`%PDF-${id}`]));
    },
    persist,
    ...overrides,
  });
  return h;
}

async function manifest(): Promise<SessionManifest | undefined> {
  const record = (await storage.manifests()).find((m) => m.tabId === 'tab-1');
  return record === undefined ? undefined : parseSessionManifest(record.text);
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
});
