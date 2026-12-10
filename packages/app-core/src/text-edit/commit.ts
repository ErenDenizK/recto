/**
 * A text edit as a history entry (spec §2.2, §2.5; the old app's `text-edit/actions.ts`): the
 * edit is applied through this core (`apply.ts`) inside the edit runner's queue, so it never
 * interleaves with a replay, an annotation edit or a save, and committed as one labelled history
 * entry with its replay-required inverse. Undo and redo, a closed document brought back and a
 * restored session then replay it through the runner (`annotations/edit-runner.ts`). The label
 * is the app's words for the outcome (`outcomeOf`, the paragraph's honesty). Never rejects.
 */
import { noteExecuted, runAction } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import type { ParagraphEditApplied, TextEditApplied, TextEditFailed } from './apply';
import type { TextEditEngine } from './pages';

/** What `applyRunEdit`, `applyParagraphEdit` and `moveParagraph` answer. */
export type AppliedTextEdit = TextEditApplied | ParagraphEditApplied;

/**
 * Runs `apply` (one of `applyRunEdit`, `applyParagraphEdit`, `moveParagraph` on the engine it is
 * given) in the edit runner's queue and commits what it wrote as one history entry labelled
 * `label`. Answers the applied edit once it is in the history; a failed apply as it failed
 * (nothing was written); and a failure when the history moved while the edit ran (an undo
 * meanwhile), in which case the edit was taken back.
 */
export async function commitTextEdit<A extends AppliedTextEdit>(
  apply: (engine: TextEditEngine) => Promise<A>,
  label: (applied: Extract<A, { ok: true }>) => string,
): Promise<A | TextEditFailed> {
  const run: { applied?: A } = {};
  try {
    const committed = await runAction(async () => {
      const applied = await apply(getEngineService());
      run.applied = applied;
      if (!applied.ok) return undefined;
      noteExecuted(applied.edit);
      const done = applied as Extract<A, { ok: true }>;
      return { edits: [applied.edit], label: label(done), value: true };
    });
    if (committed === true && run.applied !== undefined) return run.applied;
  } catch (error) {
    return { ok: false, error };
  }
  if (run.applied !== undefined && !run.applied.ok) return run.applied;
  return { ok: false, error: new Error('The history moved while the text edit ran') };
}
