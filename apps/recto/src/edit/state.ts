/**
 * The open text editor, apart from how it is drawn (DSN-109): at most one paragraph or line
 * open at a time, through app-core's text-edit core. The page overlay opens it and feeds it
 * keys; the edit mode's piece reads what it must say. Every write goes through the core's
 * commits, so each edit is one history entry the edit runner replays (`edit-runner.ts`).
 *
 * - **Opening** a point asks the core what is there (`openAt`): a detected paragraph opens the
 *   paragraph editor (relaid on every key, main thread), a line outside paragraphs the line
 *   editor, text that cannot be edited is refused with its reason.
 * - **Leaving** (Escape, a press outside, the mode, another block, Save) takes the words as they
 *   are, one step (DSN-157): unchanged closes; text that runs into what is below (a paragraph) or
 *   past its line (a line) is written there, and a line says so with Undo (`offerBack`). Only what
 *   cannot be written (no font has it, it would leave the page, the engine refused) keeps the
 *   editor open as typed: the line says why and offers Discard, and nothing else drops it.
 * - **While typing** the piece already says what leaving would refuse, and offers to tighten or
 *   shrink what does not fit where that is enough: the overlay has the engine check the text in
 *   each pause (`noteCheck`, `noteParagraphCheck`).
 * - **Settling.** A committed editor stays on the page, read-only, until the page has painted
 *   the change (`settled`), so the old text never flashes back in between. Whatever is pressed
 *   meanwhile may take it away at once: the page's picture holds the words by then (`on-page.ts`).
 * - **The page goes** with an editor open: the session keeps what leaving it would write, so the
 *   words are on the page at the next launch, one step that can be undone (PF-39).
 */
import { whenIdle } from '@pdf-editor/app-core/annotations';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { beginTyping } from '@pdf-editor/app-core/session';
import {
  checkRun,
  chooseFit,
  commitParagraphEdit,
  commitParagraphStyle,
  commitRunEdit,
  openParagraphSession,
  openRunSession,
  type ParagraphSession,
  paragraphCommitPlan,
  paragraphVerdict,
  type RunSession,
  runCommitPlan,
  runKey,
  TextEditPages,
  type TextRefusal,
  typedParagraph,
  typedRun,
  verdictOf,
} from '@pdf-editor/app-core/text-edit';
import { type SourceId, workspaceStore } from '@pdf-editor/app-core/workspace';
import type {
  LocatedRun,
  ParagraphBlock,
  ParagraphRestyle,
  TextEditability,
} from '@pdf-editor/engine';

import { offers } from '../app/offer';
import { m } from '../i18n';
import { didNotLoad, sayMissing } from '../offline/missing';
import { leaveNote } from '../notes/state';
import { leaveTextBox } from '../textbox/state';
import { canRedoEdit, canUndoEdit } from './history';
import { editStore, type EditState, type EditTool, type Place, set, state } from './store';
import { lookOfAfter, lookOfRuns } from './style';
import { type Target, targetsOf } from './targets';
import { type Choice, type Note, noteOfRefusal, noteOfVerdict, noteWords } from './words';

export { editStore } from './store';
export type { EditState, EditTool, Editor, Place } from './store';

let pages: TextEditPages | null = null;

/** What the editor reads of pages, per page revision, for the engine service. */
export function textPages(): TextEditPages {
  pages ??= new TextEditPages(getEngineService());
  return pages;
}

/** The text targets of a source page at its current revision (none where reading fails). */
export async function pageTargets(source: SourceId, index: number): Promise<Target[]> {
  const pages = textPages();
  const [blocks, runs] = await Promise.allSettled([
    pages.pageParagraphs(source, index),
    pages.pageRuns(source, index),
  ]);
  return targetsOf(
    blocks.status === 'fulfilled' ? blocks.value : [],
    runs.status === 'fulfilled' ? runs.value : [],
  );
}

/**
 * The one line the editor shows now, and its choices: the open editor's, else that of the text
 * pressed that cannot be edited (DSN-124).
 */
export function noteNow(s: EditState = state): Note | null {
  const editor = s.editor;
  if (editor === null) return s.refused === null ? null : noteOfRefusal(s.refused.reason);
  if (editor.settling) return null;
  if (editor.ask !== null) return editor.ask;
  // What can be done about text that does not fit comes before the face it is set in.
  if (editor.kind === 'paragraph') {
    const verdict = paragraphVerdict(editor.session);
    const { decision } = editor.session.laid;
    return verdict.kind !== 'refused' &&
      decision.kind === 'overflow' &&
      !decision.offPage &&
      decision.fit !== undefined
      ? { kind: 'overflow', tighten: true }
      : noteOfVerdict(verdict);
  }
  const { check, session } = editor;
  if (check?.text !== session.text) return null;
  const plan = runCommitPlan(session, check.result);
  return plan.kind === 'choose-fit' && plan.fit.canShrink
    ? { kind: 'too-wide', shrink: true }
    : noteOfVerdict(verdictOf(check.result));
}

/** Work on the editor runs one piece at a time: an open never races a commit. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

/** Ends the open editor's name in the session, while it has one. */
let typing: (() => void) | undefined;
/** From here on the commit that was just begun names the text itself: it is kept once. */
function handOver(): void {
  typing?.();
  typing = undefined;
}
editStore.subscribe(() => {
  const { editor } = state;
  if (editor === null) handOver();
  else if (typing === undefined && !editor.busy && !editor.settling) {
    typing = beginTyping(() => {
      const open = state.editor;
      if (open === null) return [];
      // Found in a pause, or on leaving: it cannot be written as it stands.
      if (open.ask?.kind === 'failed') return 'untold';
      if (open.kind === 'paragraph') return typedParagraph(open.session);
      const { check, session } = open;
      return typedRun(session, check?.text === session.text ? check.result : undefined);
    });
  }
});

const label = () => m.edit_history_text();
const styleLabel = () => m.edit_history_style();

/**
 * Says that the text just written lies over something, for a moment, with the way back: this very
 * step's undo, in the offer's line (DSN-146), since the text tool's own pill goes with the tool.
 */
function offerBack(over: Note): void {
  const made = workspaceStore.getState().history.present;
  // Anything done, undone or typed since (`changed`): Undo would take back something else.
  const stop = workspaceStore.subscribe(({ history }) => {
    if (history.present !== made) offers.end();
  });
  offers.make({
    text: noteWords(over).message,
    undo: () => {
      stop();
      void step('undo');
    },
    end: stop,
  });
}

/** Commits the open editor (see the module comment); resolves to whether it is closed. */
async function commitNow(choice?: Choice): Promise<boolean> {
  const editor = state.editor;
  if (editor === null || editor.settling) {
    set({ editor: null });
    return true;
  }
  // The editor as it is now (a cancel while the commit ran leaves nothing to keep).
  const keep = (ask: Note | null) => {
    if (state.editor !== null) set({ editor: { ...state.editor, ask, busy: false, stuck: true } });
    return false;
  };
  const settle = (over: Note | null) => {
    if (state.editor !== null) {
      set({ editor: { ...state.editor, ask: null, busy: false, settling: true } });
    }
    if (over !== null) offerBack(over);
    return true;
  };
  if (editor.kind === 'paragraph') {
    const { session } = editor;
    const { decision } = session.laid;
    if (paragraphVerdict(session).kind === 'refused') return keep(null);
    const tighten =
      choice === 'tighten' && decision.kind === 'overflow' && decision.fit !== undefined;
    const plan = paragraphCommitPlan(session, tighten ? 'tighten' : 'overlap');
    if (plan.kind === 'unchanged') {
      set({ editor: null });
      return true;
    }
    if (plan.kind !== 'commit') return keep({ kind: 'off-page' });
    set({ editor: { ...editor, busy: true } });
    const committing = commitParagraphEdit(plan.edit, label);
    handOver();
    const applied = await committing;
    if (!applied.ok) return keep({ kind: 'failed' });
    return settle(
      decision.kind === 'overflow' && !tighten ? { kind: 'overflow', tighten: false } : null,
    );
  }
  let { session } = editor;
  set({ editor: { ...editor, busy: true } });
  let result: TextEditability;
  try {
    result = await checkRun(textPages(), session);
  } catch {
    return keep({ kind: 'failed' });
  }
  if (choice === 'shrink') session = chooseFit(session, 'shrink');
  let plan = runCommitPlan(session, result);
  if (plan.kind === 'choose-fit') plan = runCommitPlan(chooseFit(session, 'overflow'), result);
  if (plan.kind === 'unchanged') {
    set({ editor: null });
    return true;
  }
  if (plan.kind !== 'commit') {
    return keep(plan.kind === 'refused' ? noteOfVerdict(plan.verdict) : null);
  }
  const committing = commitRunEdit(session.run, plan.range, plan.fit, label);
  handOver();
  const applied = await committing;
  if (!applied.ok) return keep({ kind: 'failed' });
  return settle(plan.fit === 'overflow' ? { kind: 'too-wide', shrink: false } : null);
}

/** Leaves the open editor (Escape, a press outside); `choice` makes the text fit first. */
export function commit(choice?: Choice): Promise<boolean> {
  return serial(() => commitNow(choice));
}

/**
 * Leaves the editor of `text`, whose field lost the focus. By its turn the press that took the
 * focus may have left it and opened another one, which stays.
 */
export function commitOf(text: ParagraphBlock | LocatedRun): Promise<boolean> {
  return serial(async () => {
    const { editor } = state;
    const open = editor?.kind === 'paragraph' ? editor.session.block : editor?.session.run;
    return open !== text || commitNow();
  });
}

/**
 * Leaves before something else happens (another mode, another tool); true when nothing is left
 * open. An open text box or note is committed first (DSN-116: nothing typed is lost), and stays
 * when it cannot be written (TXT-31).
 */
export async function finishEditing(): Promise<boolean> {
  return (await leaveTextBox()) && (await leaveNote()) && commit();
}

/**
 * Turns another tool on, once the open editor is left (it stays, saying why, when it cannot be).
 * The text tool's refusals go with it.
 */
export async function chooseTool(tool: EditTool): Promise<void> {
  if (state.tool === tool || !(await finishEditing())) return;
  set({ tool, editor: null, refused: null });
}

/**
 * Undo or redo one content edit, after the open editor is left. A draft that cannot be written
 * stays, with its line: no step could bring it back, so undo does not drop it either (DSN-157).
 */
export async function step(direction: 'undo' | 'redo'): Promise<void> {
  if (!(await finishEditing())) return;
  const store = workspaceStore.getState();
  if (direction === 'undo' ? canUndoEdit(store.history) : canRedoEdit(store.history)) {
    if (direction === 'undo') store.undo();
    else store.redo();
  }
}

/** Closes the open editor without writing: Discard, the only press that drops a draft. */
export function cancelEditing(): void {
  if (state.editor !== null) set({ editor: null });
}

/** The page has painted the committed change: the settling editor goes. */
export function settled(): void {
  if (state.editor?.settling) set({ editor: null });
}

/** Closes the refusal line. */
export function clearRefusal(): void {
  if (state.refused !== null) set({ refused: null });
}

/** The pointer or the focus left `run`: its refusal goes, if it is the one said (DSN-124). */
export function leaveRefused(run: LocatedRun): void {
  if (state.refused?.run === run) set({ refused: null });
}

/** Other text than what was said about the text before: nothing is said, and no way back stands. */
function changed(): { readonly ask: null; readonly stuck: false } {
  offers.end();
  return { ask: null, stuck: false };
}

/** A new paragraph session for the open paragraph editor (a key, a press, a selection). */
export function changeParagraph(session: ParagraphSession): void {
  const editor = state.editor;
  if (editor?.kind !== 'paragraph' || editor.settling || editor.busy) return;
  const same = session.state.text === editor.session.state.text;
  set({ editor: { ...editor, session, ...(same ? {} : changed()) } });
}

/** A new line session for the open line editor. */
export function changeLine(session: RunSession): void {
  const editor = state.editor;
  if (editor?.kind !== 'line' || editor.settling || editor.busy) return;
  const same = session.text === editor.session.text;
  set({ editor: { ...editor, session, ...(same ? {} : changed()) } });
}

/** The engine's check of the open line as typed (`text`); kept while the line still says it. */
export function noteCheck(text: string, result: TextEditability): void {
  const editor = state.editor;
  if (editor?.kind !== 'line' || editor.session.text !== text) return;
  set({ editor: { ...editor, check: { text, result } } });
}

/**
 * The open paragraph as typed (`session`) cannot be written, found in a pause: said as leaving
 * would say it, until the text changes.
 */
export function noteParagraphCheck(session: ParagraphSession, found: 'off-page' | 'refused'): void {
  const editor = state.editor;
  if (editor?.kind !== 'paragraph' || editor.settling || editor.busy || editor.ask !== null) return;
  if (editor.session.laid !== session.laid) return;
  set({ editor: { ...editor, ask: { kind: found === 'off-page' ? 'off-page' : 'failed' } } });
}

const fresh = { ask: null, settling: false, busy: false, stuck: false } as const;

/**
 * What is typed while an editor opens (DSN-124): a press shows the block's outline at once, but
 * the engine takes a moment to open it, and keys typed meanwhile go in at its caret once its
 * field has the focus (`takeTyped`). The newest open owns the buffer.
 */
let early: { text: string } | null = null;

/**
 * Runs `open` with a buffer for what is typed meanwhile; `open` resolves to whether it opened
 * an editor, whose field then takes the buffer.
 */
function opening(open: () => Promise<boolean>): Promise<void> {
  const typed = { text: '' };
  early = typed;
  return serial(open).then(
    (opened) => {
      if (!opened && early === typed) early = null;
    },
    (error: unknown) => {
      if (early === typed) early = null;
      // What it needs is not here: the press would do nothing, and say nothing (PF-41).
      if (didNotLoad(error)) sayMissing(error);
    },
  );
}

/**
 * A key typed while an editor opens: a character or Backspace changes what the editor takes,
 * any other key is dropped. False when no editor is opening.
 */
export function typeWhileOpening(key: string): boolean {
  if (early === null) return false;
  if (key === 'Backspace') early.text = characters(early.text).slice(0, -1).join('');
  else if (characters(key).length === 1) early.text += key;
  return true;
}

/** The characters of `text` as a person sees them (a key's own name is many). */
function characters(text: string): string[] {
  return Array.from(new Intl.Segmenter().segment(text), (part) => part.segment);
}

/** What was typed while the editor opened, once, as its field takes the focus. */
export function takeTyped(): string {
  const text = early?.text ?? '';
  early = null;
  return text;
}

/** Opens the paragraph editor on `session`, then reads how the paragraph is drawn. */
function openedParagraph(place: Place, session: ParagraphSession): void {
  set({ editor: { ...place, ...fresh, kind: 'paragraph', session, look: null } });
  void textPages()
    .pageRuns(place.source, place.index)
    .then((runs) => {
      const editor = state.editor;
      if (editor?.kind !== 'paragraph' || editor.session.block !== session.block) return;
      if (editor.look === null)
        set({ editor: { ...editor, look: lookOfRuns(session.block, runs) } });
    })
    .catch(() => undefined);
}

/**
 * Restyles the open paragraph as a whole (DSN-118, PF-33), one history entry; the caret, the
 * text being typed and the editor stay. A refusal is said in the pill until the next change.
 */
export function styleParagraph(change: ParagraphRestyle): Promise<void> {
  return serial(async () => {
    const editor = state.editor;
    if (editor?.kind !== 'paragraph' || editor.settling || editor.busy) return;
    const { block } = editor.session;
    const applied = await commitParagraphStyle(block, change, styleLabel);
    const now = state.editor;
    if (now?.kind !== 'paragraph' || now.session.block !== block) return;
    if (applied.ok) {
      const after = applied.result.restyled?.after;
      set({ editor: { ...now, ask: null, look: after ? lookOfAfter(after) : now.look } });
    } else {
      set({ editor: { ...now, ask: { kind: 'style', refusal: applied.refusal ?? null } } });
    }
  });
}

/**
 * Opens the editor at a user-space point of a page, the caret there; whatever was open is
 * left first (and stays, saying why, when it cannot be). A point inside the paragraph
 * `paragraph` (its index) but on no run, between its lines, opens that paragraph.
 *
 * The page is read once the edit runner is idle: a press during an undo or redo's replay would
 * read the page under the revision it had before the replay, and open the text the replay is
 * replacing, or nothing when the engine refuses the stale paragraph (lane Q3).
 */
export function openAt(
  place: Place,
  point: { readonly x: number; readonly y: number },
  paragraph?: number,
): Promise<void> {
  return opening(async () => {
    if (!(await commitNow())) return false;
    set({ refused: null });
    await whenIdle();
    const target = await textPages().openAt(place.source, place.index, point);
    if (target.kind === 'none' && paragraph !== undefined) {
      const found = await textPages().paragraphAt(place.source, place.index, paragraph, point);
      if (found === undefined) return false;
      const opened = await openParagraphSession(textPages(), found.block, found.revision, {
        caret: found.caret,
      });
      if (opened.ok) openedParagraph(place, opened.session);
      return opened.ok || openFirstLine(place, found.block, found.revision);
    }
    if (target.kind === 'refused') {
      set({ refused: { ...place, run: target.run, reason: target.reason } });
      return false;
    }
    if (target.kind === 'paragraph') {
      const opened = await openParagraphSession(textPages(), target.block, target.revision, {
        caret: target.caret,
      });
      if (opened.ok) {
        openedParagraph(place, opened.session);
        return true;
      }
      const caret = Math.min(target.run.text.length, Math.max(0, target.caret));
      openLine(place, target.run, target.revision, caret);
      return true;
    }
    if (target.kind === 'line') openLine(place, target.run, target.revision, target.caret);
    return target.kind === 'line';
  });
}

/**
 * A paragraph that cannot be edited as one (its font has no code for a letter of it, TXT-30), met
 * away from its words or from the keyboard: its first line opens, as the line pressed would.
 */
async function openFirstLine(
  place: Place,
  { ref }: ParagraphBlock,
  revision: number,
): Promise<boolean> {
  const runs = await textPages().pageRuns(place.source, place.index);
  const run = runs.find((r) => ref.runs[0] !== undefined && runKey(r) === runKey(ref.runs[0]));
  if (run === undefined || textPages().revision(place.source, place.index) !== revision)
    return false;
  openLine(place, run, revision, run.text.length);
  return true;
}

function openLine(place: Place, run: LocatedRun, revision: number, caret: number): void {
  const session = openRunSession(run, revision, { start: caret, end: caret });
  set({ editor: { ...place, ...fresh, kind: 'line', session, check: null } });
}

/**
 * Opens a paragraph from the keyboard, the caret at its end. As a press does (`openAt`), it
 * waits for the edit runner to be idle and then opens the paragraph as the page now holds it:
 * `block` was read before an undo or redo's replay, and opening it would show the text the
 * replay replaced (DSN-127).
 */
export function openParagraph(place: Place, block: ParagraphBlock): Promise<void> {
  return opening(async () => {
    if (!(await commitNow())) return false;
    set({ refused: null });
    await whenIdle();
    const revision = textPages().revision(place.source, place.index);
    const blocks = await textPages().pageParagraphs(place.source, place.index);
    if (textPages().revision(place.source, place.index) !== revision) return false;
    const now = blocks.find((b) => b.ref.index === block.ref.index);
    if (now === undefined || now.refusal) return false;
    const opened = await openParagraphSession(textPages(), now, revision, {
      caret: now.text.length,
    });
    if (opened.ok) openedParagraph(place, opened.session);
    return opened.ok || openFirstLine(place, now, revision);
  });
}

/** Opens a line from the keyboard, all of it selected. */
export function openRun(place: Place, run: LocatedRun): Promise<void> {
  return serial(async () => {
    if (!(await commitNow())) return;
    set({ refused: null });
    const revision = textPages().revision(place.source, place.index);
    const session = openRunSession(run, revision, { start: 0, end: run.text.length });
    set({ editor: { ...place, ...fresh, kind: 'line', session, check: null } });
  });
}

/** Says why the text pressed cannot be edited (DSN-124). */
export function refuse(place: Place, run: LocatedRun, reason: TextRefusal): void {
  set({ refused: { ...place, run, reason } });
}

/**
 * Forgets the editor and the refusals (the mode is left or the document closed). The tool
 * stays: the mode opens again with the one last used.
 */
export function resetEditing(): void {
  early = null;
  set({ editor: null, refused: null });
}
