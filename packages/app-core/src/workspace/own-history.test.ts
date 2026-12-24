/**
 * Undo kept per document (DSN-137), against the real store and engine: each document's steps are
 * its own whatever happened to the others meanwhile, in both directions; nothing takes the
 * document itself back; the joined line a session keeps comes apart again; the many documents
 * that are open but not looked at are parked, and open again when they are shown.
 */
import {
  checkWorkspaceInvariants,
  type DocumentId,
  duplicatePages,
  type EngineEdit,
  type History,
  newEmptyDocument,
  type PageId,
  rotatePages,
  type SourceId,
} from '@pdf-editor/document-model';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { getEngineService } from '../engine';
import { extractPages, insertBlankPage, insertPdfPages } from '../pages/operations';
import { joinHistory, NO_ASIDE, ownHistory } from './own-history';
import { bootTestEngine, fixtureFile } from './test-engine';
import { documentSources, resetWorkspace, workspaceStore } from './workspace-store';

const model = () => workspaceStore.getState();
const doc = (id: DocumentId) => {
  const found = model().workspace.documents[id];
  if (found === undefined) throw new Error(`No document ${id}`);
  return found;
};
const turned = (id: DocumentId) => doc(id).pages.map((page) => page.rotation);

async function open(...names: string[]): Promise<DocumentId[]> {
  const files = await Promise.all(names.map((name) => fixtureFile('simple-text.pdf', name)));
  return (await model().openFiles(files)).opened.map((o) => o.documentId);
}

/** Turns page `index` of `id`, one step of its own. */
function turn(id: DocumentId, index: number): void {
  const page = doc(id).pages[index]?.id;
  if (page === undefined) throw new Error('no page');
  model().applyOperation((ws) => rotatePages(ws, [page], 90), `turn ${index}`);
}

let edits = 0;
/** A content edit recorded on `id`'s source, as the edit runner commits one. */
function edit(id: DocumentId): string {
  const source = documentSources(doc(id))[0] as SourceId;
  const made = {
    id: `edit-${(edits += 1)}`,
    source,
    pageIndex: 0,
    kind: 'annotation.create',
    payload: {},
  } as unknown as EngineEdit;
  model().applyEngineEdit(made, 'mark');
  return made.id;
}
const editsOf = (id: DocumentId) => {
  const sources = documentSources(doc(id));
  return model()
    .workspace.engineEdits.filter((e) => sources.includes(e.source))
    .map((e) => e.id);
};

function sound(history: History): void {
  for (const entry of [...history.past, history.present, ...history.future]) {
    expect(checkWorkspaceInvariants(entry.workspace)).toEqual([]);
  }
}

beforeAll(() => bootTestEngine());
beforeEach(() => resetWorkspace());
afterEach(() => resetWorkspace());

describe('undo with several documents', () => {
  it('takes back only the shown document’s own steps, never another’s and never the opening', async () => {
    const [a, b] = (await open('a.pdf', 'b.pdf')) as [DocumentId, DocumentId];
    model().focusDocument(a);
    turn(a, 0);
    const first = edit(a);
    model().focusDocument(b);
    turn(b, 1);
    const second = edit(b);
    model().focusDocument(a);
    sound(model().history);

    // b was changed last, but a is shown: its mark goes, then its turn, then nothing.
    expect(model().undo()).toBe('mark');
    expect(editsOf(a)).toEqual([]);
    expect(editsOf(b)).toEqual([second]);
    expect(model().undo()).toBe('turn 0');
    expect(turned(a)).toEqual([0, 0, 0]);
    expect(model().undo()).toBeUndefined();
    expect(turned(b)).toEqual([0, 90, 0]);
    expect(model().workspace.documentOrder).toEqual([a, b]);

    // Left half undone, it is found half undone: redo is its own too.
    expect(model().redo()).toBe('turn 0');
    model().focusDocument(b);
    expect(model().redo()).toBeUndefined();
    expect(model().undo()).toBe('mark');
    model().focusDocument(a);
    sound(model().history);
    expect(model().redo()).toBe('mark');
    expect(editsOf(a)).toEqual([first]);
    expect(editsOf(b)).toEqual([]);
  });

  it('with none shown everything stays open, and what happens there costs no one a step', async () => {
    const [a] = (await open('a.pdf')) as [DocumentId];
    model().focusDocument(a);
    turn(a, 0);
    turn(a, 1);
    model().undo();
    const pages = doc(a);
    model().focusDocument(null);
    expect(model().workspace.activeDocument).toBeUndefined();
    expect(model().workspace.documents[a]).toBe(pages);
    expect(model().undo()).toBeUndefined();

    // Another file opened and closed from the opening screen: a's undo and redo are all there.
    const [b] = (await open('b.pdf')) as [DocumentId];
    model().focusDocument(b);
    model().focusDocument(null);
    model().closeDocument(b);
    model().focusDocument(a);
    expect(model().redo()).toBe('turn 1');
    expect(model().undo()).toBe('turn 1');
    expect(model().undo()).toBe('turn 0');
    expect(model().undo()).toBeUndefined();
  });

  it('a closed document’s steps go, and its bytes with them', async () => {
    const [a, b] = (await open('a.pdf', 'b.pdf')) as [DocumentId, DocumentId];
    const source = documentSources(doc(b))[0] as SourceId;
    model().focusDocument(b);
    turn(b, 0);
    model().focusDocument(null);
    model().closeDocument(b);
    model().focusDocument(a);
    expect(model().aside).toEqual({ past: [], future: [] });
    expect(model().files[source]).toBeUndefined();
    expect((await getEngineService().sourceBytes(source)).ok).toBe(false);
  });

  it('comes apart again from the one line a session keeps, the shown document’s steps on top', async () => {
    const [a, b] = (await open('a.pdf', 'b.pdf')) as [DocumentId, DocumentId];
    model().focusDocument(a);
    turn(a, 0);
    turn(a, 1);
    model().focusDocument(b);
    turn(b, 2);
    model().undo();
    const line = joinHistory(model().history, model().aside, 20);
    sound(line);
    expect(line.past).toHaveLength(2);
    expect(line.future).toHaveLength(1);
    expect(line.present.workspace).toBe(model().workspace);
    // Short of room, the oldest of the others go first.
    expect(joinHistory(model().history, model().aside, 1).past).toHaveLength(1);

    const again = ownHistory(line, NO_ASIDE, a);
    sound(again.history);
    expect(again.history.past).toHaveLength(2);
    expect([...again.history.past.slice(1), again.history.present].map((e) => e.label)).toEqual([
      'turn 0',
      'turn 1',
    ]);
    expect(again.history.past[0]?.workspace.documents[a]?.pages.map((p) => p.rotation)).toEqual([
      0, 0, 0,
    ]);
    expect(again.aside.future).toHaveLength(1);
  });
});

/** The pages of another file put before `id`'s first one, as Insert from file does. */
async function insert(id: DocumentId): Promise<SourceId> {
  const at = { document: id, index: 0 };
  const done = await insertPdfPages([await fixtureFile('simple-text.pdf', 'in.pdf')], at);
  if (!done.ok) throw new Error(done.code);
  return documentSources(doc(id))[0] as SourceId;
}

describe('what a document’s steps hold on to', () => {
  it('a document closed with undone steps takes them along', async () => {
    const [a, b] = (await open('a.pdf', 'b.pdf')) as [DocumentId, DocumentId];
    model().focusDocument(a);
    turn(a, 0);
    model().undo();
    model().focusDocument(null);
    model().closeDocument(a);
    expect(model().aside).toEqual(NO_ASIDE);
    const kept = joinHistory(model().history, model().aside, 20);
    sound(kept);
    expect(kept.present.workspace.documentOrder).toEqual([b]);
  });

  it('an undone step is there again after another file was opened beside it', async () => {
    const [a] = (await open('a.pdf')) as [DocumentId];
    model().focusDocument(a);
    turn(a, 0);
    model().undo();
    const [b] = (await open('b.pdf')) as [DocumentId];
    model().focusDocument(b);
    expect(model().redo()).toBeUndefined();
    model().focusDocument(a);
    expect(model().redo()).toBe('turn 0');
    sound(model().history);
  });

  it('the marks of an inserted page are its document’s, undone, deleted or not', async () => {
    const [a] = (await open('a.pdf')) as [DocumentId];
    model().focusDocument(a);
    await insert(a);
    const made = edit(a);
    model().undo();
    model().undo();
    model().focusDocument(null);
    model().focusDocument(a);
    model().redo();
    expect(model().redo()).toBe('mark');
    expect(editsOf(a)).toEqual([made]);

    model().deletePages([doc(a).pages[0]?.id as PageId]);
    model().focusDocument(null);
    model().focusDocument(a);
    expect(model().undo()).toBe('delete:1');
    expect(editsOf(a)).toEqual([made]);
    expect(model().undo()).toBe('mark');
    expect(editsOf(a)).toEqual([]);
    sound(model().history);
  });

  it.each(['a page of the file', 'a blank page'])(
    'an undone Extract of %s can be done again after the opening screen',
    async (what) => {
      const [a] = (await open('a.pdf')) as [DocumentId];
      model().focusDocument(a);
      if (what === 'a blank page') await insertBlankPage({ document: a, index: 0 });
      const page = doc(a).pages[0]?.id as PageId;
      expect(extractPages([page], { title: 'part', keep: true }).ok).toBe(true);
      model().undo();
      expect(model().workspace.activeDocument).toBe(a);
      model().focusDocument(null);
      model().focusDocument(a);
      expect(model().redo()).toBe('extract:1');
      const part = model().workspace.documentOrder.find((id) => id !== a);
      expect(model().workspace.activeDocument).toBe(part);
      // Done, it is no step of the document it was taken from: Undo there never closes the other.
      model().focusDocument(a);
      if (what === 'a blank page') expect(model().undo()).toBe('insert-blank:1');
      expect(model().undo()).toBeUndefined();
      expect(doc(part as DocumentId).pages).toHaveLength(1);
    },
  );

  it('documents that share a source, in a session kept before extracts had their own', async () => {
    const [a] = (await open('a.pdf')) as [DocumentId];
    model().focusDocument(a);
    let part = '' as DocumentId;
    model().applyOperation((ws, ids) => {
      const made = newEmptyDocument(ws, ids, { title: 'part' });
      part = made.documentId;
      const pages = [doc(a).pages[0]?.id as PageId];
      return duplicatePages(made.workspace, pages, ids, { target: { document: part, index: 0 } });
    }, 'part');
    // Undone, it is found again from the document whose source it shows.
    model().undo();
    model().focusDocument(null);
    model().focusDocument(a);
    expect(model().redo()).toBe('part');
    // A mark of the first is on both, and Undo in the other never takes it back.
    model().focusDocument(a);
    const made = edit(a);
    model().focusDocument(part);
    expect(editsOf(part)).toEqual([made]);
    expect(model().undo()).toBeUndefined();
  });
});

describe('many open documents', () => {
  it('keeps the engine’s copy of the few shown last; the others open again when shown', async () => {
    const ids = await open('1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf');
    const source = (id: DocumentId) => documentSources(doc(id))[0] as SourceId;
    for (const id of ids) model().focusDocument(id);
    const engine = getEngineService();
    expect(model().workspace.documentOrder).toEqual([...ids].reverse());
    await expect
      .poll(() => ids.map((id) => engine.isParked(source(id))))
      .toEqual([true, true, false, false, false]);
    const first = ids[0] as DocumentId;
    model().focusDocument(first);
    expect((await engine.ensureOpen(source(first))).ok).toBe(true);
    await expect.poll(() => engine.isParked(source(ids[2] as DocumentId))).toBe(true);
    // One with changes in the engine stays open: parking it would mean giving it them again.
    edit(first);
    for (const id of ids.slice(1)) model().focusDocument(id);
    await expect.poll(() => engine.isParked(source(ids[1] as DocumentId))).toBe(true);
    expect(engine.isParked(source(first))).toBe(false);
  });
});
