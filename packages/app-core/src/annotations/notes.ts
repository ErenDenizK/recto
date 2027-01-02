/**
 * Which steps of the history are about notes (/Text annotations, DSN-184), so that the reading
 * mode's keys take those back and nothing else, as they do for text marks (`isTextMarkStep`).
 */
import type { EngineEdit, Workspace } from '@pdf-editor/document-model';
import type { Annotation } from '@pdf-editor/engine';

/** The id of a note made here begins with this: the engine draws those in Recto's look (PF-50). */
export { NOTE_ID_PREFIX } from '@pdf-editor/engine/note-appearance';

/** Whether `edit` makes, changes or deletes a note. */
function onNote(edit: EngineEdit): boolean {
  // A delete names only the id; what it took away is in its inverse.
  const from = edit.kind === 'annotation.delete' ? edit.inverse : edit;
  if (from?.kind !== 'annotation.create' && from?.kind !== 'annotation.update') return false;
  return (from.payload as { annotation?: Annotation }).annotation?.kind === 'text';
}

/** Whether the step from `before` to `after` made, changed or deleted notes and nothing else. */
export function isNoteStep(before: Workspace, after: Workspace): boolean {
  const had = new Set(before.engineEdits.map((edit) => edit.id));
  const more = after.engineEdits.filter((edit) => !had.has(edit.id));
  return (
    more.length > 0 &&
    after.engineEdits.length === before.engineEdits.length + more.length &&
    more.every(onNote)
  );
}
