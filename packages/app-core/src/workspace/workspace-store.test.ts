/**
 * The workspace store against the real PDFium worker (Vitest browser mode): files open as
 * documents with their pages and page sizes, a second file is a second document, either can be
 * made active or closed, an encrypted file asks through the password queue, a file that is not
 * a PDF fails with a code, and the viewer's reader reads the active document. Then the
 * lifetimes ported from the old app: sources an operation is still preparing are protected
 * from garbage collection by the operation that opened them, and only by it.
 */
import {
  getActiveDocument,
  newEmptyDocument,
  pageContentSize,
  type SourceId,
} from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { getEngineService, RENDER_PRIORITY } from '../engine';
import { workspaceDocumentReader } from './document-reader';
import { answerPassword, passwordStore, requestPassword, resetPasswords } from './password';
import { bootTestEngine, deferred, fixtureFile, gateEngine } from './test-engine';
import { resetWorkspace, setHistoryWording, workspaceStore } from './workspace-store';

const model = () => workspaceStore.getState();
const fileNames = () => Object.values(model().files).map((f) => f.name);

/** Page sizes of a document, in points, rounded to one decimal. */
function sizesOf(documentId: string): [number, number][] {
  const ws = model().workspace;
  const doc = ws.documents[documentId as never];
  if (doc === undefined) throw new Error(`No document ${documentId}`);
  return doc.pages.map((page) => {
    const size = pageContentSize(ws, page);
    return [Math.round(size.width * 10) / 10, Math.round(size.height * 10) / 10];
  });
}

/** The source is usable: its bytes are kept for save and a thumbnail renders. */
async function expectUsable(id: SourceId): Promise<void> {
  const service = getEngineService();
  expect((await service.sourceBytes(id)).ok).toBe(true);
  const render = await service.renderPage({
    sourceId: id,
    index: 0,
    rotation: 0,
    bucket: 0.25,
    priority: RENDER_PRIORITY.page,
  });
  expect(render.ok).toBe(true);
}

/** Answers every password question with the next of `answers` as it arrives. */
function answerWith(answers: readonly (string | null)[]): {
  readonly asked: { fileName: string; incorrect: boolean }[];
  readonly stop: () => void;
} {
  const asked: { fileName: string; incorrect: boolean }[] = [];
  const queue = [...answers];
  const stop = passwordStore.subscribe(({ queue: pending }) => {
    const first = pending[0];
    if (first === undefined) return;
    asked.push({ fileName: first.fileName, incorrect: first.incorrect });
    answerPassword(first.id, queue.shift() ?? null);
  });
  return { asked, stop };
}

beforeAll(() => {
  bootTestEngine();
});

beforeEach(() => {
  resetWorkspace();
});

afterEach(() => {
  vi.restoreAllMocks();
  getEngineService().setPasswordPrompt(undefined);
  setHistoryWording(null);
  resetPasswords();
  resetWorkspace();
});

describe('workspace store: opening documents', () => {
  it('opens a PDF as the active document with its pages and page sizes', async () => {
    const report = await model().openFiles([await fixtureFile('mixed-sizes.pdf')]);
    expect(report.skipped).toEqual([]);
    const [opened] = report.opened;
    if (opened === undefined) throw new Error('mixed-sizes.pdf did not open');
    expect(opened.name).toBe('mixed-sizes.pdf');
    expect(model().workspace.activeDocument).toBe(opened.documentId);
    expect(model().workspace.documents[opened.documentId]?.title).toBe('mixed-sizes');
    // A4, Letter, A4 turned by /Rotate (unrotated size), A4 laid down by its MediaBox, a square.
    expect(sizesOf(opened.documentId)).toEqual([
      [595.3, 841.9],
      [612, 792],
      [595.3, 841.9],
      [841.9, 595.3],
      [200, 200],
    ]);
    expect(fileNames()).toEqual(['mixed-sizes.pdf']);
    expect(model().history.past.map((entry) => entry.label)).toEqual(['start']);
    expect(model().history.present.label).toBe('open:mixed-sizes.pdf');
  });

  it('opens a second file as a second document; either can be active or closed', async () => {
    const first = (await model().openFiles([await fixtureFile('simple-text.pdf')])).opened[0];
    const second = (await model().openFiles([await fixtureFile('page-labels.pdf')])).opened[0];
    if (first === undefined || second === undefined) throw new Error('did not open');
    expect(model().workspace.documentOrder).toEqual([first.documentId, second.documentId]);
    // The file opened last is the one shown.
    expect(model().workspace.activeDocument).toBe(second.documentId);
    expect(model().workspace.documents[first.documentId]?.pages).toHaveLength(3);
    expect(model().workspace.documents[second.documentId]?.pages).toHaveLength(8);

    // Switching is not an undo step.
    const steps = model().history.past.length;
    model().setActive(first.documentId);
    expect(model().workspace.activeDocument).toBe(first.documentId);
    expect(model().history.past).toHaveLength(steps);

    // Closing the active one leaves the other; undo brings it back.
    model().closeDocument(first.documentId);
    expect(model().workspace.documentOrder).toEqual([second.documentId]);
    expect(model().workspace.activeDocument).toBe(second.documentId);
    expect(model().undo()).toBe('close:simple-text');
    expect(model().workspace.documentOrder).toEqual([first.documentId, second.documentId]);

    model().closeDocument(second.documentId);
    model().closeDocument(first.documentId);
    expect(model().workspace.documentOrder).toEqual([]);
    expect(model().workspace.activeDocument).toBeUndefined();
  });

  it('opens several files at once in order, the first of them active', async () => {
    const report = await model().openFiles([
      await fixtureFile('simple-text.pdf', 'a.pdf'),
      await fixtureFile('simple-text.pdf', 'b.pdf'),
    ]);
    expect(report.opened.map((o) => o.name)).toEqual(['a.pdf', 'b.pdf']);
    expect(model().workspace.activeDocument).toBe(report.opened[0]?.documentId);
    expect(model().workspace.documentOrder).toHaveLength(2);
  });

  it('returns a failure code for a file that is not a PDF, and opens the rest', async () => {
    const junk = new File([new Uint8Array(4096).fill(7)], 'junk.pdf', {
      type: 'application/pdf',
    });
    const report = await model().openFiles([junk, await fixtureFile('simple-text.pdf')]);
    expect(report.opened.map((o) => o.name)).toEqual(['simple-text.pdf']);
    expect(report.skipped.map((s) => [s.name, s.error.code])).toEqual([['junk.pdf', 'corrupt']]);
    expect(fileNames()).toEqual(['simple-text.pdf']);
  });

  it('opens no document for a file without a page, and says so (DSN-157)', async () => {
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [] /Count 0 >>'];
    let pdf = '%PDF-1.7\n';
    const offsets = objects.map((body, i) => {
      const at = pdf.length;
      pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
      return `${String(at).padStart(10, '0')} 00000 n \n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 3\n0000000000 65535 f \n${offsets.join('')}`;
    pdf += `trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const empty = new File([pdf], 'empty.pdf', { type: 'application/pdf' });
    const report = await model().openFiles([empty, await fixtureFile('simple-text.pdf')]);
    expect(report.opened.map((o) => o.name)).toEqual(['simple-text.pdf']);
    expect(report.skipped.map((s) => [s.name, s.error.code])).toEqual([['empty.pdf', 'no-pages']]);
    expect(fileNames()).toEqual(['simple-text.pdf']);
    expect(model().workspace.documentOrder).toHaveLength(1);
  });

  it('asks for the password of an encrypted file through the prompt, again when wrong', async () => {
    getEngineService().setPasswordPrompt(requestPassword);
    const answers = answerWith(['wrong', 'user']);
    try {
      const report = await model().openFiles([await fixtureFile('encrypted-aes-128.pdf')]);
      expect(report.skipped).toEqual([]);
      const id = report.opened[0]?.documentId;
      expect(id === undefined ? 0 : model().workspace.documents[id]?.pages.length).toBe(3);
      expect(answers.asked).toEqual([
        { fileName: 'encrypted-aes-128.pdf', incorrect: false },
        { fileName: 'encrypted-aes-128.pdf', incorrect: true },
      ]);
      expect(passwordStore.getState().queue).toEqual([]);
    } finally {
      answers.stop();
    }
  });

  it('skips an encrypted file the person does not unlock, with a code', async () => {
    getEngineService().setPasswordPrompt(requestPassword);
    const answers = answerWith([null]);
    try {
      const report = await model().openFiles([await fixtureFile('encrypted-aes-256.pdf')]);
      expect(report.opened).toEqual([]);
      expect(report.skipped.map((s) => s.error.code)).toEqual(['password-cancelled']);
    } finally {
      answers.stop();
    }
    getEngineService().setPasswordPrompt(undefined);
    const unasked = await model().openFiles([await fixtureFile('encrypted-aes-256.pdf')]);
    expect(unasked.skipped.map((s) => s.error.code)).toEqual(['password-required']);
    expect(fileNames()).toEqual([]);
  });

  it('words its history entries as the app says', async () => {
    setHistoryWording((label) =>
      label.kind === 'open'
        ? `Open ${label.names.join(', ')}`
        : label.kind === 'start'
          ? 'Start'
          : label.kind,
    );
    resetWorkspace();
    await model().openFiles([await fixtureFile('simple-text.pdf')]);
    expect(model().history.past.map((e) => e.label)).toEqual(['Start']);
    expect(model().history.present.label).toBe('Open simple-text.pdf');
  });

  it('rotates, undoes and redoes pages of the active document', async () => {
    await model().openFiles([await fixtureFile('simple-text.pdf')]);
    const doc = getActiveDocument(model().workspace);
    const pageId = doc?.pages[0]?.id;
    if (pageId === undefined) throw new Error('no page');
    expect(model().rotatePages([pageId], 90)).toEqual({ ok: true });
    expect(getActiveDocument(model().workspace)?.pages[0]?.rotation).toBe(90);
    expect(model().undo()).toBe('rotate:1');
    expect(getActiveDocument(model().workspace)?.pages[0]?.rotation).toBe(0);
    expect(model().redo()).toBe('rotate:1');
    expect(getActiveDocument(model().workspace)?.pages[0]?.rotation).toBe(90);
  });
});

describe('workspace store: an opening given up', () => {
  it('adds nothing, asks for no password and lets the engine document go', async () => {
    const service = getEngineService();
    const asked = vi.fn(() => Promise.resolve('user'));
    service.setPasswordPrompt(asked);
    const closed: SourceId[] = [];
    const off = service.onSourceClosed((id) => closed.push(id));
    try {
      const before = model().workspace;
      const given = new AbortController();
      const opening = model().openFiles(
        [await fixtureFile('simple-text.pdf'), await fixtureFile('encrypted-aes-256.pdf')],
        { signal: given.signal },
      );
      given.abort();
      const report = await opening;
      expect(report.opened).toEqual([]);
      expect(report.skipped.map(({ error }) => error.code)).toEqual(['aborted', 'aborted']);
      expect(asked).not.toHaveBeenCalled();
      expect(model().workspace).toBe(before);
      expect(model().opening).toBe(0);
      await vi.waitFor(() => expect(closed).toHaveLength(1));
    } finally {
      off();
      service.setPasswordPrompt(undefined);
    }
  });
});

describe('workspace store: an opening given up as its file is ready', () => {
  it('adds nothing', async () => {
    const before = model().workspace;
    const given = new AbortController();
    const report = await model().openFiles([await fixtureFile('simple-text.pdf')], {
      signal: given.signal,
      ready: () => {
        given.abort();
        return Promise.resolve();
      },
    });
    expect(report.opened).toEqual([]);
    expect(report.skipped.map(({ error }) => error.code)).toEqual(['aborted']);
    expect(model().workspace).toBe(before);
    expect(model().files).toEqual({});
  });
});

describe("the viewer's document reader", () => {
  it('reads the active document, its page sizes and its CropBoxes', async () => {
    const reader = workspaceDocumentReader();
    expect(reader.activeDocument()).toBeUndefined();
    await model().openFiles([await fixtureFile('cropbox.pdf')]);
    const doc = reader.activeDocument();
    expect(doc).toBe(getActiveDocument(model().workspace));
    const page = doc?.pages[0];
    if (page?.ref.kind !== 'source') throw new Error('no page');
    const size = reader.pageContentSize(page);
    const crop = reader.sourceCropBox(page.ref.source, page.ref.index);
    expect(crop).toBeDefined();
    // The page's size is its CropBox's.
    expect([size.width, size.height]).toEqual([crop?.width, crop?.height]);
  });
});

describe('password queue', () => {
  it('puts a retry after a wrong password first, so the person stays on the same file', async () => {
    const a = requestPassword({ fileName: 'a.pdf', incorrect: false });
    const b = requestPassword({ fileName: 'b.pdf', incorrect: false });
    const retry = requestPassword({ fileName: 'c.pdf', incorrect: true });
    expect(passwordStore.getState().queue.map((r) => r.fileName)).toEqual([
      'c.pdf',
      'a.pdf',
      'b.pdf',
    ]);
    for (const request of passwordStore.getState().queue) answerPassword(request.id, 'pw');
    expect(await Promise.all([a, b, retry])).toEqual(['pw', 'pw', 'pw']);
    expect(passwordStore.getState().queue).toEqual([]);
  });

  it('skips every pending question on reset', async () => {
    const a = requestPassword({ fileName: 'a.pdf', incorrect: false });
    const b = requestPassword({ fileName: 'b.pdf', incorrect: true });
    resetPasswords();
    expect(passwordStore.getState().queue).toEqual([]);
    expect(await Promise.all([a, b])).toEqual([null, null]);
  });
});

describe('workspace store: protection of work in progress', () => {
  it('an operation that finishes first never releases PDFs another operation is opening', async () => {
    const engine = gateEngine(['a.pdf', 'b.pdf']);
    // Two PDFs dropped at once start opening …
    const opening = model().openFiles([
      await fixtureFile('simple-text.pdf', 'a.pdf'),
      await fixtureFile('outline-named-dests.pdf', 'b.pdf'),
    ]);
    // … another operation starts meanwhile (a question keeps its prelude running) …
    const answered = deferred();
    const composing = model().applyComposed(
      async () => {
        await answered.promise;
        return 'blank';
      },
      (ws, ids, title) => newEmptyDocument(ws, ids, { title }).workspace,
      'New blank document',
    );
    // … a.pdf finishes opening (registered, not committed yet: b.pdf is still opening) …
    engine.release('a.pdf');
    await vi.waitFor(
      () => {
        expect(fileNames()).toContain('a.pdf');
      },
      { timeout: 10_000 },
    );
    // … and the other operation commits first.
    answered.resolve();
    expect(await composing).toEqual({ ok: true });
    expect(engine.closed).toEqual([]);
    expect(fileNames()).toContain('a.pdf');

    engine.release('b.pdf');
    const report = await opening;
    expect(report.opened.map((o) => o.name)).toEqual(['a.pdf', 'b.pdf']);
    expect(report.skipped).toEqual([]);
    expect(engine.closed).toEqual([]);
    const sources = Object.keys(model().workspace.sources) as SourceId[];
    expect(sources).toHaveLength(2);
    for (const id of sources) await expectUsable(id);
  });

  it('PDFs opened by one operation stay open while another one commits and collects', async () => {
    const engine = gateEngine(['late.pdf']);
    const report = await model().openFiles([await fixtureFile('simple-text.pdf', 'first.pdf')]);
    const firstId = report.opened[0]?.documentId;
    const first = firstId === undefined ? undefined : model().workspace.documents[firstId];
    const pageId = first?.pages[0]?.id;
    if (pageId === undefined) throw new Error('first.pdf did not open');

    let loadedId: SourceId | undefined;
    const answered = deferred();
    const composed = model().applyComposed(
      async (lease) => {
        const { loaded } = await model().loadSources(
          [await fixtureFile('outline-named-dests.pdf', 'late.pdf')],
          lease,
        );
        loadedId = loaded[0]?.source.id;
        await answered.promise;
        return loaded[0]?.source;
      },
      (ws) => ws, // commits nothing: the source must still be released afterwards
      'Nothing',
    );
    const id = await engine.opened('late.pdf');
    // Other commits run garbage collection while late.pdf is loading.
    expect(model().rotatePages([pageId], 90)).toEqual({ ok: true });
    engine.release('late.pdf');
    await vi.waitFor(() => {
      expect(loadedId).toBe(id);
    });
    expect(model().rotatePages([pageId], 90)).toEqual({ ok: true });
    expect(engine.closed).not.toContain(id);
    expect(fileNames()).toContain('late.pdf');
    answered.resolve();
    // The owner gave up (nothing committed): now, and only now, the source is closed.
    expect(await composed).toEqual({ ok: false, code: 'no-change' });
    expect(engine.closed).toEqual([id]);
    expect(fileNames()).toEqual(['first.pdf']);
  });

  it('closing a document parks its source and undo opens it again', async () => {
    const engine = gateEngine([]);
    const report = await model().openFiles([await fixtureFile('simple-text.pdf', 'gone.pdf')]);
    const docId = report.opened[0]?.documentId;
    if (docId === undefined) throw new Error('gone.pdf did not open');
    const id = Object.keys(model().workspace.sources)[0] as SourceId;
    await expectUsable(id);
    const service = getEngineService();
    const park = vi.spyOn(service, 'park');
    model().closeDocument(docId);
    await vi.waitFor(() => {
      expect(park).toHaveBeenCalledWith(id);
    });
    await vi.waitFor(() => {
      expect(service.isParked(id)).toBe(true);
    });
    // Parked, not closed: the store did not ask the engine to close it for good.
    expect(engine.closed).toEqual([]);
    // Undo brings the document back and the source renders again.
    model().undo();
    expect(Object.keys(model().workspace.documents)).toContain(docId);
    await expectUsable(id);
    expect(service.isParked(id)).toBe(false);
  });

  it('tries a reopen again after one that threw', async () => {
    const report = await model().openFiles([await fixtureFile('simple-text.pdf')]);
    const pageId = getActiveDocument(model().workspace)?.pages[0]?.id;
    if (report.opened.length !== 1 || pageId === undefined) throw new Error('did not open');
    const service = getEngineService();
    // As if the source were parked and its reopen failed in the worker, once.
    vi.spyOn(service, 'isParked').mockReturnValue(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ensureOpen = vi
      .spyOn(service, 'ensureOpen')
      .mockRejectedValueOnce(new Error('worker gone'))
      .mockResolvedValue({ ok: true, value: undefined });
    expect(model().rotatePages([pageId], 90)).toEqual({ ok: true });
    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalled();
    });
    await Promise.resolve();
    expect(model().rotatePages([pageId], 90)).toEqual({ ok: true });
    expect(ensureOpen).toHaveBeenCalledTimes(2);
  });
});
