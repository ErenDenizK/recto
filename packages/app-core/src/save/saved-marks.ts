/**
 * The saved mark (ADR-0032 §2.1, §5.2): which state of each document is in its file, kept
 * beside the model and never in it. Ported from the old app's `state/saved-store.ts`.
 *
 * Writing a flag into `documents[id]` would make a save look like a change to the document,
 * so this store keeps, per document, the mark of what was last written: the `at` of the
 * history entry present then, the document object itself and the ids of its sources' engine
 * edits. History entries share structure, so a document is in its file exactly while the
 * workspace still holds those same parts (`sameFileContent`: every field but the title, which
 * a rename changes and Save does not write) and those same edits; an undo past the save, or a
 * redo back to it, moves the answer with it, with no bookkeeping. `isInFile` is the dirty flag:
 * false means the document has changes its file does not hold.
 *
 * A document seen for the first time as a pristine copy of its file (as opened, or restored
 * without changes) is in its file. One that appears changed (a combine, a split part, a
 * restored document with changes), or as a copy of pages another document shows, has no mark
 * and is not in a file until it is saved.
 *
 * The store also remembers each document's origin, the source it was opened from: only the
 * document that *is* the file has one, so Save writes over that file and never over the file
 * a split part or a combine took its pages from (`save.ts`). Whether Save wrote over the file
 * (`writtenOver`) and the origin travel with the document in the session snapshot
 * (`fileFactsOf`, `adoptFileFacts`); the marks themselves are session memory.
 *
 * `watchSavedMarks` starts noting new documents; the app calls it once at start, before the
 * first file opens. Ported without Revert (not in features.md), so a document has one origin.
 */
import {
  type DocumentId,
  type SourceId,
  type VirtualDocument,
  type Workspace,
} from '@pdf-editor/document-model';
import { createStore } from 'zustand/vanilla';

import { documentSources, workspaceStore } from '../workspace/workspace-store';

export interface SavedMark {
  /** `at` of the history entry that was present when this state was written (or seen as opened). */
  readonly entryAt: number;
  /** The document object as written. */
  readonly document: VirtualDocument;
  /** The ids of its sources' engine edits as written, in order (`editSignature`). */
  readonly edits: string;
  /** Written through a file handle this session keeps (in place, or the save picker). */
  readonly handleKept: boolean;
}

export interface SavedState {
  readonly marks: Readonly<Record<DocumentId, SavedMark>>;
  /** The source each document is the file of (see the module comment). */
  readonly origins: Readonly<Record<DocumentId, SourceId>>;
}

export const savedStore = createStore<SavedState>()(() => ({ marks: {}, origins: {} }));

/** A state of the workspace: the workspace and the `at` of its history entry. */
export interface WorkspaceState {
  readonly workspace: Workspace;
  readonly entryAt: number;
}

/**
 * Whether a document is exactly one source as opened: its pages in order, unrotated, with no
 * crop, resize, overlay, furniture or created field, and no engine edit on the source.
 */
export function isPristineDocument(ws: Workspace, doc: VirtualDocument): boolean {
  const first = doc.pages[0]?.ref;
  if (first?.kind !== 'source') return false;
  const source = ws.sources[first.source];
  if (source?.pageCount !== doc.pages.length) return false;
  if ((doc.furniture?.length ?? 0) > 0 || (doc.fields?.length ?? 0) > 0) return false;
  if (doc.security !== undefined || doc.passwordRemoved === true) return false;
  const pagesAsOpened = doc.pages.every(
    (page, index) =>
      page.ref.kind === 'source' &&
      page.ref.source === first.source &&
      page.ref.index === index &&
      page.rotation === 0 &&
      page.cropBox === undefined &&
      page.resize === undefined &&
      page.overlays.length === 0,
  );
  return pagesAsOpened && !ws.engineEdits.some((edit) => edit.source === first.source);
}

/** The engine edits of a document's sources, by id, in order: what the file holds of them. */
export function editSignature(ws: Workspace, doc: VirtualDocument): string {
  const sources = new Set<string>(documentSources(doc));
  if (sources.size === 0) return '';
  return ws.engineEdits
    .filter((edit) => sources.has(edit.source))
    .map((edit) => edit.id)
    .join(',');
}

/**
 * Whether two states of one document write the same file: every field but the title (a
 * rename changes no byte Save writes) is the same object or value. Operations share what
 * they do not change, so this is a handful of reference checks.
 */
export function sameFileContent(a: VirtualDocument, b: VirtualDocument): boolean {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (key === 'title' || key === 'clean') continue;
    if (a[key as keyof VirtualDocument] !== b[key as keyof VirtualDocument]) return false;
  }
  return true;
}

/** Whether the document's present state is the one `mark` says was written. */
export function matchesMark(ws: Workspace, id: DocumentId, mark: SavedMark | undefined): boolean {
  const doc = ws.documents[id];
  if (doc === undefined || mark === undefined) return false;
  return sameFileContent(doc, mark.document) && editSignature(ws, doc) === mark.edits;
}

/**
 * Whether everything in document `id` is in its file: nothing to save, no dirty dot. An
 * unknown document is not.
 */
export function isInFile(
  ws: Workspace,
  id: DocumentId,
  marks: Readonly<Record<DocumentId, SavedMark>> = savedStore.getState().marks,
): boolean {
  return matchesMark(ws, id, marks[id]);
}

/**
 * The source document `doc` is the file of: `doc` is a pristine copy of it and no other
 * document shows it. A split part, an extract or a combine is never the file.
 */
function fileSource(ws: Workspace, doc: VirtualDocument): SourceId | undefined {
  const first = doc.pages[0]?.ref;
  if (first?.kind !== 'source' || !isPristineDocument(ws, doc)) return undefined;
  for (const other of ws.documentOrder) {
    if (other === doc.id) continue;
    const shown = ws.documents[other];
    if (shown !== undefined && documentSources(shown).includes(first.source)) return undefined;
  }
  return first.source;
}

/** Documents already looked at once (a document that appeared changed never gets a first mark). */
const seen = new Set<DocumentId>();

/**
 * Each document that is a file, as it was first seen untouched: the state whose bytes are the
 * file's own. Saves leave it alone (unlike the marks), so `asOpenedSource` can tell a document
 * that still is its file from one saved since with changes.
 */
const openedAs = new Map<DocumentId, VirtualDocument>();

/** Documents whose file Save wrote over (in place, or through the save picker). */
const writtenOver = new Set<DocumentId>();

/** Notes the documents of `ws` seen for the first time (see the module comment). */
export function observeDocuments(ws: Workspace, entryAt: number): void {
  const marks: Record<DocumentId, SavedMark> = {};
  const origins: Record<DocumentId, SourceId> = {};
  for (const id of ws.documentOrder) {
    if (seen.has(id)) continue;
    const doc = ws.documents[id];
    if (doc === undefined) continue;
    seen.add(id);
    const origin = fileSource(ws, doc);
    if (origin === undefined) continue;
    origins[id] = origin;
    marks[id] = { entryAt, document: doc, edits: editSignature(ws, doc), handleKept: false };
    // Only a document no operation touched yet: a restored one whose outline or metadata
    // changed before the reload is pristine in its pages but no longer the file's bytes.
    if (doc.clean) openedAs.set(id, doc);
  }
  if (Object.keys(marks).length === 0) return;
  savedStore.setState((s) => ({
    marks: { ...s.marks, ...marks },
    origins: { ...origins, ...s.origins },
  }));
}

/** The workspace as the store holds it now, with its history entry's `at`. */
export function captureState(): WorkspaceState {
  const { history } = workspaceStore.getState();
  return { workspace: history.present.workspace, entryAt: history.present.at };
}

/**
 * Records that document `id`, as `state` holds it, was written and verified: it is in its file
 * until it changes again. Pass the state captured before the write started (`captureState`),
 * so a change made while the save ran stays out of the file.
 */
export function markSaved(
  id: DocumentId,
  options: { readonly handleKept: boolean },
  state: WorkspaceState = captureState(),
): void {
  const doc = state.workspace.documents[id];
  if (doc === undefined) return;
  const mark: SavedMark = {
    entryAt: state.entryAt,
    document: doc,
    edits: editSignature(state.workspace, doc),
    handleKept: options.handleKept,
  };
  if (options.handleKept) writtenOver.add(id);
  savedStore.setState((s) => ({ marks: { ...s.marks, [id]: mark } }));
}

/** What the session snapshot keeps of a document's file (`session/format.ts`). */
export interface FileFacts {
  /** The source it is the file of; null when it is no file's (a combine, a split part). */
  readonly origin: SourceId | null;
  /** Save wrote over its file, so the file no longer holds the opened bytes. */
  readonly writtenOver: boolean;
}

/** Document `id`'s file facts, for its snapshot. */
export function fileFactsOf(id: DocumentId): FileFacts {
  return { origin: savedStore.getState().origins[id] ?? null, writtenOver: writtenOver.has(id) };
}

/**
 * A restored document takes back the file facts its snapshot kept. Its mark follows: a file
 * written over holds the saved changes, not these bytes, so the mark the restore's first look
 * gave a pristine document goes; a document that is no file's has none; and a pristine copy of
 * its origin whose file was not written over is in its file, even when the first look could
 * not tell (restored beside a combine of its pages, it shared its source with another
 * document).
 */
export function adoptFileFacts(
  id: DocumentId,
  facts: FileFacts,
  state: WorkspaceState = captureState(),
): void {
  seen.add(id);
  if (facts.writtenOver) writtenOver.add(id);
  else writtenOver.delete(id);
  const asOpened = facts.writtenOver ? undefined : asOpenedMark(state, id, facts.origin);
  if (facts.origin === null) openedAs.delete(id);
  savedStore.setState((s) => {
    const { [id]: _origin, ...otherOrigins } = s.origins;
    const { [id]: _mark, ...otherMarks } = s.marks;
    const marks = facts.writtenOver || facts.origin === null ? otherMarks : s.marks;
    return {
      origins: facts.origin === null ? otherOrigins : { ...s.origins, [id]: facts.origin },
      marks:
        asOpened !== undefined && marks[id] === undefined ? { ...marks, [id]: asOpened } : marks,
    };
  });
}

/** The "as opened" mark for document `id` when it is a pristine copy of its origin. */
function asOpenedMark(
  state: WorkspaceState,
  id: DocumentId,
  origin: SourceId | null,
): SavedMark | undefined {
  const doc = state.workspace.documents[id];
  const first = doc?.pages[0]?.ref;
  if (origin === null || doc === undefined || first?.kind !== 'source') return undefined;
  if (first.source !== origin || !isPristineDocument(state.workspace, doc)) return undefined;
  return {
    entryAt: state.entryAt,
    document: doc,
    edits: editSignature(state.workspace, doc),
    handleKept: false,
  };
}

/**
 * The source whose original bytes are document `id` exactly, when the document is still its
 * file as opened: the same parts as when first seen, pages in order with nothing added, and no
 * engine edit on its source. A save of such a document hands out the file's own bytes, byte
 * for byte, instead of a rewrite (PLAN D1-3: a signed file keeps its bytes and signatures).
 */
export function asOpenedSource(ws: Workspace, id: DocumentId): SourceId | undefined {
  const doc = ws.documents[id];
  const opened = openedAs.get(id);
  if (doc === undefined || opened === undefined || !sameFileContent(doc, opened)) return undefined;
  const first = doc.pages[0]?.ref;
  if (first?.kind !== 'source' || !isPristineDocument(ws, doc)) return undefined;
  return first.source;
}

/** The source document `id` is the file of, while the workspace still holds it. */
export function originOf(
  ws: Workspace,
  id: DocumentId,
  origins: Readonly<Record<DocumentId, SourceId>> = savedStore.getState().origins,
): SourceId | undefined {
  const origin = origins[id];
  return origin !== undefined && ws.sources[origin] !== undefined ? origin : undefined;
}

let unwatch: (() => void) | undefined;

/**
 * Starts noting the workspace's new documents (idempotent). Returns the stop; the app calls it
 * once at start.
 */
export function watchSavedMarks(): () => void {
  if (unwatch === undefined) {
    const now = workspaceStore.getState();
    observeDocuments(now.workspace, now.history.present.at);
    const stop = workspaceStore.subscribe((state, previous) => {
      if (state.workspace.documentOrder === previous.workspace.documentOrder) return;
      observeDocuments(state.workspace, state.history.present.at);
    });
    unwatch = () => {
      stop();
      unwatch = undefined;
    };
  }
  return unwatch;
}

/** Forgets every mark and origin, and which documents were seen (tests, a new start). */
export function resetSavedMarks(): void {
  seen.clear();
  writtenOver.clear();
  openedAs.clear();
  savedStore.setState({ marks: {}, origins: {} });
}
