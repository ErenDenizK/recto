/**
 * The files on the opening screen (DSN-137): the open documents, the one shown last first, then
 * the recent files by when they were opened. An open document is one sheet with its Recents entry;
 * one that is no file there (the sample, pages extracted from a file) has a sheet of its own while
 * it is open, so nothing that is open is ever out of reach. So has work kept here that is not open
 * and in no file (DSN-150), where the list has no sheet for its file.
 */
import { type RecentEntry, recentOf, SAMPLE_TITLES } from '@pdf-editor/app-core/files';
import { isInFile, type SavedState } from '@pdf-editor/app-core/save';
import type { DocumentId, Workspace } from '@pdf-editor/app-core/workspace';

import type { WaitingFile } from './session';
import { documentName } from './words';

export interface HomeFile {
  /** Its Recents entry's id, or the document's when it has none: its cover's name too. */
  readonly id: string;
  /** As a person reads it, without `.pdf`. */
  readonly name: string;
  readonly pages?: number | undefined;
  readonly openedAt?: number | undefined;
  /** It asks for a password: its first page is not shown (DSN-133). */
  readonly locked: boolean;
  /** The open document it is. */
  readonly open?: DocumentId | undefined;
  /** It is not open, and changes of it are kept here: opening it brings those back (DSN-150). */
  readonly waiting?: WaitingFile | undefined;
  /** It has changes its file does not hold. */
  readonly changed: boolean;
  readonly entry?: RecentEntry | undefined;
}

/** Whether document `id` is the sample as the app opened it. */
export function isSample(ws: Workspace, id: DocumentId): boolean {
  const ref = ws.documents[id]?.pages[0]?.ref;
  const name = ref?.kind === 'source' ? ws.sources[ref.source]?.name : undefined;
  return Object.values(SAMPLE_TITLES).some((title) => name?.startsWith(title) === true);
}

export function homeFiles(
  ws: Workspace,
  recents: readonly RecentEntry[],
  marks: SavedState['marks'],
  waiting: readonly WaitingFile[] = [],
): HomeFile[] {
  const shown = new Set<string>();
  const open = ws.documentOrder.flatMap((id): HomeFile[] => {
    const doc = ws.documents[id];
    if (doc === undefined) return [];
    const entry = recentOf(id);
    const first = doc.pages[0]?.ref;
    // The same file opened twice (it changed on the disk): the second stands on its own.
    const own = entry === undefined || shown.has(entry.id) ? undefined : entry;
    if (own !== undefined) shown.add(own.id);
    return [
      {
        id: own?.id ?? id,
        name: doc.title,
        pages: doc.pages.length,
        locked: first?.kind === 'source' && ws.sources[first.source]?.flags.encrypted === true,
        open: id,
        changed: !isInFile(ws, id, marks),
        entry: own,
      },
    ];
  });
  // Kept changes stand on the sheet of their file; where that is taken (the file was opened again
  // as it is on the disk) or gone from the list, on one of their own, before the files.
  const kept = new Map<string, WaitingFile>();
  const alone: HomeFile[] = [];
  for (const file of waiting) {
    if (ws.documents[file.id] !== undefined) continue;
    const { id, title, pages, locked } = file;
    const entry = recents.find(
      (one) =>
        !shown.has(one.id) &&
        !kept.has(one.id) &&
        one.name === file.file?.name &&
        one.size === file.file.size,
    );
    if (entry === undefined) {
      alone.push({ id, name: title, pages, locked, changed: true, waiting: file });
    } else kept.set(entry.id, file);
  }
  const rest = recents.flatMap((entry): HomeFile[] =>
    shown.has(entry.id)
      ? []
      : [
          {
            id: entry.id,
            name: documentName(entry.name),
            pages: kept.get(entry.id)?.pages ?? entry.pages,
            openedAt: entry.openedAt,
            locked: entry.locked === true,
            changed: kept.has(entry.id),
            waiting: kept.get(entry.id),
            entry,
          },
        ],
  );
  return [...open, ...alone, ...rest];
}
