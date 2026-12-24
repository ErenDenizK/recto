/**
 * A text edit as a history entry (spec §2.2, §2.5; the old app's `text-edit/actions.ts`): the
 * edit is applied through this core (`apply.ts`) inside the edit runner's queue, so it never
 * interleaves with a replay, an annotation edit or a save, and committed as one labelled history
 * entry with its replay-required inverse. Undo and redo, a closed document brought back and a
 * restored session then replay it through the runner (`annotations/edit-runner.ts`). The label
 * is the app's words for the outcome (`outcomeOf`, the paragraph's honesty). Never rejects.
 *
 * These are the only ways this core writes text for a caller: the writers of `apply.ts` are not
 * exported, so no edit reaches the engine without reaching the history (replace-all runs the
 * same way, `replace.ts`).
 */
import type { EngineEdit } from '@pdf-editor/document-model';
import type {
  LocatedRun,
  ParagraphBlock,
  ParagraphEdit,
  ParagraphRestyle,
  TextEditability,
} from '@pdf-editor/engine/client';

import { noteExecuted, runAction } from '../annotations/edit-runner';
import { getEngineService } from '../engine';
import {
  applyParagraphEdit,
  applyRunEdit,
  moveOf,
  moveParagraph,
  paragraphEdit,
  type ParagraphEditApplied,
  restyleOf,
  runEdit,
  styleParagraph,
  type TextEditApplied,
  type TextEditFailed,
} from './apply';
import { editRange, type EditRange, type FitChoice } from './model';
import type { TextEditEngine } from './pages';
import {
  paragraphCommitPlan,
  paragraphDraft,
  type ParagraphSession,
  paragraphVerdict,
  runCommitPlan,
  type RunSession,
} from './session';

/** What `applyRunEdit`, `applyParagraphEdit` and `moveParagraph` answer. */
type AppliedTextEdit = TextEditApplied | ParagraphEditApplied;

/** A style change that found nothing to change (PF-33): nothing written, no history step. */
function unchanged(applied: AppliedTextEdit): boolean {
  return applied.ok && 'restyled' in applied.result && applied.result.restyled !== undefined
    ? !applied.result.committed
    : false;
}

/**
 * Runs `apply` in the edit runner's queue and commits what it wrote as one history entry
 * labelled `label`; `coming` is the edit it will be (PF-39). Answers the applied edit once it is in
 * the history; a failed apply as it failed (nothing was written); and a failure when the history
 * moved while the edit ran (an undo meanwhile), in which case the edit was taken back.
 */
async function commitTextEdit<A extends AppliedTextEdit>(
  apply: (engine: TextEditEngine) => Promise<A>,
  label: (applied: Extract<A, { ok: true }>) => string,
  coming: () => EngineEdit,
): Promise<A | TextEditFailed> {
  const run: { applied?: A } = {};
  try {
    const committed = await runAction(
      async () => {
        const applied = await apply(getEngineService());
        run.applied = applied;
        if (!applied.ok || unchanged(applied)) return undefined;
        noteExecuted(applied.edit);
        const done = applied as Extract<A, { ok: true }>;
        return { edits: [applied.edit], label: label(done), value: true };
      },
      () => [coming()],
    );
    if (committed === true && run.applied !== undefined) return run.applied;
  } catch (error) {
    return { ok: false, error };
  }
  if (run.applied !== undefined && (!run.applied.ok || unchanged(run.applied))) {
    return run.applied;
  }
  return { ok: false, error: new Error('The history moved while the text edit ran') };
}

/** Replaces `range` of a located run with `fit` (`runCommitPlan`), as one history entry. */
export function commitRunEdit(
  run: LocatedRun,
  range: EditRange,
  fit: FitChoice,
  label: (applied: Extract<TextEditApplied, { ok: true }>) => string,
): Promise<TextEditApplied> {
  return commitTextEdit(
    (engine) => applyRunEdit(engine, run, range, fit),
    label,
    () => runEdit(run, range, fit),
  );
}

/** Writes a paragraph edit (`paragraphCommitPlan`'s), as one history entry. */
export function commitParagraphEdit(
  paragraph: ParagraphEdit,
  label: (applied: Extract<ParagraphEditApplied, { ok: true }>) => string,
): Promise<ParagraphEditApplied> {
  return commitTextEdit(
    (engine) => applyParagraphEdit(engine, paragraph),
    label,
    () => paragraphEdit(paragraph),
  );
}

/** Moves a paragraph read at page `revision` by `d` (`clampMove` first), as one history entry. */
export function commitParagraphMove(
  block: ParagraphBlock,
  revision: number,
  d: { readonly dx: number; readonly dy: number },
  label: (applied: Extract<ParagraphEditApplied, { ok: true }>) => string,
): Promise<ParagraphEditApplied> {
  return commitTextEdit(
    (engine) => moveParagraph(engine, block, revision, d),
    label,
    () => paragraphEdit(moveOf(block, d)),
  );
}

/** Restyles a whole paragraph (`styleParagraph`, PF-33), as one history entry. */
export function commitParagraphStyle(
  block: ParagraphBlock,
  change: ParagraphRestyle,
  label: (applied: Extract<ParagraphEditApplied, { ok: true }>) => string,
): Promise<ParagraphEditApplied> {
  return commitTextEdit(
    (engine) => styleParagraph(engine, block, change),
    label,
    () => paragraphEdit(restyleOf(block, change)),
  );
}

/**
 * The edit that leaving the paragraph editor would make now, for a page left with it open
 * (`beginTyping`, PF-39). Nobody can be asked then, so text that runs into what is below is
 * written over it: it is all there, and undo takes it back. `untold` when it cannot be written.
 */
export function typedParagraph(session: ParagraphSession): readonly EngineEdit[] | 'untold' {
  if (paragraphDraft(session) === undefined) return [];
  if (paragraphVerdict(session).kind === 'refused') return 'untold';
  const plan = paragraphCommitPlan(session, 'overlap');
  return plan.kind === 'commit' ? [paragraphEdit(plan.edit)] : 'untold';
}

/**
 * The same for the line editor. `check` is the engine's of the text as it is now; without one, the
 * last keys having just been typed, the engine says at the restore whether it can be written.
 */
export function typedRun(
  session: RunSession,
  check: TextEditability | undefined,
): readonly EngineEdit[] | 'untold' {
  const range = editRange(session.run, session.text);
  if (!range) return [];
  const plan = check === undefined ? undefined : runCommitPlan(session, check);
  if (plan?.kind === 'refused') return 'untold';
  return [runEdit(session.run, range, plan?.kind === 'commit' ? plan.fit : 'overflow')];
}
