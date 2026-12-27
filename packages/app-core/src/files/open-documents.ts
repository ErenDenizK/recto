/**
 * The one way the app opens files the person chose (picker, drop, a Recents row): opens them
 * as documents through the workspace and records each opened file in Recents with its name,
 * size, page count and, where the browser gave one, its file handle. The sample stays out of
 * Recents (`isSampleFile`), and so does a document made of photos, which is in no file yet.
 *
 * With documents open already (DSN-137), a file that is one of them is shown again rather than
 * opened a second time, so its unsaved work is what the person finds; and the first document of
 * the files opened is the one shown, with its own undo steps (`focusDocument`).
 *
 * Each document keeps the handle of the file it was read from, for Save, and which opening of its
 * Recents entry that was: after a reload the handle is found there, and only while the entry
 * still holds that one (another file of the same name and size takes the entry over).
 *
 * Ported from the old app's `rememberOpened` (`commands/app-commands.ts`).
 */
import type { DocumentId } from '@pdf-editor/document-model';

import { whenIdle } from '../annotations/edit-runner';
import { isOtherFile, rememberDocumentHandle } from '../save/save';
import { inNoFile, originOf, rememberOpening } from '../save/saved-marks';
import { type OpenFilesReport, workspaceStore } from '../workspace/workspace-store';
import { fileHandleOf } from './open-files';
import { openingOf, type RecentEntry, recentsStore, recordRecent } from './recents';
import { isMadeFile } from './photos';
import { isSampleFile } from './sample';

/** The Recents entry each open document was recorded as, for its cover. */
const entryOf = new Map<DocumentId, string>();

/**
 * The Recents entry of an open document: the one recorded as it was opened, or, for a document
 * the session brought back, the one of its file (its name and size). Undefined for a document that
 * is no file's (the sample, extracted pages) and once the entry has gone.
 */
export function recentOf(id: DocumentId): RecentEntry | undefined {
  const { entries } = recentsStore.getState();
  const recorded = entryOf.get(id);
  if (recorded !== undefined) return entries.find((entry) => entry.id === recorded);
  const ws = workspaceStore.getState().workspace;
  const origin = originOf(ws, id);
  const source = origin === undefined ? undefined : ws.sources[origin];
  return entries.find((entry) => entry.name === source?.name && entry.size === source.byteLength);
}

/** The open document that is `file` as it is on the disk now, if one is. */
async function openAs(file: File): Promise<DocumentId | undefined> {
  const { workspace: ws, files } = workspaceStore.getState();
  for (const id of ws.documentOrder) {
    const origin = originOf(ws, id);
    const facts = origin === undefined ? undefined : files[origin];
    if (
      facts?.name === file.name &&
      facts.size === file.size &&
      facts.lastModified === file.lastModified &&
      !(await isOtherFile(id, fileHandleOf(file)))
    ) {
      return id;
    }
  }
  return undefined;
}

export async function openDocuments(
  files: readonly File[],
  options: {
    /** The Recents entry these files were reopened from: it moves rather than doubles. */
    readonly replaces?: string;
    /** Aborted when the person gave the opening up: nothing is added, shown or recorded. */
    readonly signal?: AbortSignal | undefined;
  } = {},
): Promise<OpenFilesReport> {
  const open = await Promise.all(
    files.map(async (file) => ({ file, documentId: await openAs(file) })),
  );
  const unused = open.flatMap(({ file, documentId }) => (documentId === undefined ? [file] : []));
  // A mark being made lands on its own document before another one is shown.
  const report = await workspaceStore.getState().openFiles(unused, {
    ready: whenIdle,
    signal: options.signal,
  });
  if (report.opened.length === 0) await whenIdle();
  // Given up while it ran: one of them that was open already is not brought up either.
  if (options.signal?.aborted === true && report.opened.length === 0) return report;
  const records: Promise<unknown>[] = [];
  for (const { file, documentId } of report.opened) {
    if (isSampleFile(file)) continue;
    if (isMadeFile(file)) {
      inNoFile(documentId);
      continue;
    }
    const handle = fileHandleOf(file);
    rememberDocumentHandle(documentId, handle);
    const { documents, sources } = workspaceStore.getState().workspace;
    const pages = documents[documentId]?.pages;
    const first = pages?.[0]?.ref;
    const locked = first?.kind === 'source' && sources[first.source]?.flags.encrypted === true;
    records.push(
      recordRecent({
        name: file.name,
        size: file.size,
        locked,
        ...(pages === undefined ? {} : { pages: pages.length }),
        ...(handle === undefined ? {} : { handle }),
        ...(options.replaces === undefined ? {} : { replaces: options.replaces }),
      }).then((entry) => {
        if (entry === null) return;
        entryOf.set(documentId, entry.id);
        if (handle !== undefined) rememberOpening(documentId, openingOf(entry));
      }),
    );
  }
  const shown = open.flatMap(({ file, documentId }) =>
    documentId === undefined ? [] : [{ name: file.name, documentId, file }],
  );
  const opened = [...report.opened, ...shown];
  if (opened[0] !== undefined) workspaceStore.getState().focusDocument(opened[0].documentId);
  await Promise.all(records);
  return { ...report, opened };
}
