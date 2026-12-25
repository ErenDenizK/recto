/**
 * The text box being typed (DSN-116), apart from how it is drawn: where it stands, its text, its
 * size and colour, and the commit that makes it an annotation, one history entry through the
 * annotations core (the shared queue of `select/state.ts`).
 *
 * - **Starting.** A tap on the page starts a box there; a tap on a text box opens it with its own
 *   text, size and colour. Only one box is open.
 * - **Size.** A new box grows right as it is typed, up to the page's margin, then wraps and grows
 *   down (`layoutTextBox`). A box whose width was set (made narrower or wider from its sides, or
 *   wrapped at its width) keeps that width when it is opened again.
 * - **Turned pages** (DSN-159). A new box reads upright at the turn its page is shown at
 *   (`upright`). A box opened again keeps its own, so on a page turned since it is typed along
 *   its lines as they lie.
 * - **Leaving** (a tap outside, Escape, another tool, the mode) commits: an empty box is dropped
 *   (an emptied one deleted), anything typed is kept. The committed box is selected; the box
 *   stays shown, read-only, until the page has painted it (`settled`), so nothing jumps.
 * - **What cannot be written stays** (TXT-31), as in the paragraph editor: with a letter its face
 *   lacks, or when the engine did not take it, the box stays open as typed, the line says why
 *   (`boxNote`), and only its Discard drops it (`discardBox`). Nothing else may take its place.
 * - **The page goes** with a box open: the session keeps what leaving it would write (PF-39).
 */
import {
  comingCreate,
  comingDelete,
  comingUpdate,
  createAnnotations,
  type Measure,
  layoutTextBox,
  textBoxDraft,
  textBoxEdited,
  textBoxRectAt,
  textBoxTop,
  type TextBoxLayout,
  updateAnnotations,
  deleteAnnotations,
  drawnText,
} from '@pdf-editor/app-core/annotations';
import { beginTyping, type Typed } from '@pdf-editor/app-core/session';
import { readSize } from '@pdf-editor/app-core/viewer';
import type { Rotation } from '@pdf-editor/app-core/workspace';
import type { Annotation, FreeTextAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { set as setEdit, state as edit } from '../edit/store';
import type { Note } from '../edit/words';
import {
  keepMark,
  type MarkPlace,
  markStore,
  deselectMark,
  serial,
  targetOf,
} from '../select/state';
import { lettersMissing } from './face';

/** A point in the page's user space (y up). */
export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface TextBoxDraft {
  readonly place: MarkPlace;
  /** The box being edited again, or null for a new one. */
  readonly box: FreeTextAnnotation | null;
  /** Its top-left as read, user space. */
  readonly top: Point;
  /** The turn the page is shown at when the box reads upright. */
  readonly upright: Rotation;
  readonly text: string;
  readonly fontSize: number;
  /** `#RRGGBB`. */
  readonly color: string;
  /** The width the text wraps at, points: the page's margin, or the box's own set width. */
  readonly wrapAt: number;
  /** The box keeps `wrapAt` as its width, however short its lines. */
  readonly fixed: boolean;
  /** Being written; shown read-only. */
  readonly busy: boolean;
  /** Committed: shown read-only until the page has painted it. */
  readonly settling: boolean;
  /** The engine did not take it as it stands. */
  readonly failed: boolean;
  /** Leaving could not write it: the line offers to discard it, until the text changes. */
  readonly stuck: boolean;
}

/** A box just opened, or open again. */
const fresh = { busy: false, settling: false, failed: false, stuck: false } as const;

/** Whether the box takes no more typing: it is being written, or is. */
export const boxLeft = (draft: TextBoxDraft): boolean => draft.busy || draft.settling;

export interface TextBoxState {
  readonly draft: TextBoxDraft | null;
}

let state: TextBoxState = { draft: null };
const listeners = new Set<() => void>();

function set(next: Partial<TextBoxState>): void {
  state = { ...state, ...next };
  if (state.draft === null) handOver();
  else if (!boxLeft(state.draft)) typing ??= beginTyping(typed);
  // Until the box has gone: its words reach the document some time after it is left.
  const { draft } = state;
  const boxTyped = draft !== null && draft.text.trimEnd() !== (draft.box?.text ?? '');
  if (boxTyped !== edit.boxTyped) setEdit({ boxTyped });
  for (const listener of listeners) listener();
}

export const textBoxStore = {
  getState: (): TextBoxState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** The lines and size of `draft` as it stands. */
export function draftLayout(draft: TextBoxDraft, measure: Measure): TextBoxLayout {
  const layout = layoutTextBox(drawnText(draft.text), draft.fontSize, draft.wrapAt, measure);
  return draft.fixed ? { ...layout, width: draft.wrapAt } : layout;
}

/**
 * Whether the box opened again is as it was. Its rect is not asked: a box of another program's has
 * a layout of its own, and one nobody changed stays as it is, whatever letters it has.
 */
function asOpened({ box, text, fontSize, color }: TextBoxDraft): boolean {
  return (
    box !== null &&
    text === box.text &&
    fontSize === box.fontSize &&
    color === (box.textColor ?? box.color ?? '#000000')
  );
}

/** What the line says of the open box, as the paragraph editor's does; null for nothing. */
export function boxNote(draft: TextBoxDraft): Note | null {
  if (boxLeft(draft) || asOpened(draft)) return null;
  if (draft.failed) return { kind: 'failed' };
  const missing = lettersMissing(draft.text);
  return missing.length === 0 ? null : { kind: 'refused', missing };
}

/** Whether an open box holds words that are not in the document: none may take its place yet. */
function held(): boolean {
  const { draft } = state;
  if (draft === null || draft.settling) return false;
  return draft.busy || draft.text !== (draft.box?.text ?? '');
}

/**
 * Starts a new box at `top` (user space) that may grow to `wrapAt` points wide, upright on a page
 * shown turned `upright`; nothing over words not yet written.
 */
export function startBox(
  place: MarkPlace,
  top: Point,
  wrapAt: number,
  style: { readonly fontSize: number; readonly color: string },
  upright: Rotation,
): void {
  if (held()) return;
  deselectMark();
  set({
    draft: {
      place,
      box: null,
      top,
      upright,
      text: '',
      fontSize: style.fontSize,
      color: style.color,
      wrapAt,
      fixed: false,
      ...fresh,
    },
  });
}

/**
 * Opens `box` again; `margin` is the width it may grow to from where it stands. A box laid out
 * at the margin as wide as it is now grows as it is typed; any other keeps its width. Nothing
 * over words not yet written.
 */
export function editBox(
  place: MarkPlace,
  box: FreeTextAnnotation,
  margin: number,
  measure: Measure,
): void {
  if (held()) return;
  const grows = layoutTextBox(box.text, box.fontSize, margin, measure).width;
  const upright = box.upright ?? 0;
  const { width } = readSize(box.rect, upright);
  const fixed = Math.abs(grows - width) > 0.5;
  deselectMark();
  set({
    draft: {
      place,
      box,
      top: textBoxTop(box.rect, upright),
      upright,
      text: box.text,
      fontSize: box.fontSize,
      color: box.textColor ?? box.color ?? '#000000',
      wrapAt: fixed ? width : margin,
      fixed,
      ...fresh,
    },
  });
}

/** The open box's text, as typed. */
export function typeText(text: string): void {
  const draft = state.draft;
  if (draft === null || boxLeft(draft) || draft.text === text) return;
  set({ draft: { ...draft, text, failed: false, stuck: false } });
}

/** The open box's size or colour, chosen in the pill. */
export function styleBox(style: { readonly fontSize?: number; readonly color?: string }): void {
  const draft = state.draft;
  if (draft === null || boxLeft(draft)) return;
  set({ draft: { ...draft, ...style, failed: false, stuck: false } });
}

/**
 * Commits the open box (see the module comment) with `measure`; resolves once it is written, to
 * whether it is: false when it stays open. Nothing open, or a box already committed, does nothing.
 */
export function commitBox(measure: Measure): Promise<boolean> {
  const draft = state.draft;
  if (draft === null) return Promise.resolve(true);
  if (boxLeft(draft)) return committing;
  committing = commitNow(draft, measure);
  return committing;
}

/** The commit running, or the last one. */
let committing: Promise<boolean> = Promise.resolve(true);

/** What leaving `draft` writes: a new box, the box as it is now, or the box gone; or nothing. */
type Written =
  | { readonly kind: 'make'; readonly made: NewAnnotation }
  | {
      readonly kind: 'change';
      readonly id: string;
      readonly change: (current: Annotation) => Annotation | undefined;
    }
  | { readonly kind: 'delete'; readonly id: string };

function writtenBy(draft: TextBoxDraft, measure: Measure): Written | undefined {
  const { box, fontSize, color, upright } = draft;
  const rect = textBoxRectAt(draft.top, draftLayout(draft, measure), upright);
  const kept = drawnText(draft.text).replace(/\s+$/, '');
  if (box === null) {
    const made = textBoxDraft(draft.place.index, rect, kept, { fontSize, color, upright });
    return made === undefined ? undefined : { kind: 'make', made };
  }
  if (asOpened(draft)) return undefined;
  if (kept === '') return { kind: 'delete', id: box.id };
  return {
    kind: 'change',
    id: box.id,
    change: (current) =>
      current.kind === 'free-text'
        ? textBoxEdited({ ...current, fontSize, textColor: color }, rect, kept)
        : undefined,
  };
}

async function commitNow(draft: TextBoxDraft, measure: Measure): Promise<boolean> {
  const target = targetOf(draft.place);
  const written = writtenBy(draft, measure);
  if (written === undefined) {
    set({ draft: null });
    if (draft.box !== null) keepMark(draft.place, [draft.box]);
    return true;
  }
  // The box is as it was then: nothing changes one that is being written.
  const stays = (failed: boolean) => {
    if (state.draft !== null) set({ draft: { ...draft, ...fresh, failed, stuck: true } });
    return false;
  };
  if (lettersMissing(draft.text).length > 0) return stays(false);
  set({ draft: { ...draft, busy: true } });
  const kept = await serial(() => write(written)).catch(() => false);
  if (!kept) return stays(true);
  if (state.draft !== null) set({ draft: { ...draft, ...fresh, settling: true } });
  return true;

  /** Waits for `write`, just begun: it names the text itself from here on, so it is kept once. */
  function begun<T>(write: Promise<T>): Promise<T> {
    handOver();
    return write;
  }

  async function write(what: Written): Promise<boolean> {
    if (what.kind === 'make') {
      return keepMark(draft.place, await begun(createAnnotations(target, [what.made])));
    }
    if (what.kind === 'delete') {
      const count = (await begun(deleteAnnotations(target, [what.id]))) ?? 0;
      if (count > 0 && markStore.getState().selected?.mark.id === what.id) deselectMark();
      return count > 0;
    }
    return keepMark(
      draft.place,
      await begun(updateAnnotations(target, [what.id], what.change, { action: 'text' })),
    );
  }
}

/** Ends the open box's name in the session, while it has one. */
let typing: (() => void) | undefined;
function handOver(): void {
  typing?.();
  typing = undefined;
}

/** What leaving the open box would write, for a page that goes with it open (PF-39). */
const typed: Typed = (ws) => {
  const { draft } = state;
  if (draft === null || measured === null) return [];
  const target = targetOf(draft.place);
  const written = writtenBy(draft, measured);
  if (written === undefined) return [];
  // The same as the paragraph editor's: what no launch could write is not kept, and leaving asks.
  if (draft.failed || lettersMissing(draft.text).length > 0) return 'untold';
  if (written.kind === 'make') return comingCreate(target, written.made);
  return written.kind === 'delete'
    ? comingDelete(ws, target, [written.id])
    : comingUpdate(ws, target, [written.id], written.change);
};

/** The face's measure, once loaded (`loadTextBoxFace`): what leaving commits with. */
let measured: Measure | null = null;

export function noteMeasure(measure: Measure): void {
  measured = measure;
}

/**
 * Commits the open box before something else happens (another tool, the mode is left); true when
 * none is left open.
 */
export function leaveTextBox(): Promise<boolean> {
  return measured === null ? Promise.resolve(true) : commitBox(measured);
}

/** Closes the open box without writing: Discard. One opened again is selected as it was. */
export function discardBox(): void {
  const { draft } = state;
  if (draft === null || boxLeft(draft)) return;
  set({ draft: null });
  if (draft.box !== null) keepMark(draft.place, [draft.box]);
}

/** The page has painted the committed box: it goes. */
export function settled(): void {
  if (state.draft?.settling) set({ draft: null });
}

/** Forgets the open box without writing (the document is gone). */
export function resetTextBox(): void {
  if (state.draft !== null) set({ draft: null });
}
