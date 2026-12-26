/**
 * The note that is open (DSN-184), apart from how it is drawn: where it stands, its words, and the
 * one way out, which writes them as one history entry through the annotations core (the shared
 * queue of `select/state.ts`). The shell, the editor and the reader's keys ask it, so it brings none
 * of the interface with it.
 *
 * - **Leaving** (`leaveNote`) writes what was typed: a new note is made, a changed one changed, one
 *   emptied by hand deleted. An empty new note is nothing, and words unchanged write nothing.
 * - **What cannot be written stays** open as typed and is said (`onNoteFailing`); leaving again tries
 *   again. Nothing else may take its place meanwhile.
 * - **A new note's sheet** is drawn by the app from the tap until the page has painted the note
 *   (`sheets`, `sheetGone`): the page's own picture holds every other note.
 * - **The page goes** with a note open: the session keeps what leaving it would write (PF-39).
 */
import {
  comingCreate,
  comingDelete,
  comingUpdate,
  createAnnotations,
  deleteAnnotations,
  NOTE_ID_PREFIX,
  noteDraft,
  updateAnnotations,
} from '@pdf-editor/app-core/annotations';
import { TINT } from '@pdf-editor/app-core/ink';
import { beginTyping, type Typed } from '@pdf-editor/app-core/session';
import type { Annotation, NewAnnotation, NoteAnnotation } from '@pdf-editor/engine';

import { type MarkPlace, type Rect, serial, targetOf } from '../select/state';

/** Every note made here is of this colour. */
export const NOTE_COLOUR = TINT.yellow;

export interface NoteDraft {
  readonly place: MarkPlace;
  /** The note being read or changed, or null for a new one. */
  readonly note: NoteAnnotation | null;
  readonly id: string;
  /** Its /Rect as it was opened, or as it will be made. */
  readonly rect: Rect;
  readonly text: string;
  /** Being written. */
  readonly busy: boolean;
  /** The engine did not take it as it stands. */
  readonly failed: boolean;
}

/** The sheet of a new note, drawn by the app. */
export interface NewSheet {
  readonly id: string;
  readonly place: MarkPlace;
  readonly rect: Rect;
  /** It is in the document: it goes once the page has painted it. */
  readonly written: boolean;
}

export interface NoteState {
  readonly draft: NoteDraft | null;
  readonly sheets: readonly NewSheet[];
  /** The note last written, as its page still lists it, and as it is now (null: deleted). */
  readonly last: { readonly was: Annotation; readonly now: NoteAnnotation | null } | null;
}

let state: NoteState = { draft: null, sheets: [], last: null };
const listeners = new Set<() => void>();
const failures = new Set<(failing: boolean) => void>();

/** Ends the open note's name in the session, while it has one. */
let typing: (() => void) | undefined;
function handOver(): void {
  typing?.();
  typing = undefined;
}

function set(next: Partial<NoteState>): void {
  state = { ...state, ...next };
  if (state.draft === null) handOver();
  else if (!state.draft.busy) typing ??= beginTyping(typed);
  for (const listener of listeners) listener();
}

export const noteStore = {
  getState: (): NoteState => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/**
 * Calls `heard` with true when a note could not be written, and with false once that is over: a
 * later write went through, or the words are given up. Until the returned function.
 */
export function onNoteFailing(heard: (failing: boolean) => void): () => void {
  failures.add(heard);
  return () => failures.delete(heard);
}
let failing = false;
function tell(failed: boolean): void {
  // A note still open unwritten keeps what was said, whatever else is written meanwhile.
  if (!failed && (!failing || state.draft?.failed)) return;
  failing = failed;
  for (const heard of failures) heard(failed);
}

/** The words of a note as a field holds them: a file may break lines with a carriage return. */
export const wordsOf = (note: Annotation): string => (note.contents ?? '').replace(/\r\n?/g, '\n');

/** Starts a new note at `rect`, its card empty; nothing over one that is still open. */
export function startNote(place: MarkPlace, rect: Rect): void {
  if (state.draft !== null) return;
  const id = `${NOTE_ID_PREFIX}${globalThis.crypto.randomUUID()}`;
  set({
    draft: { place, note: null, id, rect, text: '', busy: false, failed: false },
    sheets: [...state.sheets, { id, place, rect, written: false }],
  });
}

/** Opens `note`; nothing over one that is still open. */
export function openNote(place: MarkPlace, note: NoteAnnotation): void {
  if (state.draft !== null) return;
  // Written a moment ago, its page may still list it as it was.
  const { last } = state;
  const now = last?.was === note ? last.now : note;
  if (now === null) return;
  const { id, rect } = now;
  set({ draft: { place, note: now, id, rect, text: wordsOf(now), busy: false, failed: false } });
}

export function typeNote(text: string): void {
  const { draft } = state;
  if (draft === null || draft.busy || draft.text === text) return;
  set({ draft: { ...draft, text, failed: false } });
}

type Written =
  | { readonly kind: 'make'; readonly made: NewAnnotation }
  | { readonly kind: 'change'; readonly text: string }
  | { readonly kind: 'delete' };

/** What leaving `draft` writes; undefined for nothing. */
function writtenBy({ place, note, id, rect, text }: NoteDraft): Written | undefined {
  if (note === null) {
    const style = { color: NOTE_COLOUR, opacity: 1 };
    const made = noteDraft({ pageIndex: place.index, rect, text, style });
    return made && { kind: 'make', made: { ...made, id } };
  }
  const words = text.trim();
  if (words === wordsOf(note).trim()) return undefined;
  return words === '' ? { kind: 'delete' } : { kind: 'change', text: words };
}

const reword =
  (text: string) =>
  (current: Annotation): Annotation | undefined =>
    current.kind === 'text' ? { ...current, contents: text } : undefined;

/** Whether the open note holds words the document has not: nothing may be called saved then. */
export const noteTyped = ({ draft }: NoteState): boolean =>
  draft !== null && writtenBy(draft) !== undefined;

/** What leaving the open note would write, for a page that goes with it open. */
const typed: Typed = (ws) => {
  const { draft } = state;
  const written = draft && writtenBy(draft);
  if (!written) return [];
  // As the text box's: what could not be written is not kept, and leaving the page asks.
  if (draft.failed) return 'untold';
  const target = targetOf(draft.place);
  switch (written.kind) {
    case 'make':
      return comingCreate(target, written.made);
    case 'change':
      return comingUpdate(ws, target, [draft.id], reword(written.text));
    case 'delete':
      return comingDelete(ws, target, [draft.id]);
  }
};

/** The write under way, or the last one. */
let writing: Promise<boolean> = Promise.resolve(true);

/** Leaves the open note (see the module comment): true when nothing is left unsaved. */
export function leaveNote(): Promise<boolean> {
  const { draft } = state;
  if (draft === null) return Promise.resolve(true);
  if (!draft.busy) writing = write(draft, writtenBy(draft));
  return writing;
}

/** Deletes the open note, whatever was typed in it: its card's Delete. */
export function deleteOpenNote(): Promise<boolean> {
  const { draft } = state;
  if (!draft?.note) return leaveNote();
  if (!draft.busy) writing = write(draft, { kind: 'delete' });
  return writing;
}

async function write(draft: NoteDraft, written: Written | undefined): Promise<boolean> {
  const { note, id, place } = draft;
  if (written === undefined) {
    set({ draft: null, sheets: state.sheets.filter((sheet) => sheet.id !== id) });
    tell(false);
    return true;
  }
  set({ draft: { ...draft, busy: true } });
  const target = targetOf(place);
  /** Waits for `change`, just begun: it names the words itself from here on, so they are kept once. */
  const begun = <T>(change: Promise<T>): Promise<T> => {
    handOver();
    return change;
  };
  const done = await serial(async (): Promise<Partial<NoteState> | undefined> => {
    if (written.kind === 'make') {
      const made = await begun(createAnnotations(target, [written.made]));
      const sheets = state.sheets.map((s) => (s.id === id ? { ...s, written: true } : s));
      return made && { sheets };
    }
    if (written.kind === 'delete') {
      const count = await begun(deleteAnnotations(target, [id]));
      return count && note ? { last: { was: note, now: null } } : undefined;
    }
    const change = reword(written.text);
    const [now] =
      (await begun(updateAnnotations(target, [id], change, { action: 'comment' }))) ?? [];
    return now?.kind === 'text' && note ? { last: { was: note, now } } : undefined;
  }).catch(failed);
  if (done === undefined) {
    set({ draft: { ...draft, busy: false, failed: true } });
    tell(true);
    return false;
  }
  set({ ...done, draft: null });
  tell(false);
  return true;
}

function failed(error: unknown): undefined {
  console.warn('Writing a note failed', error);
}

/**
 * Changes a note that is not open: `change` makes the new one, null deletes it. One history step,
 * after those asked for before it; resolves to whether it was written, and says when it was not.
 */
export async function changeNote(
  place: MarkPlace,
  id: string,
  change: ((current: Annotation) => Annotation) | null,
): Promise<boolean> {
  const target = targetOf(place);
  const done = await serial<unknown>(() =>
    change === null
      ? deleteAnnotations(target, [id])
      : updateAnnotations(target, [id], change, { action: 'move' }),
  ).catch(failed);
  tell(done === undefined);
  return done !== undefined;
}

/** The page has painted the new note: the app's own sheet goes. */
export function sheetGone(id: string): void {
  set({ sheets: state.sheets.filter((sheet) => sheet.id !== id) });
}

/** Forgets the open note without writing it. */
export function resetNotes(): void {
  set({ draft: null, sheets: [], last: null });
  failing = false;
}
