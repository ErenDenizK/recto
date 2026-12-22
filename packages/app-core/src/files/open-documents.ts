/**
 * The one way the app opens files the person chose (picker, drop, a Recents row): opens them
 * as documents through the workspace and records each opened file in Recents with its name,
 * size, page count and, where the browser gave one, its file handle. The sample stays out of
 * Recents (`isSampleFile`).
 *
 * Ported from the old app's `rememberOpened` (`commands/app-commands.ts`); the document's save
 * handle (`rememberDocumentHandle`) belongs to the save lane, which reads `fileHandleOf`.
 */
import type { DocumentId } from '@pdf-editor/document-model';

import { type OpenFilesReport, workspaceStore } from '../workspace/workspace-store';
import { fileHandleOf } from './open-files';
import { type RecentEntry, recentsStore, recordRecent } from './recents';
import { isSampleFile } from './sample';

/** The Recents entry each open document was recorded as, for its cover. */
const entryOf = new Map<DocumentId, string>();

/**
 * The Recents entry of an open document: the one recorded as it was opened, or, for a document
 * the session brought back, the newest with its file's name. Undefined for the sample and once
 * the entry has gone.
 */
export function recentOf(id: DocumentId, fileName: string): RecentEntry | undefined {
  const { entries } = recentsStore.getState();
  const recorded = entryOf.get(id);
  return recorded === undefined
    ? entries.find((entry) => entry.name === fileName)
    : entries.find((entry) => entry.id === recorded);
}

export async function openDocuments(
  files: readonly File[],
  options: {
    /** The Recents entry these files were reopened from: it moves rather than doubles. */
    readonly replaces?: string;
  } = {},
): Promise<OpenFilesReport> {
  const report = await workspaceStore.getState().openFiles(files);
  // Matched to the files by name, in order.
  const unused = [...files];
  const records: Promise<unknown>[] = [];
  for (const { name, documentId } of report.opened) {
    const index = unused.findIndex((file) => file.name === name);
    const [file] = unused.splice(index < 0 ? 0 : index, 1);
    if (file === undefined || isSampleFile(file)) continue;
    const handle = fileHandleOf(file);
    const pages = workspaceStore.getState().workspace.documents[documentId]?.pages.length;
    records.push(
      recordRecent({
        name: file.name,
        size: file.size,
        ...(pages === undefined ? {} : { pages }),
        ...(handle === undefined ? {} : { handle }),
        ...(options.replaces === undefined ? {} : { replaces: options.replaces }),
      }).then((entry) => {
        if (entry !== null) entryOf.set(documentId, entry.id);
      }),
    );
  }
  await Promise.all(records);
  return report;
}
