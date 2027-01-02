/**
 * The pages mode's actions, as its controls and keys call them (DSN-108). Each is one app-core
 * page operation on the pages the person means (`targetPages`: the selection, else the focused
 * page), one undo step; when it changes nothing for a reason the person must know, the reason
 * goes to the mode's line (`pagesUi.notice`).
 *
 * - **Extract** copies the pages into a new document after this one and shows it: the file the
 *   person made, ready for Export; the document it came from stays as it was and comes back when
 *   the new one is closed or the extract undone.
 * - **Undo** steps back through the workspace's history, but never past the step that opened
 *   the last document: that would close the file from under the grid (`canUndo`).
 */
import { withPhotosAsPdf } from '@pdf-editor/app-core/files';
import {
  deletePages,
  duplicatePagesInPlace,
  extractPages,
  insertBlankPage,
  insertionTarget,
  insertPdfPages,
  pageSelectionStore,
  rotatePages,
  selectionSnapshot,
  targetPages,
} from '@pdf-editor/app-core/pages';
import { activeDocument, type PageId, workspaceStore } from '@pdf-editor/app-core/workspace';

import { offers } from '../app/offer';
import { m } from '../i18n';
import { type Place, pagesUi } from './ui';

const model = () => workspaceStore.getState();

/** The pages an action acts on: the selection in document order, else the focused page. */
export function targets(): PageId[] {
  return targetPages(model().workspace, selectionSnapshot());
}

function select(ids: readonly PageId[]): void {
  const first = ids[0] ?? null;
  pageSelectionStore.getState().apply({ selected: new Set(ids), anchor: first, focused: first });
}

/** A quarter turn clockwise. */
export function rotate(): void {
  rotatePages(targets(), 90);
}

/** Opens the crop dialog for the pages (DSN-195). */
export function crop(): void {
  pagesUi.set({ cropping: targets() });
}

/**
 * Deletes the pages, and for a moment offers the way back, this very step's undo (DSN-146). A
 * document keeps one page, and the line says so.
 */
export function remove(): void {
  const pagesNow = () => activeDocument(model().workspace)?.pages.length ?? 0;
  const before = pagesNow();
  const result = deletePages(targets());
  if (!result.ok) {
    if (result.code === 'every-page') pagesUi.set({ notice: { kind: 'every-page' } });
    return;
  }
  const count = before - pagesNow();
  const made = model().history.present;
  // Anything done, undone or shown since: Undo would take back something else, so it goes.
  const stop = workspaceStore.subscribe(({ history }) => {
    if (history.present !== made) offers.end();
  });
  offers.make({
    text: count === 1 ? m.offer_pages_one() : m.offer_pages({ count }),
    undo: () => {
      stop();
      undo();
      // The line went with the focus in it: it goes to the grid's own place for it.
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(
            '[role="option"][tabindex="0"], [data-pocket-pages] [data-cell][tabindex="0"]',
          )
          ?.focus({ preventScroll: true }),
      );
    },
    end: stop,
  });
}

/** Each page copied right after itself, as a page of its own (DSN-168); the copies are selected. */
export async function duplicate(): Promise<void> {
  const result = await duplicatePagesInPlace(targets());
  if (result.ok) select(result.pages);
  else if (result.code === 'none-opened') pagesUi.set({ notice: { kind: 'duplicate-failed' } });
}

/** The pages copied into a new document, which the mode then shows. */
export function extract(): void {
  const doc = activeDocument(model().workspace);
  if (doc === undefined) return;
  extractPages(targets(), { title: m.pages_extract_title({ title: doc.title }), keep: true });
}

/**
 * Where an insert lands: after the focused or last selected page and those selected right after
 * it, else at the document's end.
 */
export function insertPlace(): Place | undefined {
  const ws = model().workspace;
  return insertionTarget(ws, targets(), selectionSnapshot().focused, {
    document: ws.activeDocument ?? undefined,
  });
}

/**
 * One blank page at `place`, as large as the page before it; it is selected (DSN-166). Given up by
 * `signal` it comes to nothing, and nothing is said.
 */
export async function insertBlank(place: Place, signal?: AbortSignal): Promise<void> {
  const result = await insertBlankPage(place, { signal });
  if (signal?.aborted === true) return;
  if (!result.ok && result.code === 'none-opened') {
    pagesUi.set({ notice: { kind: 'insert-failed', name: m.pages_insert_blank() } });
  }
}

/**
 * Every page of the PDFs `files` at `place`, and a page for each photo among them (DSN-189), as one
 * step; the inserted pages are selected. `signal` as for `insertBlank`.
 */
export async function insertFiles(
  files: readonly File[],
  place: Place,
  signal?: AbortSignal,
): Promise<void> {
  if (files.length === 0) return;
  const { files: pdfs, unread } = await withPhotosAsPdf(files);
  const isLeft = () => signal?.aborted === true;
  if (isLeft()) return;
  const { skipped } = await insertPdfPages(pdfs, place, { signal });
  if (isLeft()) return;
  // A file that asked for a password and was skipped is not a failure to report.
  const failed = unread[0] ?? skipped?.find((s) => s.error.code !== 'password-cancelled');
  if (failed !== undefined) pagesUi.set({ notice: { kind: 'insert-failed', name: failed.name } });
}

/** Whether a step can be undone here: one is there, and undoing it leaves a document open. */
export function canUndo(history = model().history): boolean {
  const before = history.past[history.past.length - 1];
  return before !== undefined && before.workspace.documentOrder.length > 0;
}

export function undo(): void {
  if (canUndo()) model().undo();
}

/** Pages a step brings back are selected, as they were when it was made: the next insert follows. */
export function redo(): void {
  const before = activeDocument(model().workspace);
  model().redo();
  const now = activeDocument(model().workspace);
  if (now === undefined || now.id !== before?.id) return;
  const had = new Set(before.pages.map((p) => p.id));
  const came = now.pages.flatMap((p) => (had.has(p.id) ? [] : [p.id]));
  if (came.length > 0) select(came);
}
