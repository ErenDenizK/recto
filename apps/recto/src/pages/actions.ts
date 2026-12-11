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
import {
  deletePages,
  duplicatePagesInPlace,
  extractPages,
  insertionTarget,
  insertPdfPages,
  pageSelectionStore,
  rotatePages,
  selectionSnapshot,
  targetPages,
} from '@pdf-editor/app-core/pages';
import { activeDocument, type PageId, workspaceStore } from '@pdf-editor/app-core/workspace';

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

/** Deletes the pages; a document keeps one page, and the line says so. */
export function remove(): void {
  const result = deletePages(targets());
  if (!result.ok && result.code === 'every-page') pagesUi.set({ notice: { kind: 'every-page' } });
}

/** Each page copied right after itself; the copies are selected. */
export function duplicate(): void {
  const result = duplicatePagesInPlace(targets());
  if (result.ok) select(result.pages);
}

/** The pages copied into a new document, which the mode then shows. */
export function extract(): void {
  const doc = activeDocument(model().workspace);
  if (doc === undefined) return;
  extractPages(targets(), { title: m.pages_extract_title({ title: doc.title }), keep: true });
}

/** Where an insert lands: after the focused or last selected page, else at the document's end. */
export function insertPlace(): Place | undefined {
  const ws = model().workspace;
  return insertionTarget(ws, targets(), selectionSnapshot().focused, {
    document: ws.activeDocument ?? undefined,
  });
}

/** Every page of the PDFs `files` at `place`, as one step; the inserted pages are selected. */
export async function insertFiles(files: readonly File[], place: Place): Promise<void> {
  if (files.length === 0) return;
  const result = await insertPdfPages(files, place);
  // A file that asked for a password and was skipped is not a failure to report.
  const failed = result.skipped?.find((s) => s.error.code !== 'password-cancelled');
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

export function redo(): void {
  model().redo();
}
