/**
 * The files on the opening screen (DSN-137): the open documents, the one shown last first, then
 * the recent files by when they were opened. An open document is one sheet with its Recents entry;
 * one that is no file there (the sample, pages extracted from a file) has a sheet of its own while
 * it is open, so nothing that is open is ever out of reach.
 */
import { type RecentEntry, recentOf, SAMPLE_TITLES } from '@pdf-editor/app-core/files';
import { isInFile, type SavedState } from '@pdf-editor/app-core/save';
import type { DocumentId, Workspace } from '@pdf-editor/app-core/workspace';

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
  /** It is open with changes its file does not hold. */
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
  const rest = recents.flatMap((entry): HomeFile[] =>
    shown.has(entry.id)
      ? []
      : [
          {
            id: entry.id,
            name: documentName(entry.name),
            pages: entry.pages,
            openedAt: entry.openedAt,
            locked: entry.locked === true,
            changed: false,
            entry,
          },
        ],
  );
  return [...open, ...rest];
}
