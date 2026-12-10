/**
 * The page operations of the Pages grid (light-table spec §3–§5; `components/06-navigation.md`
 * PG5; features.md "Page operations": reorder, rotate, delete, duplicate, extract, insert). Each
 * changes the workspace through its store as **one** labelled undo step, and answers with the
 * pages it placed or, when it changes nothing, a refusal code saying why (the app words it):
 *
 * | Code | When |
 * | --- | --- |
 * | `no-pages` | Nothing to act on. |
 * | `unknown-page` | None of the pages is in the workspace any more. |
 * | `unknown-document` | The target document is not open. |
 * | `every-page` | A delete would leave a document without a page: a document keeps one (the old app's thumbnail list and phone, "A document needs one page"). |
 * | `no-change` | The result would be the workspace as it is (a drop where the pages already are, a turn by a multiple of 360°). |
 * | `no-files` | An insert from files was given none. |
 * | `none-opened` | No given file opened; `skipped` says why for each. |
 * | `model-refused` | The document model refused the change (`modelCode` is its error code). |
 *
 * The selection follows as in the old app: a move, an insert and an extract select what they
 * placed (a drag's drop does not: lifting never selects, §2.4); a delete clears the selection and
 * focuses the page after the deleted block, else the one before it.
 *
 * History labels are the app's words (`setPagesHistoryWording`); this module only says what
 * happened (`PagesHistoryLabel`). Rotate, delete and an in-place duplicate use the workspace
 * store's own steps and words (`setHistoryWording`).
 *
 * Ported from the old app's `dnd/drop.ts` (`planTransfer`, `transferPages`, `insertFilesAt`),
 * `stage/arrange-actions.ts` (`insertionTarget`, `edgeTarget`, `movePagesToEdge`,
 * `insertBlankAfter`, `extractPages`) and `commands/app-commands.ts` (`deleteTargets`,
 * `moveSelectionBy`), without announcements, toasts, the Lock guard (no Lock in the new app),
 * the page clipboard, images as pages (Later) and the motion.
 */
import {
  appendOutline,
  closeDocument,
  countNodes,
  deletePages as deletePagesOp,
  type DocumentId,
  type DocumentModelErrorCode,
  duplicatePages,
  findPageLocation,
  type IdGenerator,
  insertBlankPage as insertBlankPageOp,
  isDocumentModelError,
  movePages,
  newEmptyDocument,
  type PageId,
  type PageTarget,
  restrictOutline,
  rotatePages as rotatePagesOp,
  setActiveDocument,
  type Size,
  type VirtualDocument,
  type Workspace,
  wrapOutline,
} from '@pdf-editor/document-model';

import type { EngineFailure } from '../engine';
import { addLoadedSource, type LoadedSources, workspaceStore } from '../workspace';
import { inDocumentOrder, pageSelectionStore } from './selection';

export type PageRefusalCode =
  | 'no-pages'
  | 'unknown-page'
  | 'unknown-document'
  | 'every-page'
  | 'no-change'
  | 'no-files'
  | 'none-opened'
  | 'model-refused';

export interface PageRefusal {
  readonly ok: false;
  readonly code: PageRefusalCode;
  /** The document model's error code, for `model-refused`. */
  readonly modelCode?: DocumentModelErrorCode;
  /** Files that did not open, with the engine's failure code, for `none-opened`. */
  readonly skipped?: readonly SkippedFile[];
}

export interface SkippedFile {
  readonly name: string;
  readonly error: EngineFailure;
}

export interface PageDone {
  readonly ok: true;
  /** The pages the operation placed or changed, in document order. */
  readonly pages: readonly PageId[];
}

export type PageResult<T extends object = object> = (PageDone & T) | PageRefusal;

const refuse = (code: PageRefusalCode, modelCode?: DocumentModelErrorCode): PageRefusal =>
  modelCode === undefined ? { ok: false, code } : { ok: false, code, modelCode };

function refusalOf(error: unknown): PageRefusal {
  if (isDocumentModelError(error, 'unknown-page')) return refuse('unknown-page');
  if (isDocumentModelError(error, 'unknown-document')) return refuse('unknown-document');
  return refuse('model-refused', isDocumentModelError(error) ? error.code : undefined);
}

// ---------------------------------------------------------------------------
// History words
// ---------------------------------------------------------------------------

/** What a history step of this module records; the app words it. */
export type PagesHistoryLabel =
  /** Pages moved or copied to `position` (1-based), into document `to` when it is another. */
  | {
      readonly kind: 'move' | 'duplicate';
      readonly count: number;
      readonly position: number;
      readonly to: string | null;
    }
  | { readonly kind: 'insert-blank'; readonly position: number }
  /** Pages inserted from the files named `from`. */
  | { readonly kind: 'insert-pages'; readonly count: number; readonly from: readonly string[] }
  /** Files meant for a document that closed meanwhile, opened as tabs instead. */
  | { readonly kind: 'open'; readonly names: readonly string[] }
  /** Pages moved (or copied, `keep`) into the new document `title`. */
  | {
      readonly kind: 'extract';
      readonly count: number;
      readonly keep: boolean;
      readonly title: string;
    };

/** Until the app gives its words: a stable code, e.g. `move:2`, `insert-blank:4`. */
const codeWording = (label: PagesHistoryLabel): string => {
  switch (label.kind) {
    case 'insert-blank':
      return `insert-blank:${String(label.position)}`;
    case 'open':
      return `open:${label.names.join(',')}`;
    default:
      return `${label.kind}:${String(label.count)}`;
  }
};

let wording: (label: PagesHistoryLabel) => string = codeWording;

/**
 * Sets how this module words the history steps it makes (the app's translated messages). Steps
 * already made keep their words; null goes back to the codes.
 */
export function setPagesHistoryWording(words: ((label: PagesHistoryLabel) => string) | null): void {
  wording = words ?? codeWording;
}

// ---------------------------------------------------------------------------
// Pure planners
// ---------------------------------------------------------------------------

/** A planned change: the next workspace and what it placed. */
export interface PageMovePlan {
  readonly workspace: Workspace;
  /** Pages at their destination (the originals for a move, the copies for a duplicate). */
  readonly placed: readonly PageId[];
  /** 1-based position of the first placed page in the target document. */
  readonly position: number;
  /** Whether any page came from another document. */
  readonly crossDocument: boolean;
}

/**
 * Moves `pageIds` (or copies them, `duplicate`) to the gap `target.index` of `target.document`,
 * pre-removal (the gap the drop showed), keeping their document order whatever the order given.
 * The index is clamped to the document. Pages no longer in the workspace are left out. Does not
 * commit; the target becomes the active document.
 */
export function planPageMove(
  ws: Workspace,
  pageIds: readonly PageId[],
  target: PageTarget,
  duplicate: boolean,
  ids: IdGenerator,
): PageMovePlan | PageRefusal {
  if (pageIds.length === 0) return refuse('no-pages');
  const targetDoc = ws.documents[target.document];
  if (targetDoc === undefined) return refuse('unknown-document');
  const pages = inDocumentOrder(ws, pageIds);
  if (pages.length === 0) return refuse('unknown-page');
  const index = Math.min(Math.max(0, target.index), targetDoc.pages.length);
  const to = { document: targetDoc.id, index };
  const crossDocument = pages.some((id) => findPageLocation(ws, id)?.document !== targetDoc.id);
  let next: Workspace;
  let placed: PageId[];
  if (duplicate) {
    next = duplicatePages(ws, pages, ids, { target: to });
    placed = (next.documents[targetDoc.id]?.pages ?? [])
      .slice(index, index + pages.length)
      .map((p) => p.id);
  } else {
    next = movePages(ws, { pageIds: pages, target: to });
    placed = pages;
  }
  if (next === ws) return refuse('no-change');
  const first = placed[0];
  const position = first === undefined ? 1 : (findPageLocation(next, first)?.index ?? 0) + 1;
  return {
    workspace: setActiveDocument(next, targetDoc.id),
    placed,
    position,
    crossDocument,
  };
}

/**
 * Where pages inserted without a page named land (04-context §10 "Insert blank page after",
 * §13 "Insert pages from file…"): right after the focused target page, else the last target
 * page; with no target pages, after `fallback.after` (the page being read) in
 * `fallback.document`, else at that document's end.
 */
export function insertionTarget(
  ws: Workspace,
  pages: readonly PageId[],
  focused: PageId | null,
  fallback: { readonly document: DocumentId | undefined; readonly after?: number | undefined },
): PageTarget | undefined {
  const anchor = focused !== null && pages.includes(focused) ? focused : pages[pages.length - 1];
  const location = anchor === undefined ? undefined : findPageLocation(ws, anchor);
  if (location !== undefined) return { document: location.document, index: location.index + 1 };
  const doc = fallback.document === undefined ? undefined : ws.documents[fallback.document];
  if (doc === undefined) return undefined;
  const index =
    fallback.after === undefined
      ? doc.pages.length
      : Math.min(Math.max(0, fallback.after + 1), doc.pages.length);
  return { document: doc.id, index };
}

export type MoveEdge = 'row-start' | 'row-end' | 'section-start' | 'section-end';

/**
 * Alt+Shift+Arrow: the insertion index that moves the selected pages of `doc` to the start or
 * end of the row of the first (start) or last (end) selected page, or of the whole section.
 * Undefined when none of the pages are in `doc`.
 */
export function edgeTarget(
  doc: VirtualDocument,
  pageIds: ReadonlySet<PageId>,
  edge: MoveEdge,
  columns: number,
): number | undefined {
  const indices = doc.pages.flatMap((p, i) => (pageIds.has(p.id) ? [i] : []));
  const first = indices[0];
  const last = indices[indices.length - 1];
  if (first === undefined || last === undefined) return undefined;
  const cols = Math.max(1, columns);
  switch (edge) {
    case 'section-start':
      return 0;
    case 'section-end':
      return doc.pages.length;
    case 'row-start':
      return Math.floor(first / cols) * cols;
    case 'row-end':
      return Math.min(doc.pages.length, (Math.floor(last / cols) + 1) * cols);
  }
}

/**
 * Alt+Arrow: the gap (pre-removal) that moves the block of `indices` (ascending, in a document
 * of `count` pages) by `delta` slots: ±1, or ±columns for a row; clamped to the document.
 */
export function stepGap(indices: readonly number[], count: number, delta: number): number {
  const first = indices[0] ?? 0;
  const last = indices[indices.length - 1] ?? 0;
  return delta > 0 ? Math.min(count, last + 1 + delta) : Math.max(0, first + delta);
}

/** Whether deleting `pageIds` would leave a document of `ws` without a page. */
export function deletesEveryPage(ws: Workspace, pageIds: readonly PageId[]): boolean {
  const gone = new Set(pageIds);
  return Object.values(ws.documents).some(
    (doc) => doc.pages.length > 0 && doc.pages.every((p) => gone.has(p.id)),
  );
}

/** The page focus lands on after deleting `pageIds` from `doc`: the next survivor, else the previous. */
function focusAfterDelete(doc: VirtualDocument, pageIds: readonly PageId[]): PageId | null {
  const deleted = new Set(pageIds);
  const indices = doc.pages.flatMap((p, i) => (deleted.has(p.id) ? [i] : []));
  const first = indices[0] ?? -1;
  const last = indices[indices.length - 1] ?? -1;
  return (
    doc.pages.slice(last + 1).find((p) => !deleted.has(p.id))?.id ??
    doc.pages
      .slice(0, Math.max(0, first))
      .reverse()
      .find((p) => !deleted.has(p.id))?.id ??
    null
  );
}

// ---------------------------------------------------------------------------
// Store-bound operations (one undo step each)
// ---------------------------------------------------------------------------

const model = () => workspaceStore.getState();

function select(ids: readonly PageId[]): void {
  pageSelectionStore.getState().apply({
    selected: new Set(ids),
    anchor: ids[0] ?? null,
    focused: ids[0] ?? null,
  });
}

/**
 * Commits `plan` as one history step through `applyOperation`, catching the model's refusals
 * so they come back as codes rather than as a silent false.
 */
function commitPlan<T extends { readonly workspace: Workspace }>(
  plan: (ws: Workspace, ids: IdGenerator) => T | PageRefusal,
  label: (planned: T) => string,
  coalesceKey?: string,
): T | PageRefusal {
  let outcome: T | PageRefusal = refuse('no-change');
  const committed = model().applyOperation(
    (ws, ids) => {
      try {
        outcome = plan(ws, ids);
      } catch (error) {
        outcome = refusalOf(error);
      }
      return 'workspace' in outcome ? outcome.workspace : ws;
    },
    () => ('workspace' in outcome ? label(outcome) : ''),
    coalesceKey === undefined ? {} : { coalesceKey },
  );
  if ('workspace' in outcome && !committed) return refuse('no-change');
  return outcome;
}

/** Runs a model operation on the present workspace to learn whether, and why not, it applies. */
function check(operation: (ws: Workspace) => Workspace): PageRefusal | undefined {
  const ws = model().workspace;
  try {
    return operation(ws) === ws ? refuse('no-change') : undefined;
  } catch (error) {
    return refusalOf(error);
  }
}

/** Pages of `pageIds` still in the workspace, in document order, or why there are none. */
function livePages(pageIds: readonly PageId[]): PageId[] | PageRefusal {
  if (pageIds.length === 0) return refuse('no-pages');
  const pages = inDocumentOrder(model().workspace, pageIds);
  return pages.length === 0 ? refuse('unknown-page') : pages;
}

export interface MoveOptions {
  /** Copy the pages to the target instead (Alt on drop). */
  readonly duplicate?: boolean;
  /** Steps with the same key within 800 ms join one undo step (keyboard moves). */
  readonly coalesceKey?: string;
  /**
   * Select the placed pages (default). A drag's drop leaves the selection alone (§2.4: lifting
   * never selects), so a tap after a touch drag selects only what it taps.
   */
  readonly select?: boolean;
}

/**
 * Reorder: moves `pageIds` to the gap `target` (a drop, "Move to", a keyboard move), or copies
 * them there with `duplicate`, within a document or into another. One undo step; the target
 * becomes active.
 */
export function movePagesTo(
  pageIds: readonly PageId[],
  target: PageTarget,
  options: MoveOptions = {},
): PageResult<{ readonly position: number }> {
  const duplicate = options.duplicate === true;
  const result = commitPlan(
    (ws, ids) => planPageMove(ws, pageIds, target, duplicate, ids),
    (plan) =>
      wording({
        kind: duplicate ? 'duplicate' : 'move',
        count: plan.placed.length,
        position: plan.position,
        to: plan.crossDocument ? (plan.workspace.documents[target.document]?.title ?? '') : null,
      }),
    options.coalesceKey,
  );
  if (!('workspace' in result)) return result;
  if (options.select !== false) select(result.placed);
  return { ok: true, pages: result.placed, position: result.position };
}

/** Pages of `pageIds` in the document of the first of them, and that document. */
function pagesOfFirstDocument(
  pageIds: readonly PageId[],
): { readonly doc: VirtualDocument; readonly pages: PageId[] } | PageRefusal {
  const live = livePages(pageIds);
  if (!Array.isArray(live)) return live;
  const ws = model().workspace;
  const location = findPageLocation(ws, live[0] as PageId);
  const doc = location === undefined ? undefined : ws.documents[location.document];
  if (doc === undefined) return refuse('unknown-page');
  return { doc, pages: live.filter((id) => findPageLocation(ws, id)?.document === doc.id) };
}

const moveKey = (pageIds: readonly PageId[]) => `move:${[...pageIds].sort().join(',')}`;

/**
 * Alt+Arrow: moves the pages (of the first page's document) by `delta` slots, ±1 or ±columns.
 * Repeated moves of the same pages within 800 ms are one undo step. The selection stays.
 */
export function movePagesBy(
  pageIds: readonly PageId[],
  delta: number,
): PageResult<{ readonly position: number }> {
  if (delta === 0) return refuse('no-change');
  const found = pagesOfFirstDocument(pageIds);
  if ('ok' in found) return found;
  const { doc, pages } = found;
  const moving = new Set(pages);
  const indices = doc.pages.flatMap((p, i) => (moving.has(p.id) ? [i] : []));
  const index = stepGap(indices, doc.pages.length, delta);
  return movePagesTo(
    pages,
    { document: doc.id, index },
    { coalesceKey: moveKey(pages), select: false },
  );
}

/**
 * Alt+Shift+Arrow: moves the pages (of the first page's document) to the start or end of their
 * row or of their section, `columns` to a row. Joins the Alt+Arrow moves' undo step.
 */
export function movePagesToEdge(
  pageIds: readonly PageId[],
  edge: MoveEdge,
  columns: number,
): PageResult<{ readonly position: number }> {
  const found = pagesOfFirstDocument(pageIds);
  if ('ok' in found) return found;
  const { doc, pages } = found;
  const index = edgeTarget(doc, new Set(pages), edge, columns);
  if (index === undefined) return refuse('unknown-page');
  return movePagesTo(pages, { document: doc.id, index }, { coalesceKey: moveKey(pages) });
}

/**
 * Turns the pages by `delta` degrees (a multiple of 90; negative turns left). Turning the same
 * pages again within 800 ms joins the step (the workspace store's `rotatePages`).
 */
export function rotatePages(pageIds: readonly PageId[], delta: number): PageResult {
  const pages = livePages(pageIds);
  if (!Array.isArray(pages)) return pages;
  const refusal = check((ws) => rotatePagesOp(ws, pages, delta));
  if (refusal) return refusal;
  return model().rotatePages(pages, delta) ? { ok: true, pages } : refuse('no-change');
}

/**
 * Deletes the pages; never every page of a document (`every-page`). The selection clears and
 * focus moves to the page after the deleted block (else before it) in the first page's
 * document, so keyboard work continues.
 */
export function deletePages(pageIds: readonly PageId[]): PageResult {
  const pages = livePages(pageIds);
  if (!Array.isArray(pages)) return pages;
  const ws = model().workspace;
  if (deletesEveryPage(ws, pages)) return refuse('every-page');
  const refusal = check((current) => deletePagesOp(current, pages));
  if (refusal) return refusal;
  const location = findPageLocation(ws, pages[0] as PageId);
  const doc = location === undefined ? undefined : ws.documents[location.document];
  const focus = doc === undefined ? null : focusAfterDelete(doc, pages);
  if (!model().deletePages(pages)) return refuse('no-change');
  pageSelectionStore.getState().apply({ selected: new Set(), anchor: null, focused: focus });
  return { ok: true, pages };
}

/** Duplicates the pages, each copy right after its original. Answers with the copies. */
export function duplicatePagesInPlace(pageIds: readonly PageId[]): PageResult {
  const pages = livePages(pageIds);
  if (!Array.isArray(pages)) return pages;
  const before = model().workspace;
  const known = new Set(Object.values(before.documents).flatMap((d) => d.pages.map((p) => p.id)));
  if (!model().duplicatePages(pages)) return refuse('no-change');
  const after = model().workspace;
  const copies = after.documentOrder.flatMap(
    (id) => after.documents[id]?.pages.filter((p) => !known.has(p.id)).map((p) => p.id) ?? [],
  );
  return { ok: true, pages: copies };
}

/**
 * Inserts one blank page at `target` (a gap), sized as the page before it, else the one after
 * it, else A4 (the model's `insertBlankPage`), or at `size`. The new page is selected.
 */
export function insertBlankPage(target: PageTarget, size?: Size): PageResult {
  const result = commitPlan(
    (ws, ids) => {
      const doc = ws.documents[target.document];
      if (doc === undefined) return refuse('unknown-document');
      const index = Math.min(Math.max(0, target.index), doc.pages.length);
      const workspace = insertBlankPageOp(
        ws,
        { document: doc.id, index, ...(size === undefined ? {} : { size }) },
        ids,
      );
      const inserted = workspace.documents[doc.id]?.pages[index]?.id;
      return { workspace, inserted, index };
    },
    (plan) => wording({ kind: 'insert-blank', position: plan.index + 1 }),
  );
  if (!('workspace' in result)) return result;
  const pages = result.inserted === undefined ? [] : [result.inserted];
  select(pages);
  return { ok: true, pages };
}

/**
 * Extract (S16): the pages (from one or several documents, in document order) into a new
 * document named `title` (worded by the app, e.g. "report – extract"), placed after the first
 * page's document's tab and made active. Without `keep` the pages move; with it they are copied
 * and their documents stay as they were. One undo step; the new document's pages are selected.
 * Answers with the new document.
 */
export function extractPages(
  pageIds: readonly PageId[],
  options: { readonly title: string; readonly keep?: boolean },
): PageResult<{ readonly documentId: DocumentId }> {
  const keep = options.keep === true;
  const pages = livePages(pageIds);
  if (!Array.isArray(pages)) return pages;
  const result = commitPlan(
    (ws, ids) => {
      const from = findPageLocation(ws, pages[0] as PageId)?.document;
      const made = newEmptyDocument(ws, ids, {
        title: options.title,
        index: from === undefined ? ws.documentOrder.length : ws.documentOrder.indexOf(from) + 1,
      });
      const target = { document: made.documentId, index: 0 };
      const workspace = keep
        ? duplicatePages(made.workspace, pages, ids, { target })
        : movePages(made.workspace, { pageIds: pages, target });
      return { workspace, documentId: made.documentId };
    },
    () => wording({ kind: 'extract', count: pages.length, keep, title: options.title }),
  );
  if (!('workspace' in result)) return result;
  const placed = model().workspace.documents[result.documentId]?.pages.map((p) => p.id) ?? [];
  select(placed);
  return { ok: true, pages: placed, documentId: result.documentId };
}

/** What `insertPdfPages` did, besides the pages it placed. */
export interface InsertedFiles {
  /** The target document had closed while the files opened: they opened as tabs instead. */
  readonly asTabs: boolean;
  /** Bookmarks carried over from the inserted files. */
  readonly bookmarks: number;
  /** Names of the files whose pages were inserted, in the order given. */
  readonly from: readonly string[];
  /** Files that did not open, with the engine's failure code. */
  readonly skipped: readonly SkippedFile[];
}

/**
 * Insert from file (04-context §13; an OS file dropped on a grid gap): every page of each PDF
 * in `files`, in the order given, at the gap `target`, as one undo step. The files open in the
 * engine first (the operation's prelude), so nothing reaches history until the whole insertion
 * commits. A file's bookmarks come along under a node named after the file, at the end of the
 * document's outline, pointing at its first page. Each file's source stays open beside the
 * document's: the inserted pages show it.
 *
 * When the target document closes while the files are still opening, they open as new tabs
 * instead (one each, the first active), again as one undo step (`asTabs`), so they do not
 * vanish. The inserted pages are selected.
 */
export async function insertPdfPages(
  files: readonly File[],
  target: PageTarget,
): Promise<PageResult<InsertedFiles>> {
  if (files.length === 0) return refuse('no-files');
  const store = model();
  let skipped: InsertedFiles['skipped'] = [];
  let placed: PageId[] = [];
  let from: string[] = [];
  let bookmarks = 0;
  let asTabs = false;
  let failure: PageRefusal | undefined;
  const committed = await store.applyComposed(
    async (lease) => {
      const loaded = await store.loadSources(files, lease);
      skipped = loaded.skipped;
      return loaded.loaded.length > 0 ? loaded : undefined;
    },
    (ws, ids, loaded: LoadedSources) => {
      from = loaded.loaded.map(({ source }) => source.name);
      try {
        const targetDoc = ws.documents[target.document];
        if (targetDoc === undefined) {
          asTabs = true;
          const documents: DocumentId[] = [];
          let next = ws;
          for (const { source } of loaded.loaded) {
            const added = addLoadedSource(next, source, ids);
            next = added.workspace;
            documents.push(added.documentId);
          }
          placed = documents.flatMap((id) => next.documents[id]?.pages.map((p) => p.id) ?? []);
          const first = documents[0];
          return first === undefined ? next : setActiveDocument(next, first);
        }
        const index = Math.min(Math.max(0, target.index), targetDoc.pages.length);
        let next = ws;
        let at = index;
        for (const { source } of loaded.loaded) {
          const added = addLoadedSource(next, source, ids);
          const opened = added.workspace.documents[added.documentId];
          const pageIds = opened?.pages.map((p) => p.id) ?? [];
          next = movePages(added.workspace, {
            pageIds,
            target: { document: targetDoc.id, index: at },
          });
          next = closeDocument(next, added.documentId);
          // The file's bookmarks target the pages just inserted: keep them.
          const carried = restrictOutline(opened?.outline ?? [], new Set(pageIds), true);
          const first = pageIds[0];
          if (carried.length > 0 && first !== undefined) {
            next = appendOutline(next, targetDoc.id, [
              wrapOutline(source.name, carried, { destination: { kind: 'page', page: first } }),
            ]);
            bookmarks += countNodes(carried);
          }
          at += pageIds.length;
        }
        placed = next.documents[targetDoc.id]?.pages.slice(index, at).map((p) => p.id) ?? [];
        return setActiveDocument(next, targetDoc.id);
      } catch (error) {
        failure = refusalOf(error);
        return ws;
      }
    },
    () =>
      asTabs
        ? wording({ kind: 'open', names: from })
        : wording({ kind: 'insert-pages', count: placed.length, from }),
  );
  if (!committed) return { ...(failure ?? refuse('none-opened')), skipped };
  if (!asTabs) select(placed);
  return { ok: true, pages: placed, asTabs, bookmarks, from, skipped };
}
