/**
 * Which history steps the edit mode's undo and redo walk (DSN-109): content edits only, so they
 * never close or reopen the document an open was. Apart from the rail's tools (`tools.ts`), which
 * bring the desktop's glass: the phone's text tool needs the editor without it (DSN-174).
 */
import type { WorkspaceState } from '@pdf-editor/app-core/workspace';

type History = WorkspaceState['history'];
type Entry = History['present'];

/** Whether the step from `a` to `b` changed content and nothing else of the documents' set. */
function contentStep(a: Entry, b: Entry): boolean {
  const before = a.workspace;
  const after = b.workspace;
  const docs = (w: typeof before) => Object.keys(w.documents).sort().join('\n');
  if (docs(before) !== docs(after)) return false;
  const ids = (w: typeof before) => w.engineEdits.map((edit) => edit.id).join('\n');
  return ids(before) !== ids(after);
}

/** Undo can take back the present step: a content edit (never the open of a document). */
export function canUndoEdit(history: History): boolean {
  const previous = history.past[history.past.length - 1];
  return previous !== undefined && contentStep(previous, history.present);
}

/** Redo can bring back the next step: a content edit. */
export function canRedoEdit(history: History): boolean {
  const next = history.future[0];
  return next !== undefined && contentStep(history.present, next);
}
