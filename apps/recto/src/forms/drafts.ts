/**
 * What is typed or chosen in the fields of a form and is not in the document yet (DSN-165), apart
 * from how it is drawn. A field keeps its draft from the first key until the page has painted
 * what was committed and the form was read again, so nothing blinks between the two and a box
 * pressed again at once goes from what it shows; leaving the field commits it, one undo
 * step for each field. The session keeps what an open field holds, as any open editor's (PF-39).
 *
 * A draft that cannot be written (no face here has one of its letters) stays, and is said.
 */
import { fillEdits, fillField, formRead, formStore } from '@pdf-editor/app-core/forms';
import { beginTyping } from '@pdf-editor/app-core/session';
import type { SourceId } from '@pdf-editor/app-core/workspace';
import type { FormField } from '@pdf-editor/engine';

import { whenPainted } from '../mark/draw';

export type FieldValue = NonNullable<FormField['value']>;

interface Draft {
  readonly source: SourceId;
  readonly name: string;
  readonly value: FieldValue;
  /** Being typed, being written, or written and waiting for the page to paint it. */
  readonly state: 'typed' | 'writing' | 'painting';
  /** Its last change was an undo in the field, which may have come back to the document's value. */
  readonly undone: boolean;
}

export type Drafts = ReadonlyMap<string, Draft>;

/** One key for every place a field stands in. */
export const fieldKey = (source: SourceId, name: string) => `${source}:${name}`;

let drafts: Drafts = new Map();
const listeners = new Set<() => void>();
const failures = new Set<() => void>();
/** The writes under way: a field left is not in the document before its own ends. */
const writes = new Map<string, Promise<void>>();
/** Ends each draft's name in the session (`beginTyping`). */
const kept = new Map<string, () => void>();

function set(key: string, draft: Draft | undefined): void {
  const next = new Map(drafts);
  if (draft === undefined) next.delete(key);
  else next.set(key, draft);
  drafts = next;
  for (const listener of listeners) listener();
}

export const draftStore = {
  getState: (): Drafts => drafts,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Whether something in a field is not in the document: nothing may be called saved then. */
export const fieldsTyped = (all: Drafts): boolean =>
  [...all.values()].some(({ state }) => state !== 'painting');

/** Calls `heard` when a field could not be written, until the returned function. */
export function onFieldFailed(heard: () => void): () => void {
  failures.add(heard);
  return () => failures.delete(heard);
}

function handOver(key: string): void {
  kept.get(key)?.();
  kept.delete(key);
}

/** The field now holds `value`, not committed. */
export function typeField(source: SourceId, name: string, value: FieldValue, undone = false): void {
  const key = fieldKey(source, name);
  set(key, { source, name, value, state: 'typed', undone });
  if (kept.has(key)) return;
  kept.set(
    key,
    beginTyping(() => {
      const draft = drafts.get(key);
      return draft === undefined ? [] : fillEdits(source, name, draft.value);
    }),
  );
}

/** The sheets a field is on now. */
function sheetsOf(key: string): Element[] {
  const fields = document.querySelectorAll<HTMLElement>(`[data-field="${CSS.escape(key)}"]`);
  const pages = [...fields].map((field) => field.closest<HTMLElement>('[data-fields]'));
  return [...new Set(pages.map((page) => page?.dataset.fields))].flatMap((page) => {
    const sheet = document.querySelector(`[data-reader-viewport] [data-page-index="${page}"]`);
    return sheet ? [sheet] : [];
  });
}

/** Commits what is typed in a field; resolves once it is in the document, or could not be. */
export async function leaveField(source: SourceId, name: string): Promise<void> {
  const key = fieldKey(source, name);
  for (let write = writes.get(key); write; write = writes.get(key)) await write;
  const draft = drafts.get(key);
  if (draft?.state !== 'typed') return;
  const write = commit(key, draft);
  writes.set(key, write);
  await write;
  if (writes.get(key) === write) writes.delete(key);
}

async function commit(key: string, draft: Draft): Promise<void> {
  const { source, name } = draft;
  const writing: Draft = { ...draft, state: 'writing' };
  set(key, writing);
  let filled: boolean;
  try {
    const filling = fillField(source, name, draft.value);
    // It names the value itself from here on, so it is kept once.
    handOver(key);
    filled = await filling;
  } catch (error) {
    console.warn('Filling a field failed', error);
    if (drafts.get(key) === writing) {
      typeField(source, name, draft.value);
      for (const heard of failures) heard();
    }
    return;
  }
  if (drafts.get(key) !== writing) return;
  if (!filled) {
    set(key, undefined);
    return;
  }
  const painting: Draft = { ...draft, state: 'painting' };
  set(key, painting);
  const sheets = sheetsOf(key);
  void Promise.all(sheets.map((sheet) => new Promise<void>((done) => whenPainted(sheet, done))))
    .then(() => formRead(source))
    .then(() => {
      if (drafts.get(key) === painting) set(key, undefined);
    });
}

/** Puts `value` into a field at once: a box pressed, a row of a menu chosen. */
export function setField(source: SourceId, name: string, value: FieldValue): Promise<void> {
  typeField(source, name, value);
  return leaveField(source, name);
}

/** Commits every open field; false when one could not be written and still holds its words. */
export async function leaveFields(): Promise<boolean> {
  await Promise.all([...drafts.values()].map(({ source, name }) => leaveField(source, name)));
  return ![...drafts.values()].some(({ state }) => state === 'typed');
}

/** What a field shows: its draft, or what the document holds. */
export const shownValue = (all: Drafts, source: SourceId, field: FormField): FormField['value'] =>
  all.get(fieldKey(source, field.name))?.value ?? field.value;

// A file that closes takes its fields along.
formStore.subscribe(({ sources }, { sources: before }) => {
  if (sources === before) return;
  for (const [key, { source }] of drafts) {
    if (sources[source] !== undefined) continue;
    handOver(key);
    set(key, undefined);
  }
});
