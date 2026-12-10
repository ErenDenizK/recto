/**
 * The saved mark (ADR-0032 §5.2): a pristine document is in its file, a change takes it out, a
 * verified save puts it back, undo and redo move the answer with the history, a document that
 * appears changed has no mark, and only the document that is a file has an origin.
 */
import {
  addSource,
  closeDocument,
  createSequentialIdGenerator,
  createWorkspace,
  type DocumentId,
  type EngineEdit,
  mergeDocuments,
  type PageId,
  renameDocument,
  rotatePages,
  setMetadata,
  type SourceId,
  splitDocument,
  type Workspace,
} from '@pdf-editor/document-model';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  adoptFileFacts,
  asOpenedSource,
  editSignature,
  fileFactsOf,
  isInFile,
  markSaved,
  matchesMark,
  observeDocuments,
  originOf,
  resetSavedMarks,
  savedStore,
} from './saved-marks';

const ids = createSequentialIdGenerator('saved');

function withSource(ws: Workspace, name: string, pageCount = 2): Workspace {
  return addSource(
    ws,
    {
      name,
      byteLength: 4,
      pageCount,
      pages: Array.from({ length: pageCount }, () => ({
        size: { width: 612, height: 792 },
        rotation: 0,
      })),
      fingerprint: name,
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

function only(ws: Workspace): DocumentId {
  const id = ws.documentOrder[ws.documentOrder.length - 1];
  if (id === undefined) throw new Error('no document');
  return id;
}

function firstPage(ws: Workspace, id: DocumentId): PageId {
  const page = ws.documents[id]?.pages[0]?.id;
  if (page === undefined) throw new Error('no page');
  return page;
}

function annotationEdit(ws: Workspace, id: DocumentId, editId: string): Workspace {
  const page = ws.documents[id]?.pages[0];
  if (page?.ref.kind !== 'source') throw new Error('no source page');
  const edit: EngineEdit = {
    id: editId,
    source: page.ref.source,
    pageIndex: 0,
    kind: 'annotation.create',
    payload: {},
  };
  return { ...ws, engineEdits: [...ws.engineEdits, edit] };
}

describe('saved mark', () => {
  beforeEach(() => resetSavedMarks());

  it('a document opened as its file is in its file; a change takes it out', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    expect(isInFile(opened, id)).toBe(true);
    expect(savedStore.getState().marks[id]?.handleKept).toBe(false);
    expect(savedStore.getState().marks[id]?.entryAt).toBe(1);

    const rotated = rotatePages(opened, [firstPage(opened, id)], 90);
    expect(isInFile(rotated, id)).toBe(false);
    // Undo returns the same document object: in the file again, with no bookkeeping.
    expect(isInFile(opened, id)).toBe(true);
  });

  it('a rename changes no byte Save writes: still in the file', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    expect(isInFile(renameDocument(opened, id, 'Quarterly report'), id)).toBe(true);
  });

  it('engine edits (annotations) count as changes to the document', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    const annotated = annotationEdit(opened, id, 'e1');
    const doc = annotated.documents[id];
    if (doc === undefined) throw new Error('no document');
    expect(editSignature(annotated, doc)).toBe('e1');
    expect(isInFile(annotated, id)).toBe(false);
  });

  it('a verified save puts the present state in the file; undo past it shows the change', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    const rotated = rotatePages(opened, [firstPage(opened, id)], 90);
    markSaved(id, { handleKept: true }, { workspace: rotated, entryAt: 2 });
    expect(isInFile(rotated, id)).toBe(true);
    expect(savedStore.getState().marks[id]).toMatchObject({ entryAt: 2, handleKept: true });
    // The file now holds the rotation: the opened state is a change against it.
    expect(isInFile(opened, id)).toBe(false);
    // Redo back to the saved entry: in the file again.
    expect(isInFile(rotated, id)).toBe(true);
  });

  it('a change made while the save ran stays out of the file', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    const page = firstPage(opened, id);
    const written = rotatePages(opened, [page], 90);
    const later = rotatePages(written, [page], 90);
    markSaved(id, { handleKept: true }, { workspace: written, entryAt: 2 });
    expect(isInFile(later, id)).toBe(false);
  });

  it('a document that appears changed (a combine, a restored edit) has no mark', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    const restored = rotatePages(opened, [firstPage(opened, id)], 90);
    observeDocuments(restored, 5);
    expect(savedStore.getState().marks[id]).toBeUndefined();
    expect(isInFile(restored, id)).toBe(false);
    // Seen once: becoming pristine later (an undo) does not invent a mark.
    observeDocuments(opened, 6);
    expect(isInFile(opened, id)).toBe(false);
  });

  it('marks are per document; closing one leaves the other', () => {
    const one = withSource(createWorkspace(), 'a.pdf');
    const two = withSource(one, 'b.pdf');
    const a = one.documentOrder[0] as DocumentId;
    const b = only(two);
    observeDocuments(two, 1);
    expect(isInFile(two, a)).toBe(true);
    expect(isInFile(two, b)).toBe(true);
    const changed = rotatePages(two, [firstPage(two, b)], 90);
    expect(isInFile(changed, a)).toBe(true);
    expect(isInFile(changed, b)).toBe(false);
    expect(isInFile(closeDocument(changed, b), b)).toBe(false);
  });

  it('an unknown document or a missing mark is not in a file', () => {
    const ws = withSource(createWorkspace(), 'report.pdf');
    expect(matchesMark(ws, 'nope' as DocumentId, undefined)).toBe(false);
    expect(isInFile(ws, only(ws), {})).toBe(false);
  });

  it("a split part is never its source's file: no origin, so Save never writes over it", () => {
    const opened = withSource(createWorkspace(), 'report.pdf', 3);
    const id = only(opened);
    observeDocuments(opened, 1);
    const source = originOf(opened, id);
    expect(source).toBeDefined();
    // Every N pages: the parts replace the document; each shows only report.pdf's pages.
    const split = splitDocument(opened, id, { mode: 'every', n: 1 }, ids);
    observeDocuments(split, 2);
    for (const part of split.documentOrder) expect(originOf(split, part)).toBeUndefined();
    // Ranges with pages left over: the document keeps its id and its file; the part has none.
    resetSavedMarks();
    observeDocuments(opened, 1);
    const ranged = splitDocument(opened, id, { mode: 'ranges', ranges: [[0, 0]] }, ids);
    observeDocuments(ranged, 2);
    expect(originOf(ranged, id)).toBe(source);
    const part = ranged.documentOrder.find((d) => d !== id) as DocumentId;
    expect(originOf(ranged, part)).toBeUndefined();
  });

  it('a pristine copy of a source another document shows is not the file either', () => {
    const opened = withSource(createWorkspace(), 'report.pdf', 2);
    const id = only(opened);
    observeDocuments(opened, 1);
    // All pages extracted into a new document: pristine, but report.pdf's tab shows them too.
    const doc = opened.documents[id];
    if (doc === undefined) throw new Error('no document');
    const copyId = 'saved-copy' as DocumentId;
    const copied: Workspace = {
      ...opened,
      documents: { ...opened.documents, [copyId]: { ...doc, id: copyId } },
      documentOrder: [...opened.documentOrder, copyId],
    };
    observeDocuments(copied, 2);
    expect(originOf(copied, id)).toBeDefined();
    expect(originOf(copied, copyId)).toBeUndefined();
    // It has no file yet, so nothing of it is "in its file" (its Save is Save as).
    expect(isInFile(copied, id)).toBe(true);
    expect(isInFile(copied, copyId)).toBe(false);
  });

  it('a restored document takes back its file facts and its dirty flag', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    const source = Object.keys(opened.sources)[0] as SourceId;
    observeDocuments(opened, 1);
    expect(fileFactsOf(id)).toEqual({ origin: source, writtenOver: false });
    markSaved(id, { handleKept: true }, { workspace: opened, entryAt: 2 });
    expect(fileFactsOf(id)).toEqual({ origin: source, writtenOver: true });

    // A reload: the restore sees the pristine document, then its facts come back.
    resetSavedMarks();
    observeDocuments(opened, 1);
    expect(isInFile(opened, id)).toBe(true);
    adoptFileFacts(id, { origin: source, writtenOver: true }, false, {
      workspace: opened,
      entryAt: 1,
    });
    // Saved since it was opened, and kept without changes: in its file.
    expect(isInFile(opened, id)).toBe(true);
    expect(fileFactsOf(id).writtenOver).toBe(true);

    // Pages as opened but its metadata changed: the first look says pristine, the kept flag
    // says changed, and the flag wins.
    const edited = setMetadata(opened, id, { subject: 'Changed' });
    resetSavedMarks();
    observeDocuments(edited, 1);
    expect(isInFile(edited, id)).toBe(true);
    adoptFileFacts(id, { origin: source, writtenOver: false }, true, {
      workspace: edited,
      entryAt: 1,
    });
    expect(isInFile(edited, id)).toBe(false);
    expect(asOpenedSource(edited, id)).toBeUndefined();

    // A copy of pages another document showed kept no origin: it restores alone and pristine,
    // and still is no file's.
    resetSavedMarks();
    observeDocuments(opened, 1);
    adoptFileFacts(id, { origin: null, writtenOver: false }, true, {
      workspace: opened,
      entryAt: 1,
    });
    expect(originOf(opened, id)).toBeUndefined();
    expect(isInFile(opened, id)).toBe(false);
    expect(asOpenedSource(opened, id)).toBeUndefined();

    // The file, as opened, never written over: in its file, as before the reload.
    resetSavedMarks();
    observeDocuments(opened, 1);
    adoptFileFacts(id, { origin: source, writtenOver: false }, false, {
      workspace: opened,
      entryAt: 1,
    });
    expect(originOf(opened, id)).toBe(source);
    expect(isInFile(opened, id)).toBe(true);
  });

  it('the untouched sources of a combine restore in their files (V2 review item 7)', () => {
    const two = withSource(withSource(createWorkspace(), 'a.pdf'), 'b.pdf');
    const [a, b] = two.documentOrder as [DocumentId, DocumentId];
    observeDocuments(two, 1);
    const facts = { a: fileFactsOf(a), b: fileFactsOf(b) };
    const ref = two.documents[a]?.pages[0]?.ref;
    expect(facts.a).toEqual({
      origin: ref?.kind === 'source' ? ref.source : undefined,
      writtenOver: false,
    });
    const combined = mergeDocuments(
      two,
      { documentIds: [a, b], title: 'Combined - a + b', keepSources: true },
      ids,
    );
    const made = combined.documentOrder.find((id) => id !== a && id !== b) as DocumentId;
    const rotated = rotatePages(combined, [firstPage(combined, made)], 90);

    // A reload: the combine shows a's and b's sources, so the restore cannot tell they are
    // the files; their kept facts say so.
    resetSavedMarks();
    observeDocuments(rotated, 1);
    expect(isInFile(rotated, a)).toBe(false);
    const state = { workspace: rotated, entryAt: 1 };
    adoptFileFacts(a, facts.a, false, state);
    adoptFileFacts(b, facts.b, false, state);
    adoptFileFacts(made, { origin: null, writtenOver: false }, true, state);
    expect(isInFile(rotated, a)).toBe(true);
    expect(isInFile(rotated, b)).toBe(true);
    expect(isInFile(rotated, made)).toBe(false);
    // A changed source still reads as changed.
    resetSavedMarks();
    const changed = rotatePages(rotated, [firstPage(two, a)], 90);
    observeDocuments(changed, 1);
    adoptFileFacts(a, facts.a, true, { workspace: changed, entryAt: 1 });
    expect(isInFile(changed, a)).toBe(false);
  });

  it('remembers the source a document came from while the workspace holds it', () => {
    const opened = withSource(createWorkspace(), 'report.pdf');
    const id = only(opened);
    observeDocuments(opened, 1);
    const first = opened.documents[id]?.pages[0]?.ref;
    if (first?.kind !== 'source') throw new Error('no source');
    expect(originOf(opened, id)).toBe(first.source);
    expect(originOf(createWorkspace(), id)).toBeUndefined();
  });
});
