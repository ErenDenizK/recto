/**
 * A copy of a page is a page of its own (DSN-168), against the real engine: it has the marks the
 * page had, under names of their own, and from there on neither shows what is done to the other;
 * saved, brought back after a reload, copied again and undone.
 */
import type { DocumentId, PageId } from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createAnnotations, updateAnnotations } from '../annotations/actions';
import type { PageTarget } from '../annotations/annotation-store';
import { readAnnotations, resetEditRunner, whenIdle } from '../annotations/edit-runner';
import { getEngineService, type RendererLike } from '../engine';
import { saveLosses } from '../save/export';
import { rememberDocumentHandle, resetSave, saveDocument } from '../save/save';
import { resetSavedMarks } from '../save/saved-marks';
import { bootSaveTestEngine } from '../save/test-engine';
import { openSession } from '../session/session';
import { openSessionStorage } from '../session/storage';
import { resetWorkspace, workspaceStore } from '../workspace';
import { fixtureFile } from '../workspace/test-engine';
import { originalOf } from './copied-from';
import { deletePages, duplicatePagesInPlace, extractPages, insertBlankPage } from './operations';
import { resetPageSelection } from './selection';

const model = () => workspaceStore.getState();
const pagesOf = (doc: DocumentId) => model().workspace.documents[doc]?.pages ?? [];

async function openFixture(name: string): Promise<DocumentId> {
  const { opened } = await model().openFiles([await fixtureFile(name)]);
  if (!opened[0]) throw new Error(`${name} did not open`);
  return opened[0].documentId;
}

/** Page `at` (0-based) of `doc`, for the mark actions. */
function target(doc: DocumentId, at: number): PageTarget {
  const page = pagesOf(doc)[at];
  if (page?.ref.kind !== 'source') throw new Error('not a page of a file');
  return {
    source: page.ref.source,
    pageIndex: page.ref.index,
    pageId: page.id,
    position: at + 1,
  };
}

/** Puts a note that says `contents` on page `at`. */
async function note(doc: DocumentId, at: number, contents: string): Promise<void> {
  const to = target(doc, at);
  await createAnnotations(to, [
    {
      kind: 'text',
      pageIndex: to.pageIndex,
      rect: { x: 40, y: 60, width: 20, height: 20 },
      contents,
      color: '#FFCC00',
      opacity: 1,
      icon: 'Comment',
    },
  ]);
}

const marksOn = (doc: DocumentId, at: number) => {
  const { source, pageIndex } = target(doc, at);
  return readAnnotations(source, pageIndex);
};

/** What the notes on each page say, as the engine has them once it is in step. */
async function notes(doc: DocumentId): Promise<string[]> {
  await whenIdle();
  const pages = await Promise.all(pagesOf(doc).map((_, at) => marksOn(doc, at)));
  return pages.map((marks) => marks.map((m) => m.contents).join('+'));
}

async function duplicate(...pages: (PageId | undefined)[]): Promise<readonly PageId[]> {
  const result = await duplicatePagesInPlace(pages.filter((id) => id !== undefined));
  if (!result.ok) throw new Error(result.code);
  return result.pages;
}

/** Saves `doc` and opens what was written as the only document. */
async function savedAndOpened(doc: DocumentId): Promise<DocumentId> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  rememberDocumentHandle(doc, {
    kind: 'file',
    name: 'saved.pdf',
    getFile: () => Promise.resolve(new File(parts, 'saved.pdf', { type: 'application/pdf' })),
    createWritable: () => {
      parts.length = 0;
      return Promise.resolve({
        write: (data: BufferSource) => {
          parts.push(new Uint8Array(data as ArrayBuffer).slice());
          return Promise.resolve();
        },
        close: () => Promise.resolve(),
        abort: () => Promise.resolve(),
      });
    },
    queryPermission: () => Promise.resolve('granted' as const),
    requestPermission: () => Promise.resolve('granted' as const),
  });
  const options = { confirmReplace: () => Promise.resolve(true), pickerDescription: 'PDF' };
  expect(await saveDocument(doc, options, {})).toMatchObject({ kind: 'saved' });
  await reset();
  const { opened } = await model().openFiles([
    new File(parts, 'saved.pdf', { type: 'application/pdf' }),
  ]);
  if (!opened[0]) throw new Error('the saved file did not open');
  return opened[0].documentId;
}

async function reset(): Promise<void> {
  await whenIdle();
  resetWorkspace();
  resetEditRunner();
  resetPageSelection();
  resetSavedMarks();
  resetSave();
}

beforeAll(() => {
  bootSaveTestEngine();
});
beforeEach(reset);
afterEach(async () => {
  vi.restoreAllMocks();
  getEngineService().setPasswordPrompt(undefined);
  await reset();
});

describe('a copy is a page of its own', { timeout: 40_000 }, () => {
  it('has the marks made so far; later ones stay where they are made, in the saved file too', async () => {
    const doc = await openFixture('simple-text.pdf');
    await note(doc, 0, 'before');
    const [first] = pagesOf(doc);
    const [copy] = await duplicate(first?.id);
    expect(pagesOf(doc)[1]?.id).toBe(copy);
    expect(await notes(doc)).toEqual(['before', 'before', '', '']);
    // One annotation's name in a document (/NM) is no other's.
    const [[was], [now]] = [await marksOn(doc, 0), await marksOn(doc, 1)];
    expect(now?.id).not.toBe(was?.id);

    await note(doc, 0, 'on the page');
    await note(doc, 1, 'on the copy');
    await updateAnnotations(
      target(doc, 1),
      [now?.id ?? ''],
      (mark) => ({ ...mark, contents: 'changed' }),
      { action: 'text' },
    );
    const after = ['before+on the page', 'changed+on the copy', '', ''];
    expect(await notes(doc)).toEqual(after);
    expect(await notes(await savedAndOpened(doc))).toEqual(after);
  });

  it('takes the comment windows of its marks with it: a copy of a copy, a saved file, save', async () => {
    const doc = await openFixture('simple-text.pdf');
    for (const words of ['one', 'two', 'three']) await note(doc, 0, words);
    await duplicate(pagesOf(doc)[0]?.id);
    await duplicate(pagesOf(doc)[1]?.id);
    const three = 'one+two+three';
    const again = await savedAndOpened(doc);
    expect(await notes(again)).toEqual([three, three, three, '', '']);

    await duplicate(pagesOf(again)[0]?.id);
    await note(again, 1, 'four');
    const last = [three, `${three}+four`, three, three, '', ''];
    expect(await notes(await savedAndOpened(again))).toEqual(last);
  });

  it('is one step to undo and redo, whatever was marked since', async () => {
    const doc = await openFixture('simple-text.pdf');
    await note(doc, 0, 'before');
    const before = model().workspace;
    await duplicate(pagesOf(doc)[0]?.id);
    const after = model().workspace;
    await note(doc, 1, 'on the copy');
    model().undo();
    expect(model().workspace).toBe(after);
    model().undo();
    expect(model().workspace).toBe(before);
    expect(await notes(doc)).toEqual(['before', '', '']);
    model().redo();
    model().redo();
    expect(await notes(doc)).toEqual(['before', 'before+on the copy', '', '']);
  });

  it('several pages at once, a copy of a copy, a blank page and one of another file', async () => {
    const doc = await openFixture('simple-text.pdf');
    await insertBlankPage({ document: doc, index: 1 });
    await note(doc, 0, 'one');
    await note(doc, 1, 'blank');
    const past = model().history.past.length;
    const [first, blank] = pagesOf(doc);
    await duplicate(first?.id, blank?.id, pagesOf(doc)[3]?.id);
    expect(model().history.past.length).toBe(past + 1);
    expect(await notes(doc)).toEqual(['one', 'one', 'blank', 'blank', '', '', '']);

    await note(doc, 1, 'two');
    const [again] = await duplicate(pagesOf(doc)[1]?.id);
    expect(pagesOf(doc)[2]?.id).toBe(again);
    await note(doc, 2, 'three');
    const now = ['one', 'one+two', 'one+two+three', 'blank', 'blank', '', '', ''];
    expect(await notes(doc)).toEqual(now);
    // No two pages of the document are one page of a file, and each knows where it began.
    const refs = pagesOf(doc).flatMap(({ ref }) => (ref.kind === 'source' ? [ref] : []));
    expect(new Set(refs.map((r) => `${r.source}:${String(r.index)}`)).size).toBe(8);
    const ref = refs[2];
    expect(ref && originalOf(ref)).toEqual(refs[0]);
    expect(await notes(await savedAndOpened(doc))).toEqual(now);
  });

  it('comes back after a reload with its marks, its undo steps and nothing shared', async () => {
    const name = `copies-${String(Date.now())}`;
    const session = async () => {
      const opened = await openSessionStorage({ name });
      if (!opened.ok) throw new Error(opened.reason);
      return openSession({ storage: opened.storage, debounceMs: 0, maxWaitMs: 0 });
    };
    const first = await session();
    const doc = await openFixture('simple-text.pdf');
    await note(doc, 0, 'before');
    await duplicate(pagesOf(doc)[0]?.id);
    await note(doc, 1, 'on the copy');
    await first.flush();
    await first.stop();
    await reset();
    const second = await session();
    try {
      expect(await second.restore(first.tabId)).toMatchObject({ ok: true, replayFailed: [] });
      expect(await notes(doc)).toEqual(['before', 'before+on the copy', '', '']);
      await note(doc, 0, 'later');
      expect(await notes(doc)).toEqual(['before+later', 'before+on the copy', '', '']);
      model().undo();
      model().undo();
      model().undo();
      expect(await notes(doc)).toEqual(['before', '', '']);
    } finally {
      await second.stop();
      indexedDB.deleteDatabase(name);
    }
  });

  it('of a file with a password shows and saves, and the saved file asks for it (PF-51)', async () => {
    getEngineService().setPasswordPrompt(() => Promise.resolve('user'));
    const doc = await openFixture('encrypted-aes-256.pdf');
    const count = pagesOf(doc).length;
    await note(doc, 0, 'before');
    await duplicate(pagesOf(doc)[0]?.id);
    expect(saveLosses(doc).password).toBe(false);
    // The one the file was not opened with opens the saved file as well.
    const asked = vi.fn(() => Promise.resolve('owner'));
    getEngineService().setPasswordPrompt(asked);
    const rest = Array.from({ length: count - 1 }, () => '');
    expect(await notes(await savedAndOpened(doc))).toEqual(['before', 'before', ...rest]);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('is not made when Undo is pressed first: that takes the last step back, and Redo brings it', async () => {
    const doc = await openFixture('simple-text.pdf');
    await note(doc, 0, 'keep');
    await note(doc, 0, 'last');
    const making = duplicatePagesInPlace([pagesOf(doc)[0]!.id]);
    model().undo();
    expect(await making).toEqual({ ok: false, code: 'no-change' });
    expect(await notes(doc)).toEqual(['keep', '', '']);
    // The small file made for it is let go.
    expect(Object.keys(model().files)).toHaveLength(1);
    model().redo();
    expect(await notes(doc)).toEqual(['keep+last', '', '']);
  });

  it('loses no mark made while the copy is opened', async () => {
    const doc = await openFixture('simple-text.pdf');
    const { loadSources } = model();
    let marking: Promise<void> | undefined;
    // The mark begins as the small file is opened, and is still being made when that is done.
    workspaceStore.setState({
      loadSources: async (...args) => {
        marking = note(doc, 0, 'meanwhile');
        return loadSources(...args);
      },
    });
    const editor = await getEngineService().editor();
    const create = editor.createAnnotation.bind(editor);
    let copied = false;
    vi.spyOn(editor, 'createAnnotation').mockImplementation(async (...args) => {
      const made = await create(...args);
      await vi.waitFor(() => {
        if (!copied) throw new Error('not copied yet');
      });
      return made;
    });
    try {
      const [copy] = await duplicate(pagesOf(doc)[0]?.id);
      copied = true;
      await marking;
      expect(await notes(doc)).toEqual(['meanwhile', '', '', '']);
      expect(pagesOf(doc)[1]?.id).toBe(copy);
    } finally {
      workspaceStore.setState({ loadSources });
    }
  });

  it('is made of a page just extracted, whose file waits closed until it is shown', async () => {
    const doc = await openFixture('simple-text.pdf');
    await note(doc, 0, 'before');
    const extracted = extractPages([pagesOf(doc)[0]!.id], { title: 'part', keep: true });
    if (!extracted.ok) throw new Error(extracted.code);
    const [page] = pagesOf(extracted.documentId);
    await duplicate(page?.id);
    expect(await notes(extracted.documentId)).toEqual(['before', 'before']);
  });

  it('is not made of a page deleted while it was being copied, nor when the engine cannot', async () => {
    const doc = await openFixture('simple-text.pdf');
    const [first, second] = pagesOf(doc);
    const making = duplicatePagesInPlace([first!.id, second!.id]);
    deletePages([first!.id]);
    expect(await making).toMatchObject({ ok: true, pages: [pagesOf(doc)[1]?.id] });
    expect(pagesOf(doc)).toHaveLength(3);
    // Nor is its file kept: here the only page of a second one.
    const files = Object.keys(model().files).length;
    await insertBlankPage({ document: doc, index: 0 });
    const [blank, page] = pagesOf(doc);
    const both = duplicatePagesInPlace([blank!.id, page!.id]);
    deletePages([blank!.id]);
    expect(await both).toMatchObject({ ok: true });
    expect(Object.keys(model().files)).toHaveLength(files + 2);
    model().undo();

    const engine = getEngineService() as unknown as { engine: () => Promise<RendererLike> };
    const real = await engine.engine();
    vi.spyOn(engine, 'engine').mockResolvedValue(
      new Proxy(real, {
        get: (on, key) =>
          key === 'copyPages'
            ? () => Promise.reject(new Error('no room'))
            : (Reflect.get(on, key) as unknown),
      }),
    );
    const past = model().history.past.length;
    const pages = pagesOf(doc);
    expect(await duplicatePagesInPlace([second!.id])).toEqual({ ok: false, code: 'none-opened' });
    expect(model().history.past.length).toBe(past);
    expect(pagesOf(doc)).toBe(pages);
  });
});
