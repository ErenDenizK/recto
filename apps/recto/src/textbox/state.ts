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
 * - **Leaving** (a tap outside, Escape, another tool, the mode) commits: an empty box is dropped
 *   (an emptied one deleted), anything typed is kept. The committed box is selected; the box
 *   stays shown, read-only, until the page has painted it (`settled`), so nothing jumps.
 */
import {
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
import type { FreeTextAnnotation } from '@pdf-editor/engine';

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
  /** Its top-left, user space. */
  readonly top: Point;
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

/** Starts a new box at `top` (user space) that may grow to `wrapAt` points wide. */
export function startBox(
  place: MarkPlace,
  top: Point,
  wrapAt: number,
  style: { readonly fontSize: number; readonly color: string },
): void {
  deselectMark();
  set({
    draft: {
      place,
      box: null,
      top,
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
  const fixed = Math.abs(grows - box.rect.width) > 0.5;
  deselectMark();
  set({
    draft: {
      place,
      box,
      top: textBoxTop(box.rect),
      text: box.text,
      fontSize: box.fontSize,
      color: box.textColor ?? box.color ?? '#000000',
      wrapAt: fixed ? box.rect.width : margin,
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

function commitNow(draft: TextBoxDraft, measure: Measure): Promise<void> {
  const rect = textBoxRectAt(draft.top, draftLayout(draft, measure));
  const style = { fontSize: draft.fontSize, color: draft.color };
  const target = targetOf(draft.place);
  const box = draft.box;
  const kept = draft.text.replace(/\s+$/, '');
  if (kept === '' && box === null) {
    set({ draft: null });
    return Promise.resolve();
  }
  const unchanged =
    box !== null &&
    kept === box.text &&
    draft.fontSize === box.fontSize &&
    draft.color === (box.textColor ?? box.color) &&
    Math.abs(rect.width - box.rect.width) < 0.01 &&
    Math.abs(rect.height - box.rect.height) < 0.01;
  if (unchanged) {
    set({ draft: null });
    keepMark(draft.place, [box]);
    return Promise.resolve();
  }
  set({ draft: { ...draft, settling: true } });
  const done = (written: boolean) => {
    // A box that could not be written stays open, as typed.
    if (!written && state.draft?.settling) set({ draft: { ...draft, settling: false } });
  };
  return serial(async () => {
    try {
      await write();
    } catch {
      done(false);
    }
  });

  async function write(): Promise<void> {
    if (box === null) {
      const made = textBoxDraft(draft.place.index, rect, kept, style);
      done(made !== undefined && keepMark(draft.place, await createAnnotations(target, [made])));
      return;
    }
    if (kept === '') {
      const count = await deleteAnnotations(target, [box.id]);
      if ((count ?? 0) > 0) {
        if (markStore.getState().selected?.mark.id === box.id) deselectMark();
      }
      done((count ?? 0) > 0);
      return;
    }
    const updated = await updateAnnotations(
      target,
      [box.id],
      (current) =>
        current.kind === 'free-text'
          ? textBoxEdited(
              { ...current, fontSize: style.fontSize, textColor: style.color },
              rect,
              kept,
            )
          : undefined,
      { action: 'text' },
    );
    done(keepMark(draft.place, updated));
  }
}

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
