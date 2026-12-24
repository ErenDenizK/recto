/**
 * An edit session's model, without its interface (craft spec §4.2, §4.7, §4.8): what the old
 * app's `TextEditor.tsx` and `ParagraphEditor.tsx` held in component state, as plain values
 * and functions. The interface keeps one session, replaces it on every key, and asks for the
 * plan when the user leaves the editor (Enter, a click outside).
 *
 * - **Run (line) session:** the line's text, the selection, the user's fit choice. The verdict
 *   and the fit come from `estimateEditability` on the run's analysis per keystroke and from
 *   the engine's `checkEditability` after a pause (the old app waited 300 ms) and before a
 *   commit; `runCommitPlan` says what leaving does.
 * - **Paragraph session:** the paragraph model (`ParagraphState`: text, styles, caret and
 *   selection), relaid on every text change (`relayout`) with the caret lines for drawing.
 *   `paragraphCommitPlan` applies the overflow policy: text that would leave the page is never
 *   written, text that runs into the content below asks first (tighten when that fits, or
 *   overlap). The preview (`renderParagraphPreview`, a dry run) stays with the interface, which
 *   draws it, and asks in the pause after typing whether the text can be written
 *   (`checkParagraph`).
 */
import type {
  LocatedRun,
  ParagraphBlock,
  ParagraphEdit,
  ParagraphEditRefusal,
  ParagraphLayoutAnalysis,
  TextEditability,
  TextEditQuery,
} from '@pdf-editor/engine';
import { faceFamilyName } from '@pdf-editor/engine/fonts';

import {
  type EditRange,
  editRange,
  type FitChoice,
  type FitState,
  fitStateOf,
  resolveFit,
  singleLine,
  type TextVerdict,
  verdictOf,
} from './model';
import type { TextEditPages } from './pages';
import {
  type CaretLine,
  caretLines,
  columnRight,
  initialState,
  type LayoutFunctions,
  moveTo,
  offsetAtPoint,
  originalStylesOf,
  type ParagraphRelayout,
  type ParagraphSetup,
  type ParagraphState,
  paragraphEdit,
  relayout,
  toTextSpace,
} from './paragraph-model';

// ---------------------------------------------------------------------------
// Run (line) session
// ---------------------------------------------------------------------------

export interface RunSession {
  readonly run: LocatedRun;
  /** The page revision the run was located at; a newer one makes the run stale. */
  readonly revision: number;
  /** The line as typed (one line: `singleLine`). */
  readonly text: string;
  /** UTF-16 offsets in `text`; a caret when equal. */
  readonly selection: { readonly start: number; readonly end: number };
  /** What the user chose when the text does not fit; null until asked. */
  readonly fit: FitChoice | null;
}

function clampSelection(text: string, s: { start: number; end: number }) {
  const start = Math.max(0, Math.min(s.start, text.length));
  return { start, end: Math.max(start, Math.min(s.end, text.length)) };
}

/** Opens a line editor on `run` with the selection (a caret at the click, `caretOffset`). */
export function openRunSession(
  run: LocatedRun,
  revision: number,
  selection: { readonly start: number; readonly end: number } = {
    start: run.text.length,
    end: run.text.length,
  },
): RunSession {
  return {
    run,
    revision,
    text: run.text,
    selection: clampSelection(run.text, selection),
    fit: null,
  };
}

/** The field's new value and selection (control characters become spaces: one line). */
export function setRunText(
  session: RunSession,
  text: string,
  selection: { readonly start: number; readonly end: number } = {
    start: text.length,
    end: text.length,
  },
): RunSession {
  const line = singleLine(text);
  return { ...session, text: line, selection: clampSelection(line, selection) };
}

/** Types `insert` over the selection, the caret after it. */
export function typeInRun(session: RunSession, insert: string): RunSession {
  const { start, end } = session.selection;
  const text = session.text.slice(0, start) + insert + session.text.slice(end);
  const caret = start + singleLine(insert).length;
  return setRunText(session, text, { start: caret, end: caret });
}

export function chooseFit(session: RunSession, fit: FitChoice): RunSession {
  return { ...session, fit };
}

/** The query `checkEditability` gets for the session (unchanged text: the whole line as is). */
export function runQuery(session: Pick<RunSession, 'run' | 'text'>): TextEditQuery {
  const range = editRange(session.run, session.text) ?? {
    start: 0,
    end: session.run.text.length,
    replacement: session.run.text,
  };
  return { run: session.run, ...range };
}

/**
 * The engine's check of the session's text (no change made): the verdict before typing (the
 * unchanged line) and after. Rejects as the engine does (`textEditFailureReason`).
 */
export async function checkRun(
  pages: TextEditPages,
  session: Pick<RunSession, 'run' | 'text'>,
  signal?: AbortSignal,
): Promise<TextEditability> {
  const editor = await pages.engine.textEditor();
  return editor.checkEditability(runQuery(session), signal ? { signal } : {});
}

/** What leaving the line editor does with a check of the session's current text. */
export type RunCommitPlan =
  /** Nothing changed: close. */
  | { readonly kind: 'unchanged' }
  /** The text cannot be written: say why, keep the editor open. */
  | { readonly kind: 'refused'; readonly verdict: TextVerdict }
  /** Wider than the free space and no applicable choice yet: ask (keep, shrink, overflow). */
  | { readonly kind: 'choose-fit'; readonly fit: FitState }
  | { readonly kind: 'commit'; readonly range: EditRange; readonly fit: FitChoice };

/** `check` must be of the session's current text (`checkRun`, or `estimateEditability`). */
export function runCommitPlan(session: RunSession, check: TextEditability): RunCommitPlan {
  const range = editRange(session.run, session.text);
  if (!range) return { kind: 'unchanged' };
  if (check.honesty === 'not-editable') return { kind: 'refused', verdict: verdictOf(check) };
  const state = fitStateOf(check);
  const fit = resolveFit(state, session.fit);
  if (fit === null) {
    // No fit report for an editable check: nothing to choose from, so it does not fit (the
    // old editor's "does not fit" message).
    return state
      ? { kind: 'choose-fit', fit: state }
      : { kind: 'refused', verdict: { kind: 'refused', reason: 'does-not-fit', missing: [] } };
  }
  return { kind: 'commit', range, fit };
}

// ---------------------------------------------------------------------------
// Paragraph session
// ---------------------------------------------------------------------------

export interface ParagraphSession {
  readonly block: ParagraphBlock;
  /** The page revision the paragraph was detected at; a newer one makes it stale. */
  readonly revision: number;
  readonly analysis: ParagraphLayoutAnalysis;
  readonly setup: ParagraphSetup;
  readonly fns: LayoutFunctions;
  /** Text, per-character styles, caret and selection. */
  readonly state: ParagraphState;
  /** The layout of `state.text` and the overflow policy's decision on it. */
  readonly laid: ParagraphRelayout;
  /** Per laid-out line, the x of every caret position (paragraph text space). */
  readonly lines: readonly CaretLine[];
}

export type ParagraphOpen =
  | { readonly ok: true; readonly session: ParagraphSession }
  /** Paragraph mode refused: the line editor may still edit the run that was hit. */
  | { readonly ok: false; readonly refusal: ParagraphEditRefusal };

/**
 * Opens the paragraph editor on `block` (detected at page `revision`): its layout analysis
 * (asked once per paragraph and revision) and the layout functions, the caret at `caret` in
 * `block.text` or nearest to `point` (unrotated user space). Rejects as the engine does.
 */
export async function openParagraphSession(
  pages: TextEditPages,
  block: ParagraphBlock,
  revision: number,
  at: { readonly caret: number } | { readonly point: { readonly x: number; readonly y: number } },
): Promise<ParagraphOpen> {
  const [analysis, fns, blocks] = await Promise.all([
    pages.paragraphLayout(block.ref, revision),
    pages.engine.paragraphLayout(),
    pages.pageParagraphs(block.ref.source, block.ref.pageIndex),
  ]);
  if (analysis.refusal) return { ok: false, refusal: analysis.refusal };
  const { measure } = analysis.input;
  const right = columnRight(block, blocks, measure.right);
  const setup: ParagraphSetup = {
    block,
    input: { ...analysis.input, measure: { ...measure, right } },
    paragraphGap: analysis.paragraphGap,
    gapBelow: analysis.gapBelow,
    pageRoom: analysis.pageRoom,
  };
  let state = initialState(setup.input, 'caret' in at ? at.caret : 0);
  let laid = relayout(fns, setup, state);
  let lines = caretLines(setup, state, laid.layout);
  if ('point' in at) {
    state = moveTo(state, offsetAtPoint(lines, toTextSpace(block, at.point)), false);
    laid = relayout(fns, setup, state);
    lines = caretLines(setup, state, laid.layout);
  }
  return { ok: true, session: { block, revision, analysis, setup, fns, state, laid, lines } };
}

/**
 * The session after one model operation (`insertText`, `deleteBackward`, `moveVertical`… of
 * paragraph-model.ts): relaid when the text or its styles changed, else the same layout.
 */
export function updateParagraph(
  session: ParagraphSession,
  next: ParagraphState | ((state: ParagraphState, lines: readonly CaretLine[]) => ParagraphState),
): ParagraphSession {
  const state = typeof next === 'function' ? next(session.state, session.lines) : next;
  if (state === session.state) return session;
  if (state.text === session.state.text && state.styles === session.state.styles) {
    return { ...session, state };
  }
  const laid = relayout(session.fns, session.setup, state);
  return { ...session, state, laid, lines: caretLines(session.setup, state, laid.layout) };
}

/**
 * The verdict on the paragraph as typed (the old editor's honesty lines, as data): refused
 * when a typed character has no font at all; a fallback when some characters are set in a
 * bundled face (`substitutions`, each with its face's family); else the same font, embedded
 * when every style's font is.
 */
export function paragraphVerdict(session: ParagraphSession): TextVerdict {
  const { layout } = session.laid;
  if (layout.unsupported.length > 0) {
    return { kind: 'refused', reason: 'unsupported-chars', missing: layout.unsupported };
  }
  if (layout.substituted.length > 0) {
    const substitutions = layout.substituted.map((s) => ({
      char: s.char,
      family: faceFamilyName(s.font),
    }));
    return {
      kind: 'fallback',
      family: substitutions[0]?.family ?? '?',
      movedOutOfForm: false,
      substitutions,
    };
  }
  const embedded = Object.values(session.analysis.styles).every((style) => style.font.embedded);
  return { kind: 'same-font', embedded };
}

/** The engine edit for the session's text, laid out as shown; undefined while unchanged. */
export function paragraphDraft(
  session: ParagraphSession,
  layout = session.laid.layout,
): ParagraphEdit | undefined {
  const { setup, state, block } = session;
  const edit = paragraphEdit(setup.input.text, state, originalStylesOf(setup.input));
  if (!edit) return undefined;
  return {
    ref: block.ref,
    text: state.text,
    caretSpan: { start: edit.start, end: edit.end },
    ...(edit.style === undefined ? {} : { style: edit.style }),
    ...(edit.spans === undefined ? {} : { spans: edit.spans }),
    layout,
  };
}

/** What leaving the paragraph editor does. */
export type ParagraphCommitPlan =
  /** Nothing changed: close. */
  | { readonly kind: 'unchanged' }
  /** The text would leave the page: never written; the user shortens it. */
  | { readonly kind: 'off-page' }
  /**
   * The text runs into the content below: ask. `tighten` is offered when tightening the
   * whole paragraph fits (`percent`: the reduction); `overlap` writes it over.
   */
  | { readonly kind: 'choose-overflow'; readonly tighten?: { readonly percent: number } }
  | { readonly kind: 'commit'; readonly edit: ParagraphEdit };

/**
 * The plan for leaving with the session's text; `resolution` is the user's answer to
 * `choose-overflow` (a `tighten` that no longer fits asks again).
 */
export function paragraphCommitPlan(
  session: ParagraphSession,
  resolution?: 'tighten' | 'overlap',
): ParagraphCommitPlan {
  const { decision } = session.laid;
  let layout = session.laid.layout;
  if (decision.kind === 'overflow') {
    if (decision.offPage) return { kind: 'off-page' };
    if (resolution === undefined || (resolution === 'tighten' && !decision.fit)) {
      return {
        kind: 'choose-overflow',
        ...(decision.fit ? { tighten: { percent: decision.fit.percent } } : {}),
      };
    }
    if (resolution === 'tighten' && decision.fit) layout = decision.fit.layout;
  }
  const edit = paragraphDraft(session, layout);
  return edit ? { kind: 'commit', edit } : { kind: 'unchanged' };
}

/**
 * Whether the paragraph as typed can be written: `off-page` as the plan says it, `refused` by the
 * engine's whole check on a private copy of the page (no change made), which a preview leaves
 * out. Asked while the user pauses, so that they hear it before they have written on; the commit
 * checks again. `unchecked`: the page costs too much to compare while the user may type on, and
 * only the commit can tell. Rejects only when `signal` gave it up.
 */
export async function checkParagraph(
  pages: TextEditPages,
  session: ParagraphSession,
  signal: AbortSignal,
): Promise<'writable' | 'off-page' | 'refused' | 'unchecked'> {
  if (paragraphCommitPlan(session).kind === 'off-page') return 'off-page';
  const draft = paragraphDraft(session);
  if (!draft) return 'writable';
  const { source, pageIndex } = draft.ref;
  try {
    const editor = await pages.engine.textEditor();
    const options = { commit: false, background: true, signal };
    const { verification } = await editor.applyParagraphEdit(source, pageIndex, draft, options);
    return verification.changedPixelsOutside === undefined ? 'unchecked' : 'writable';
  } catch (error) {
    if (signal.aborted) throw error;
    return 'refused';
  }
}
