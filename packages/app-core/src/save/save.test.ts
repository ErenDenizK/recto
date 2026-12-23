/**
 * Save planning and the write, ported from the old app's `files/save.test.ts` and
 * `export/deliver.test.ts`: the route for each environment, the read-back that verifies a
 * write, and saves end to end against a stubbed handle (Replace asked once per file and
 * session, the write prompt once, the saved mark moving). The bytes are stubbed here; the
 * real build is `export.test.ts`'s and `session-save.test.ts`'s.
 */
import {
  addSource,
  createHistory,
  createSequentialIdGenerator,
  createWorkspace,
  type DocumentId,
  splitDocument,
  type Workspace,
} from '@pdf-editor/document-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recentsStore } from '../files/recents';
import { resetWorkspace, workspaceStore } from '../workspace/workspace-store';
import { prepareExport } from './export';
import {
  downloadBlob,
  pendingDownloadCount,
  planSave,
  rememberDocumentHandle,
  resetSave,
  REVOKE_DELAY_MS,
  sameBytes,
  saveCopy,
  saveDocument,
  type SaveEnvironment,
  saveProgress,
  type SaveQuestions,
  type WritableFileHandle,
  writeAndVerify,
} from './save';
import {
  captureState,
  isInFile,
  resetSavedMarks,
  savedStore,
  watchSavedMarks,
} from './saved-marks';

const written = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);

vi.mock(import('./export'), async (importOriginal) => ({
  ...(await importOriginal()),
  // No engine here: the build is stubbed whole.
  defaultExportDependencies: vi.fn(() => ({}) as never),
  prepareExport: vi.fn(() =>
    Promise.resolve({
      ok: true as const,
      value: {
        state: captureState(),
        bytes: written.slice().buffer,
        verification: { ok: true, problems: [] },
        sourceNotes: { securityRemoved: [], repaired: [] },
      } as never,
    }),
  ),
}));

/** Stand-ins for the edit runner's two (the build itself is stubbed here). */
const run = {
  deps: {
    appliedEdits: () => [],
    exclusive: <T>(task: () => Promise<T>) => task(),
  },
};

const ENV: SaveEnvironment = {
  inFile: false,
  handle: false,
  replaceAnswered: false,
  savePicker: false,
};

describe('planSave', () => {
  it('writes nothing when everything is in the file', () => {
    expect(planSave({ ...ENV, inFile: true, handle: true })).toEqual({
      route: 'nothing',
      askReplace: false,
    });
  });

  it('writes in place with a handle, asking Replace until it was answered', () => {
    expect(planSave({ ...ENV, handle: true, savePicker: true })).toEqual({
      route: 'in-place',
      askReplace: true,
    });
    expect(planSave({ ...ENV, handle: true, replaceAnswered: true })).toEqual({
      route: 'in-place',
      askReplace: false,
    });
  });

  it('opens the save picker without a handle (Chromium 153 after a restore, combines)', () => {
    expect(planSave({ ...ENV, savePicker: true })).toEqual({ route: 'picker', askReplace: false });
  });

  it('downloads without File System Access', () => {
    expect(planSave(ENV).route).toBe('download');
  });
});

describe('progress and bytes', () => {
  it('progress only moves forward through the phases and stays under the write', () => {
    const steps = [
      saveProgress({ phase: 'reading', done: 0, total: 2 }),
      saveProgress({ phase: 'reading', done: 2, total: 2 }),
      saveProgress({ phase: 'assembling', done: 3, total: 6 }),
      saveProgress({ phase: 'assembling', done: 6, total: 6 }),
      saveProgress({ phase: 'verifying', done: 1, total: 1 }),
    ];
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i]).toBeGreaterThanOrEqual(steps[i - 1] ?? 0);
    }
    expect(steps.at(-1)).toBeLessThanOrEqual(95);
  });

  it('compares bytes exactly', () => {
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(sameBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(sameBytes(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});

interface StubHandle extends WritableFileHandle {
  bytes: Uint8Array<ArrayBuffer>;
  prompts: number;
  permission: PermissionState;
  /** Corrupts what is read back (a write that did not land as written). */
  corrupt?: boolean;
  /** The file is gone (moved or deleted). */
  missing?: boolean;
  /** The disk refuses the write. */
  full?: boolean;
  aborted: number;
}

function stubHandle(name = 'report.pdf'): StubHandle {
  const gone = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
  const handle: StubHandle = {
    kind: 'file',
    name,
    bytes: new Uint8Array([1, 2, 3]),
    prompts: 0,
    permission: 'prompt',
    aborted: 0,
    getFile() {
      if (handle.missing) return gone();
      const bytes = handle.corrupt ? handle.bytes.map((b) => b ^ 1) : handle.bytes;
      return Promise.resolve(new File([bytes], name, { type: 'application/pdf' }));
    },
    createWritable() {
      if (handle.missing) return gone();
      const chunks: Uint8Array[] = [];
      return Promise.resolve({
        write(data: BufferSource) {
          if (handle.full) return Promise.reject(new DOMException('full', 'QuotaExceededError'));
          const view = ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : new Uint8Array(data);
          chunks.push(view.slice());
          return Promise.resolve();
        },
        close() {
          const size = chunks.reduce((n, c) => n + c.byteLength, 0);
          const all = new Uint8Array(size);
          let at = 0;
          for (const chunk of chunks) {
            all.set(chunk, at);
            at += chunk.byteLength;
          }
          handle.bytes = all;
          return Promise.resolve();
        },
        abort() {
          handle.aborted += 1;
          chunks.length = 0;
          return Promise.resolve();
        },
      });
    },
    queryPermission({ mode }) {
      return Promise.resolve(mode === 'read' ? 'granted' : handle.permission);
    },
    requestPermission() {
      handle.prompts += 1;
      handle.permission = 'granted';
      return Promise.resolve('granted');
    },
  };
  return handle;
}

describe('writeAndVerify', () => {
  it('writes, then reads the file back and compares it', async () => {
    const handle = stubHandle();
    await writeAndVerify(handle, written.slice().buffer);
    expect([...handle.bytes]).toEqual([...written]);
  });

  it('fails when the file does not read back as written', async () => {
    const handle = stubHandle();
    handle.corrupt = true;
    await expect(writeAndVerify(handle, written.slice().buffer)).rejects.toMatchObject({
      code: 'mismatch',
    });
  });

  it('fails as "moved" when the file is gone', async () => {
    const handle = stubHandle();
    handle.missing = true;
    await expect(writeAndVerify(handle, written.slice().buffer)).rejects.toMatchObject({
      code: 'moved',
    });
  });

  it('aborts the writable on a write failure so no truncated file remains', async () => {
    const handle = stubHandle();
    handle.full = true;
    await expect(writeAndVerify(handle, written.slice().buffer)).rejects.toMatchObject({
      code: 'write-failed',
    });
    expect(handle.aborted).toBe(1);
    expect([...handle.bytes]).toEqual([1, 2, 3]);
  });
});

describe('downloadBlob', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('downloads through an object URL that is revoked after the grace period', () => {
    vi.useFakeTimers();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    downloadBlob(new Blob([written]), 'out.pdf');
    expect(click).toHaveBeenCalledTimes(1);
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('out.pdf');
    expect(anchor.href).toMatch(/^blob:/);
    expect(pendingDownloadCount()).toBe(1);
    vi.advanceTimersByTime(REVOKE_DELAY_MS);
    expect(revoke).toHaveBeenCalledWith(anchor.href);
    expect(pendingDownloadCount()).toBe(0);
  });
});

const ids = createSequentialIdGenerator('save');

function openedWorkspace(): Workspace {
  return addSource(
    createWorkspace(),
    {
      name: 'report.pdf',
      byteLength: 3,
      pageCount: 2,
      pages: [
        { size: { width: 612, height: 792 }, rotation: 0 },
        { size: { width: 612, height: 792 }, rotation: 0 },
      ],
      fingerprint: 'report',
      flags: {
        encrypted: false,
        repaired: false,
        hasAcroForm: false,
        hasXfa: false,
        hasSignatures: false,
        tagged: false,
        linearized: false,
      },
      metadata: { policy: 'inherit-first-source' },
      outline: [],
    },
    ids,
  ).workspace;
}

function rotateFirstPage(id: DocumentId): void {
  const page = workspaceStore.getState().workspace.documents[id]?.pages[0]?.id;
  if (page) workspaceStore.getState().rotatePages([page], 90);
}

/** Replaces the save picker for one test; returns the restore. */
function withSavePicker(picker: unknown): () => void {
  const before = Object.getOwnPropertyDescriptor(window, 'showSaveFilePicker');
  Object.defineProperty(window, 'showSaveFilePicker', { value: picker, configurable: true });
  return () => {
    if (before) Object.defineProperty(window, 'showSaveFilePicker', before);
    else delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  };
}

/** A picked file (the picker created it, empty) that can be removed. */
function pickedHandle(name = 'report.pdf'): StubHandle & { removed: number } {
  const handle = Object.assign(stubHandle(name), { removed: 0 });
  handle.bytes = new Uint8Array();
  handle.permission = 'granted';
  return Object.assign(handle, {
    remove: () => {
      handle.removed += 1;
      return Promise.resolve();
    },
  });
}

describe('saveDocument', () => {
  let id: DocumentId;
  const inFile = () => isInFile(workspaceStore.getState().workspace, id);
  const questions = (answer = true): SaveQuestions & { asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      pickerDescription: 'PDF document',
      confirmReplace: (name) => {
        asked.push(name);
        return Promise.resolve(answer);
      },
    };
  };

  beforeEach(() => {
    vi.mocked(prepareExport).mockClear();
    resetWorkspace();
    resetSavedMarks();
    resetSave();
    watchSavedMarks();
    const workspace = openedWorkspace();
    id = workspace.documentOrder[0] as DocumentId;
    workspaceStore.setState({ history: createHistory(workspace, 'Open', 1), workspace });
  });

  afterEach(() => {
    resetSave();
    resetWorkspace();
    recentsStore.setState({ entries: [] });
    vi.restoreAllMocks();
  });

  it('says everything is in the file and writes nothing when nothing is new', async () => {
    const handle = stubHandle();
    rememberDocumentHandle(id, handle);
    expect(inFile()).toBe(true);
    const ask = questions();
    expect(await saveDocument(id, ask, run)).toEqual({ kind: 'nothing-new', name: 'report.pdf' });
    expect(ask.asked).toEqual([]);
    expect([...handle.bytes]).toEqual([1, 2, 3]);
  });

  it('asks Replace and the write prompt the first time, then saves with one press', async () => {
    const handle = stubHandle();
    rememberDocumentHandle(id, handle);
    rotateFirstPage(id);
    expect(inFile()).toBe(false);

    const ask = questions();
    expect(await saveDocument(id, ask, run)).toMatchObject({ kind: 'saved', route: 'in-place' });
    // The build got the edit runner's two: it waits for queued edits and reads the engine's.
    expect(vi.mocked(prepareExport).mock.calls[0]?.[2]).toMatchObject(run.deps);
    expect(ask.asked).toEqual(['report.pdf']);
    expect(handle.prompts).toBe(1);
    expect([...handle.bytes]).toEqual([...written]);
    expect(inFile()).toBe(true);
    expect(savedStore.getState().marks[id]?.handleKept).toBe(true);

    // The second save over the same file this session: no question, no prompt.
    rotateFirstPage(id);
    handle.bytes = new Uint8Array([9]);
    await saveDocument(id, ask, run);
    expect(ask.asked).toEqual(['report.pdf']);
    expect(handle.prompts).toBe(1);
    expect([...handle.bytes]).toEqual([...written]);
    expect(inFile()).toBe(true);
  });

  it('"No" to Replace writes nothing', async () => {
    const handle = stubHandle();
    rememberDocumentHandle(id, handle);
    rotateFirstPage(id);
    expect(await saveDocument(id, questions(false), run)).toEqual({ kind: 'cancelled' });
    expect([...handle.bytes]).toEqual([1, 2, 3]);
    expect(handle.prompts).toBe(0);
    expect(inFile()).toBe(false);
  });

  it('a failed read-back keeps the change out of the file and says so', async () => {
    const handle = stubHandle();
    handle.permission = 'granted';
    handle.corrupt = true;
    rememberDocumentHandle(id, handle);
    rotateFirstPage(id);
    expect(await saveDocument(id, questions(), run)).toEqual({
      kind: 'failed',
      code: 'mismatch',
      name: 'report.pdf',
    });
    expect(inFile()).toBe(false);
  });

  it('a change made while the save runs stays out of the file', async () => {
    const handle = stubHandle();
    handle.permission = 'granted';
    rememberDocumentHandle(id, handle);
    rotateFirstPage(id);
    vi.mocked(prepareExport).mockImplementationOnce(() => {
      const state = captureState();
      // Another page, so the step does not join the first rotation's.
      const second = workspaceStore.getState().workspace.documents[id]?.pages[1]?.id;
      if (second) workspaceStore.getState().rotatePages([second], 90);
      return Promise.resolve({
        ok: true,
        value: {
          state,
          bytes: written.slice().buffer,
          sourceNotes: { securityRemoved: [], repaired: [] },
        } as never,
      });
    });
    expect(await saveDocument(id, questions(), run)).toMatchObject({ kind: 'saved' });
    expect(inFile()).toBe(false);
    workspaceStore.getState().undo();
    expect(inFile()).toBe(true);
  });

  it('a change undone while the save waits for the edit queue is not in the file', async () => {
    const handle = stubHandle();
    handle.permission = 'granted';
    rememberDocumentHandle(id, handle);
    rotateFirstPage(id);
    const real = vi.mocked(prepareExport).getMockImplementation();
    vi.mocked(prepareExport).mockImplementationOnce((...args) => {
      // The queue lets the build in only after the undo: this is what it reads.
      workspaceStore.getState().undo();
      if (real === undefined) throw new Error('no stub');
      return real(...args);
    });
    expect(await saveDocument(id, questions(), run)).toMatchObject({ kind: 'saved' });
    expect(inFile()).toBe(true);
    workspaceStore.getState().redo();
    expect(inFile()).toBe(false);
  });

  it('a split part never writes over the file it came from; its first Save is Save as', async () => {
    // report.pdf was opened through the picker: Recents holds its handle. Splitting makes new
    // documents from report.pdf's pages.
    const original = stubHandle();
    original.permission = 'granted';
    rememberDocumentHandle(id, original);
    recentsStore.setState({
      entries: [{ id: 'recent-1', name: 'report.pdf', size: 3, openedAt: 1, handle: original }],
    });
    workspaceStore
      .getState()
      .applyOperation((ws, gen) => splitDocument(ws, id, { mode: 'every', n: 1 }, gen), 'Split');
    const part = workspaceStore.getState().workspace.documentOrder[0] as DocumentId;
    expect(part).not.toBe(id);

    const picked = stubHandle('report (1 of 2).pdf');
    const picker = vi.fn(() => Promise.resolve(picked));
    const restore = withSavePicker(picker);
    try {
      expect(await saveDocument(part, questions(), run)).toMatchObject({
        kind: 'saved',
        route: 'picker',
        name: 'report (1 of 2).pdf',
      });
    } finally {
      restore();
    }
    expect([...original.bytes]).toEqual([1, 2, 3]);
    expect(picker).toHaveBeenCalledTimes(1);
    expect([...picked.bytes]).toEqual([...written]);
  });

  it('a picked file the save could not fill is removed, and the failure says so', async () => {
    const picked = pickedHandle();
    const restore = withSavePicker(() => Promise.resolve(picked));
    vi.mocked(prepareExport).mockResolvedValueOnce({
      ok: false,
      error: { code: 'unverified', message: 'bad', problems: ['Page count 1, expected 2'] },
    });
    try {
      rotateFirstPage(id);
      expect(await saveDocument(id, questions(), run)).toEqual({
        kind: 'failed',
        code: 'unverified',
        name: 'report.pdf',
        problems: ['Page count 1, expected 2'],
        emptyFile: 'removed',
      });
    } finally {
      restore();
    }
    expect(picked.removed).toBe(1);
    expect(inFile()).toBe(false);
  });

  it('closing the save picker writes nothing', async () => {
    const restore = withSavePicker(() => Promise.reject(new DOMException('closed', 'AbortError')));
    try {
      rotateFirstPage(id);
      expect(await saveDocument(id, questions(), run)).toEqual({ kind: 'cancelled' });
    } finally {
      restore();
    }
    expect(prepareExport).not.toHaveBeenCalled();
    expect(inFile()).toBe(false);
  });

  it('downloads a copy where the browser cannot write in place', async () => {
    const restore = withSavePicker(undefined);
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    try {
      rotateFirstPage(id);
      expect(await saveDocument(id, questions(), run)).toMatchObject({
        kind: 'saved',
        route: 'download',
        name: 'report.pdf',
      });
      expect(click).toHaveBeenCalledTimes(1);
      expect(inFile()).toBe(true);
      expect(savedStore.getState().marks[id]?.handleKept).toBe(false);
    } finally {
      restore();
    }
  });
});

describe('saveCopy', () => {
  let id: DocumentId;

  beforeEach(() => {
    vi.mocked(prepareExport).mockClear();
    resetWorkspace();
    resetSavedMarks();
    resetSave();
    watchSavedMarks();
    const workspace = openedWorkspace();
    id = workspace.documentOrder[0] as DocumentId;
    workspaceStore.setState({ history: createHistory(workspace, 'Open', 1), workspace });
  });

  afterEach(() => {
    resetSave();
    resetWorkspace();
    vi.restoreAllMocks();
  });

  it('writes the typed name through the save picker and leaves the saved mark alone', async () => {
    rotateFirstPage(id);
    const picked = pickedHandle('signed copy.pdf');
    const picker = vi.fn((options: { suggestedName?: string }) => {
      expect(options.suggestedName).toBe('signed copy.pdf');
      return Promise.resolve(picked);
    });
    const restore = withSavePicker(picker);
    try {
      expect(
        await saveCopy(id, { pickerDescription: 'PDF document' }, { ...run, name: 'signed copy' }),
      ).toMatchObject({ kind: 'saved', route: 'picker', name: 'signed copy.pdf' });
      // Closing the picker writes nothing.
      const closed = withSavePicker(() => Promise.reject(new DOMException('closed', 'AbortError')));
      expect(await saveCopy(id, { pickerDescription: 'PDF document' }, run)).toEqual({
        kind: 'cancelled',
      });
      closed();
    } finally {
      restore();
    }
    expect([...picked.bytes]).toEqual([...written]);
    expect(isInFile(workspaceStore.getState().workspace, id)).toBe(false);
  });
});
