/**
 * Whose password a document has (PF-51). Apart from the save, which uses it (`export.ts`), as
 * waking a document asks too: its password is asked for with the document, not when it is saved.
 */
import type {
  DocumentId,
  PageRef,
  SourceFlags,
  SourceId,
  VirtualDocument,
  Workspace,
} from '@pdf-editor/document-model';

import { isBlankFile } from '../pages/blank-file';
import { copiedFlags, originalOf, type SourceRef } from '../pages/copied-from';
import { documentSources, workspaceStore } from '../workspace/workspace-store';
import { originOf } from './saved-marks';

const ofSource = (ref: PageRef): ref is SourceRef => ref.kind === 'source';

/** The file a page began in: through copies (DSN-168) and an extract's own sources (DSN-137). */
export function fileOf(ref: SourceRef): SourceId {
  const from = originalOf(ref);
  const bytes = workspaceStore.getState().files[from.source]?.bytes;
  if (bytes === undefined) return from.source;
  const taken = originalOf({ ...from, source: bytes });
  return taken.source === bytes ? from.source : fileOf(taken);
}

export const flagsOf = (ws: Workspace, source: SourceId): SourceFlags | undefined =>
  ws.sources[source]?.flags ?? copiedFlags(source);

/** Whether a source asked for a password; one that only restricts what may be done did not. */
export function asksPassword(ws: Workspace, source: SourceId): boolean {
  const flags = flagsOf(ws, source);
  return flags?.encrypted === true && flags.passwordProtected !== false;
}

/**
 * The file pages taken out into a document of their own came from, wherever they stand in it now:
 * its sources were made with it, and what was put into it since came after them. A blank page is
 * of no file.
 */
function takenFrom(ws: Workspace, doc: VirtualDocument): SourceId | undefined {
  const order = Object.keys(ws.sources);
  const age = (ref: SourceRef) => {
    const at = order.indexOf(originalOf(ref).source);
    return at < 0 ? order.indexOf(ref.source) : at;
  };
  const [first] = doc.pages
    .map((page) => page.ref)
    .filter(ofSource)
    .filter((ref) => !isBlankFile(ws.sources[originalOf(ref).source]))
    .sort((a, b) => age(a) - age(b));
  return first && fileOf(first);
}

/**
 * The file whose protection a save of document `id` carries, if it has one: the file the document
 * is, else the one its pages were taken out of. So a locked file stays locked whatever is added to
 * it, and an open one is never locked by what is.
 */
export function lockOf(ws: Workspace, id: DocumentId): SourceId | undefined {
  const doc = ws.documents[id];
  const file = originOf(ws, id) ?? (doc && takenFrom(ws, doc));
  return file !== undefined && flagsOf(ws, file)?.encrypted === true ? file : undefined;
}

/** What must be open for document `id` to be shown and saved: its pages' sources, and its lock's. */
export function neededSources(ws: Workspace, id: DocumentId): readonly SourceId[] {
  const doc = ws.documents[id];
  if (doc === undefined) return [];
  const lock = lockOf(ws, id);
  return [...new Set([...documentSources(doc), ...(lock === undefined ? [] : [lock])])];
}
