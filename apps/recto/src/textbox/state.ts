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
} from '@pdf-editor/app-core/annotations';
import { beginTyping, type Typed } from '@pdf-editor/app-core/session';
import { readSize } from '@pdf-editor/app-core/viewer';
import type { Rotation } from '@pdf-editor/app-core/workspace';
import type { Annotation, FreeTextAnnotation, NewAnnotation } from '@pdf-editor/engine';

import { set as setEdit, state as edit } from '../edit/store';
import {
  keepMark,
  type MarkPlace,
  markStore,
  deselectMark,
  serial,
  targetOf,
} from '../select/state';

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
  /** Committed: shown read-only until the page has painted it. */
  readonly settling: boolean;
}

export interface TextBoxState {
  readonly draft: TextBoxDraft | null;
}

let state: TextBoxState = { draft: null };
const listeners = new Set<() => void>();

function set(next: Partial<TextBoxState>): void {
  state = { ...state, ...next };
  if (state.draft === null) handOver();
  else if (!state.draft.settling) typing ??= beginTyping(typed);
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
  const layout = layoutTextBox(draft.text, draft.fontSize, draft.wrapAt, measure);
  return draft.fixed ? { ...layout, width: draft.wrapAt } : layout;
}

/**
 * Starts a new box at `top` (user space) that may grow to `wrapAt` points wide, upright on a page
 * shown turned `upright`.
 */
export function startBox(
  place: MarkPlace,
  top: Point,
  wrapAt: number,
  style: { readonly fontSize: number; readonly color: string },
  upright: Rotation,
): void {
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
      settling: false,
    },
  });
}

/**
 * Opens `box` again; `margin` is the width it may grow to from where it stands. A box laid out
 * at the margin as wide as it is now grows as it is typed; any other keeps its width.
 */
export function editBox(
  place: MarkPlace,
  box: FreeTextAnnotation,
  margin: number,
  measure: Measure,
): void {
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
      settling: false,
    },
  });
}

/** The open box's text, as typed. */
export function typeText(text: string): void {
  const draft = state.draft;
  if (draft === null || draft.settling || draft.text === text) return;
  set({ draft: { ...draft, text } });
}

/** The open box's size or colour, chosen in the pill. */
export function styleBox(style: { readonly fontSize?: number; readonly color?: string }): void {
  const draft = state.draft;
  if (draft === null || draft.settling) return;
  set({ draft: { ...draft, ...style } });
}

/**
 * Commits the open box (see the module comment) with `measure`; resolves once it is written.
 * Nothing open, or a box already committed, does nothing.
 */
export function commitBox(measure: Measure): Promise<void> {
  const draft = state.draft;
  if (draft === null) return Promise.resolve();
  if (draft.settling) return committing;
  committing = commitNow(draft, measure);
  return committing;
}

/** The commit running, or the last one. */
let committing: Promise<void> = Promise.resolve();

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
  const kept = draft.text.replace(/\s+$/, '');
  if (box === null) {
    const made = textBoxDraft(draft.place.index, rect, kept, { fontSize, color, upright });
    return made === undefined ? undefined : { kind: 'make', made };
  }
  const unchanged =
    kept === box.text &&
    fontSize === box.fontSize &&
    color === (box.textColor ?? box.color) &&
    Math.abs(rect.width - box.rect.width) < 0.01 &&
    Math.abs(rect.height - box.rect.height) < 0.01;
  if (unchanged) return undefined;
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

function commitNow(draft: TextBoxDraft, measure: Measure): Promise<void> {
  const target = targetOf(draft.place);
  const written = writtenBy(draft, measure);
  if (written === undefined) {
    set({ draft: null });
    if (draft.box !== null) keepMark(draft.place, [draft.box]);
    return Promise.resolve();
  }
  set({ draft: { ...draft, settling: true } });
  const done = (kept: boolean) => {
    // A box that could not be written stays open, as typed.
    if (!kept && state.draft?.settling) set({ draft: { ...draft, settling: false } });
  };
  /** Waits for `write`, just begun: it names the text itself from here on, so it is kept once. */
  const begun = <T>(write: Promise<T>): Promise<T> => {
    handOver();
    return write;
  };
  return serial(async () => {
    try {
      await write(written);
    } catch {
      done(false);
    }
  });

  async function write(what: Written): Promise<void> {
    if (what.kind === 'make') {
      done(keepMark(draft.place, await begun(createAnnotations(target, [what.made]))));
      return;
    }
    if (what.kind === 'delete') {
      const count = await begun(deleteAnnotations(target, [what.id]));
      if ((count ?? 0) > 0) {
        if (markStore.getState().selected?.mark.id === what.id) deselectMark();
      }
      done((count ?? 0) > 0);
      return;
    }
    const updated = await begun(
      updateAnnotations(target, [what.id], what.change, { action: 'text' }),
    );
    done(keepMark(draft.place, updated));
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

/** Commits the open box before something else happens (another tool, the mode is left). */
export function leaveTextBox(): Promise<void> {
  return measured === null ? Promise.resolve() : commitBox(measured);
}

/** The page has painted the committed box: it goes. */
export function settled(): void {
  if (state.draft?.settling) set({ draft: null });
}

/** Forgets the open box without writing (the document is gone). */
export function resetTextBox(): void {
  if (state.draft !== null) set({ draft: null });
}
