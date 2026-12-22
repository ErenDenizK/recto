/**
 * Applying text edits (spec §2.5, craft §4.4, TXT-24): one `text.edit` (a run) or
 * `text.editParagraph` (a paragraph, a paragraph moved or restyled) engine edit, executed on the open
 * source and verified by read-back in the engine, then the page invalidated so views and run
 * references read it again. Each applied edit comes back as the record history keeps:
 *
 * - `edit`: the edit as applied, its payload carrying what replay needs (the tier, the bundled
 *   face, the size, the layout written) and the outcome the export summary discloses (honesty,
 *   substituted characters);
 * - `edit.inverse`: a `replayRequired` edit. PDFium cannot restore a content stream, so undo is
 *   "reopen the source's original bytes (`EngineService.reopenSource`) and replay the edits that
 *   remain" (`replayEngineEdits`); a replay re-checks the run's text and writes the same bytes.
 *
 * The old app ran these through its edit runner, which serialised them with annotation edits
 * and export and kept the history. Here `commitTextEdit` (`commit.ts`) runs them in the
 * annotations core's edit runner and records them; called alone, these only write. Never
 * rejects.
 */
import type { EngineEdit } from '@pdf-editor/document-model';
import {
  type AppliedEdit,
  applyEngineEditWithResult,
  type EditTarget,
  type LocatedRun,
  type ParagraphBlock,
  type ParagraphEdit,
  type ParagraphEditRefusal,
  type ParagraphEditResult,
  type ParagraphFrameRefusal,
  type ParagraphRestyle,
  type ParagraphStyleRefusal,
  paragraphEditPayloadOf,
  textEditError,
  type TextEditFailure,
  textEditFailureReason,
  textEditPayloadOf,
  type TextEditResult,
} from '@pdf-editor/engine/client';

import type { EditRange, FitChoice } from './model';
import type { TextEditEngine } from './pages';

/** A failed edit: nothing was written. */
export interface TextEditFailed {
  readonly ok: false;
  /** The engine's reason (`stale-run`: the page changed since it was read; locate again). */
  readonly reason?: TextEditFailure;
  /** A paragraph edit's refusal (`off-page`, `in-form`, `move-clipped`…), when it gave one. */
  readonly refusal?: ParagraphEditRefusal | ParagraphFrameRefusal | ParagraphStyleRefusal;
  readonly error: unknown;
}

export type TextEditApplied =
  | { readonly ok: true; readonly edit: EngineEdit; readonly result: TextEditResult }
  | TextEditFailed;

export type ParagraphEditApplied =
  | { readonly ok: true; readonly edit: EngineEdit; readonly result: ParagraphEditResult }
  | TextEditFailed;

/**
 * What a recorded `text.edit` payload adds: the result's honesty and whether it fell back
 * (the old edit runner's `RecordedTextEditOutcome`; ignored on replay).
 */
export interface RecordedTextEditOutcome {
  readonly honesty: TextEditResult['honesty'];
  readonly fellBack: boolean;
}

/** What a recorded `text.editParagraph` payload adds: its honesty and substituted characters. */
export interface RecordedParagraphEditOutcome {
  readonly honesty: ParagraphEditResult['honesty'];
  readonly substitutions: readonly { readonly char: string; readonly font: string }[];
}

/** The applied edit with its outcome in the payload and its inverse (what history records). */
function recorded(applied: AppliedEdit): EngineEdit {
  const payload = applied.applied.payload as Record<string, unknown>;
  let outcome: RecordedTextEditOutcome | RecordedParagraphEditOutcome | undefined;
  if (applied.textEdit) {
    outcome = { honesty: applied.textEdit.honesty, fellBack: applied.textEdit.fellBack };
  } else if (applied.paragraphEdit) {
    outcome = {
      honesty: applied.paragraphEdit.honesty,
      substitutions: applied.paragraphEdit.substitutions.map(({ char, font }) => ({ char, font })),
    };
  }
  return {
    ...applied.applied,
    payload: { ...payload, ...outcome },
    inverse: applied.inverse,
  };
}

/**
 * Runs one text engine edit on its source and invalidates its page (text first, then the
 * page, whose revision bump makes views and run references read again). Also what a runner
 * calls to redo a recorded edit. Rejects with the engine's error; nothing is written then
 * (the engine verifies before it commits).
 */
export async function executeTextEdit(
  engine: TextEditEngine,
  edit: EngineEdit,
): Promise<AppliedEdit> {
  // One adapter answers both (engine-service.ts): the content editor is the text editor.
  const target: EditTarget = await engine.editor();
  const applied = await applyEngineEditWithResult(target, edit);
  engine.invalidatePageText(edit.source, edit.pageIndex);
  engine.invalidatePage(edit.source, edit.pageIndex);
  return applied;
}

async function failed(error: unknown): Promise<TextEditFailed> {
  const reason = textEditFailureReason(error);
  // The paragraph refusal parser is on the engine's barrel, which paragraph editing has
  // loaded already (`paragraphLayout`).
  const refusal = (await import('@pdf-editor/engine')).paragraphRefusalReason(error);
  return {
    ok: false,
    ...(reason === undefined ? {} : { reason }),
    ...(refusal === undefined ? {} : { refusal }),
    error,
  };
}

/** A new edit id (the history's identity of the edit; its inverse is `<id>:undo`). */
function newId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Replaces `range` of a located run (`editRange`, `runCommitPlan`) with `fit`. Tier `auto` (the
 * default): the document's font when it takes the text and reads back, else a bundled face
 * (the result says which, and `fellBack`). Tier 2 when the font must not change: the edit
 * fails instead of falling back (replace-all without `allowFallback`).
 */
export async function applyRunEdit(
  engine: TextEditEngine,
  run: LocatedRun,
  range: EditRange,
  fit: FitChoice,
  tier: 'auto' | 2 = 'auto',
): Promise<TextEditApplied> {
  try {
    const applied = await executeTextEdit(engine, runEdit(run, range, fit, tier));
    if (!applied.textEdit) throw new Error('The engine returned no text edit result');
    return { ok: true, edit: recorded(applied), result: applied.textEdit };
  } catch (error) {
    return failed(error);
  }
}

/** The engine edit `applyRunEdit` makes. */
export function runEdit(
  run: LocatedRun,
  range: EditRange,
  fit: FitChoice,
  tier: 'auto' | 2 = 'auto',
): EngineEdit {
  return {
    id: newId(),
    source: run.source,
    pageIndex: run.pageIndex,
    kind: 'text.edit',
    payload: textEditPayloadOf({
      run,
      start: range.start,
      end: range.end,
      replacement: range.replacement,
      tier,
      fit,
    }),
  };
}

/**
 * Writes a paragraph edit (`paragraphCommitPlan`'s, with the layout the user saw) on the
 * paragraph's page.
 */
export async function applyParagraphEdit(
  engine: TextEditEngine,
  paragraph: ParagraphEdit,
): Promise<ParagraphEditApplied> {
  try {
    const applied = await executeTextEdit(engine, paragraphEdit(paragraph));
    if (!applied.paragraphEdit) throw new Error('The engine returned no paragraph edit result');
    return { ok: true, edit: recorded(applied), result: applied.paragraphEdit };
  } catch (error) {
    return failed(error);
  }
}

/** The engine edit `applyParagraphEdit` makes. */
export function paragraphEdit(paragraph: ParagraphEdit): EngineEdit {
  return {
    id: newId(),
    source: paragraph.ref.source,
    pageIndex: paragraph.ref.pageIndex,
    kind: 'text.editParagraph',
    payload: paragraphEditPayloadOf(paragraph),
  };
}

/** The paragraph edit that moves `block` by `d`. */
export const moveOf = (
  block: ParagraphBlock,
  d: { readonly dx: number; readonly dy: number },
): ParagraphEdit => ({
  ref: block.ref,
  text: block.text,
  caretSpan: { start: 0, end: 0 },
  frame: { dx: d.dx, dy: d.dy },
});

/** The paragraph edit that gives `block` the style `change`. */
export const restyleOf = (block: ParagraphBlock, change: ParagraphRestyle): ParagraphEdit => ({
  ref: block.ref,
  text: block.text,
  caretSpan: { start: 0, end: 0 },
  restyle: change,
});

/**
 * Moves a paragraph by `d` points of unrotated user space (TXT-24: the writer translates its
 * objects and never writes the lines again). `revision` is the page revision the block was
 * read at: a page that changed since refuses it (`stale-run`). Keep the move on the page
 * with `clampMove` first; the writer refuses text off the page.
 */
export async function moveParagraph(
  engine: TextEditEngine,
  block: ParagraphBlock,
  revision: number,
  d: { readonly dx: number; readonly dy: number },
): Promise<ParagraphEditApplied> {
  if (engine.pageRevision(block.ref.source, block.ref.pageIndex) !== revision) {
    return failed(textEditError('stale-run', 'The page changed since the paragraph was read'));
  }
  return applyParagraphEdit(engine, moveOf(block, d));
}

/**
 * Restyles a whole paragraph (PF-33): its colour, a synthetic bold, a synthetic slant, set on
 * its own objects with no reflow. The paragraph is the one on the page now (a typed draft not
 * yet written keeps its ref: a style change moves no object and changes no text).
 */
export function styleParagraph(
  engine: TextEditEngine,
  block: ParagraphBlock,
  change: ParagraphRestyle,
): Promise<ParagraphEditApplied> {
  return applyParagraphEdit(engine, restyleOf(block, change));
}

/** The move cut so `box` stays inside `crop` (the page's CropBox, user space; TXT-24). */
export function clampMove(
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  crop: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  d: { readonly dx: number; readonly dy: number },
): { readonly dx: number; readonly dy: number } {
  const within = (value: number, low: number, high: number) =>
    low > high ? 0 : Math.min(high, Math.max(low, value));
  return {
    dx: within(d.dx, crop.x - box.x, crop.x + crop.width - box.x - box.width),
    dy: within(d.dy, crop.y - box.y, crop.y + crop.height - box.y - box.height),
  };
}
