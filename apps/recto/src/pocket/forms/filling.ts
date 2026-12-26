/**
 * Filling a form on the phone (DSN-177): which field is open, and the way from one to the next.
 * What is typed and how it is written is `forms/drafts.ts`, the same as on the large screen.
 *
 * - **Leaving** a field closes it at once and writes it behind the closed bar. One that cannot be
 *   written (no face here has a letter of it) comes back open, and the bar says so: its words are
 *   never lost. A document gone meanwhile has it open when it is on screen again. Of several the
 *   bar says one, and the next once nothing is open: each is written only when it was left anew.
 * - **Next** goes where one types, in the document's order, over its pages. Boxes and choices are
 *   passed over: they are answered with a tap on the page, and the keyboard stays from the first
 *   field to Done.
 */
import { ensureForm, type FieldStop, formStore, pageStops } from '@pdf-editor/app-core/forms';
import { type DocumentId, documentSources, workspaceStore } from '@pdf-editor/app-core/workspace';
import type { FormField } from '@pdf-editor/engine';
import { fieldText } from '@pdf-editor/engine/forms';
import { flushSync } from 'react-dom';

import {
  draftStore,
  fieldKey,
  type FieldValue,
  leaveField,
  onFieldFailed,
  typeField,
} from '../../forms/drafts';
import { pressed, stopKey } from '../../forms/place';
import { Sight } from './sight';

export interface Open {
  readonly stop: FieldStop;
  /** It is typed in; else it is picked from rows. */
  readonly typed: boolean;
}

export interface FillState {
  readonly open: Open | undefined;
  /** What is open could not be written, and the bar says so. */
  readonly failed: boolean;
  /** Fields on their way into the document. */
  readonly writing: number;
  /** The fields can be pressed. */
  readonly allowed: boolean;
}

/** Whether Next goes to `field`: one that is typed in, and has no rows to pick from. */
const typedIn = (field: FormField) => field.kind === 'text';

/** What to call a field: its tooltip, or its name where that is a word and not a path in a file. */
export function nameOf({ tooltip, name }: Pick<FormField, 'tooltip' | 'name'>): string | undefined {
  const said = tooltip?.trim();
  if (said) return said;
  return /[[._]/.test(name) ? undefined : name;
}

/** The next field after `from` that is typed in; undefined after the last. */
export function nextTyped(document: DocumentId, from: FieldStop): FieldStop | undefined {
  const doc = workspaceStore.getState().workspace.documents[document];
  if (doc === undefined) return undefined;
  const { sources } = formStore.getState();
  const stops = doc.pages.flatMap((page) => pageStops(sources, page));
  const at = stops.findIndex((stop) => stopKey(stop) === stopKey(from));
  const own = fieldKey(from.source, from.field.name);
  return stops.find(
    ({ source, field }, i) =>
      i > at && at >= 0 && typedIn(field) && fieldKey(source, field.name) !== own,
  );
}

/** A field as the document now has it: a stop is what it was as the page was drawn. */
export const fieldNow = (
  sources: ReturnType<typeof formStore.getState>['sources'],
  { source, field }: FieldStop,
): FormField => sources[source]?.find(({ name }) => name === field.name) ?? field;

export class Filling {
  private state: FillState = { open: undefined, failed: false, writing: 0, allowed: false };
  private readonly heard = new Set<() => void>();
  private readonly writes = new Set<Promise<void>>();
  private document: DocumentId | undefined;
  /** Refused and not said yet: its document had gone, or another one is being said. */
  private readonly refused = new Map<DocumentId, Open[]>();
  /** What has the focus while a field is open: the bar's field, or the row that is chosen. */
  private control: HTMLElement | null = null;
  /** The last field was opened by a finger: no ring says where the keyboard is. */
  private byHand = true;
  readonly sight = new Sight();

  readonly getState = (): FillState => this.state;
  readonly subscribe = (heard: () => void): (() => void) => {
    this.heard.add(heard);
    return () => this.heard.delete(heard);
  };
  private set(next: Partial<FillState>): void {
    this.state = { ...this.state, ...next };
    for (const heard of this.heard) heard();
  }

  follow(document: DocumentId | undefined, allowed: boolean): void {
    if (document !== this.document) {
      const { open, failed } = this.state;
      const was = this.document;
      this.sight.close(false);
      this.document = document;
      const back = this.waiting();
      this.set({ open: back, failed: back !== undefined, allowed });
      if (open !== undefined && was !== undefined) {
        if (failed) this.refused.set(was, [open, ...(this.refused.get(was) ?? [])]);
        else void this.write(open, was);
      }
    } else if (allowed !== this.state.allowed) this.set({ allowed });
    const doc = document && workspaceStore.getState().workspace.documents[document];
    if (doc) for (const source of documentSources(doc)) ensureForm(source);
  }

  /** The control of the open field, which the focus goes to. */
  readonly hold = (control: HTMLElement | null): void => {
    this.control = control;
  };

  /** Does what opens a field and takes the focus there, the caret after the words: all in the press
   * itself, or an iPhone brings no keyboard. */
  readonly show = (open: () => void): void => {
    flushSync(open);
    const el = this.control;
    if (el === null) return;
    this.focus(el);
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      el.setSelectionRange(el.value.length, el.value.length);
      // An empty one shows its name, from the beginning.
      if (el.value !== '') el.scrollTo(el.scrollWidth, el.scrollHeight);
    }
  };

  /** Focuses `el`; no ring is drawn round what a finger opened, until a key is pressed there. */
  focus(el: HTMLElement): void {
    if (this.byHand) {
      el.dataset.quiet = '';
      const loud = () => delete el.dataset.quiet;
      for (const type of ['keydown', 'blur']) el.addEventListener(type, loud, { once: true });
    }
    el.focus({ preventScroll: true });
  }

  open(stop: FieldStop, byHand = true, typed = typedIn(stop.field)): void {
    const { open } = this.state;
    if (open !== undefined && stopKey(open.stop) !== stopKey(stop)) void this.write(open);
    this.byHand = byHand;
    this.set({ open: { stop, typed }, failed: false });
    this.sight.open(stop, typed);
  }

  type(text: string): void {
    const { open } = this.state;
    if (open === undefined) return;
    const field = fieldNow(formStore.getState().sources, open.stop);
    typeField(open.stop.source, field.name, fieldText(field, text));
  }

  /** A row pressed: the answer, or one of several until Done. */
  pick(option: string): void {
    const { open } = this.state;
    if (open === undefined) return;
    const { source, field } = open.stop;
    if (!field.multiSelect) {
      typeField(source, field.name, option);
      this.close();
      return;
    }
    const value = draftStore.getState().get(fieldKey(source, field.name))?.value ?? field.value;
    const chosen = new Set(typeof value === 'object' ? value : [value]);
    if (!chosen.delete(option)) chosen.add(option);
    typeField(
      source,
      field.name,
      (field.options ?? []).filter((one) => chosen.has(one)),
    );
  }

  /** A box pressed; false when that changes nothing. A field that is open stays so: the page and
   * the keyboard hold still under the finger. */
  press(stop: FieldStop): boolean {
    const { source, widget } = stop;
    const field = fieldNow(formStore.getState().sources, stop);
    const value = draftStore.getState().get(fieldKey(source, field.name))?.value ?? field.value;
    const next = pressed(field, widget, value);
    if (next === undefined) return false;
    typeField(source, field.name, next);
    void this.write({ stop, typed: false });
    return true;
  }

  after(stop: FieldStop): FieldStop | undefined {
    return this.document && nextTyped(this.document, stop);
  }

  next(): void {
    const { open } = this.state;
    const to = open && this.after(open.stop);
    if (to === undefined) this.close();
    else this.open(to, this.byHand);
  }

  /** Closes what is open, and its words are written; `back`: the page goes back to its place. */
  close(back = true): void {
    const { open } = this.state;
    if (open === undefined) return;
    this.focusOnPage(open.stop);
    this.set({ open: undefined, failed: false });
    this.sight.close(back);
    void this.write(open).then(() => this.sayNext());
  }

  /** What was refused was read: its words are there to be changed. */
  again(): void {
    const { open } = this.state;
    if (open?.typed) {
      this.set({ failed: false });
      // The page may have been elsewhere since, or another document's.
      this.sight.open(open.stop, true);
      return;
    }
    // Nothing of it can be changed here: the box is as it was.
    if (open !== undefined) {
      const { source } = open.stop;
      const field = fieldNow(formStore.getState().sources, open.stop);
      const empty: FieldValue = field.multiSelect ? [] : field.kind === 'checkbox' ? false : '';
      typeField(source, field.name, field.value ?? empty);
      void leaveField(source, field.name);
    }
    this.set({ open: undefined, failed: false });
    this.sight.close(true);
    this.sayNext();
  }

  /** Whether everything typed is in the document. */
  async leave(): Promise<boolean> {
    if (this.state.failed) return false;
    this.close(false);
    while (this.writes.size > 0) await Promise.all(this.writes);
    this.sayNext();
    return this.state.open === undefined;
  }

  /** The focus goes back to the field on the page, before the bar gives it to its next form. */
  private focusOnPage(stop: FieldStop): void {
    const el = document.querySelector<HTMLElement>(
      `[data-fields] [data-stop="${CSS.escape(stopKey(stop))}"]`,
    );
    if (el !== null) this.focus(el);
  }

  private write(open: Open, document = this.document): Promise<void> {
    const { source, field } = open.stop;
    const key = fieldKey(source, field.name);
    const left = draftStore.getState().get(key);
    if (left === undefined || document === undefined) return Promise.resolve();
    let refused = false;
    const deaf = onFieldFailed(() => {
      const draft = draftStore.getState().get(key);
      // Typed in again meanwhile, it is not the one that failed.
      if (draft?.state === 'typed' && draft.value === left.value) refused = true;
    });
    const write = leaveField(source, field.name).then(() => {
      deaf();
      this.writes.delete(write);
      this.set({ writing: this.writes.size });
      if (refused) this.refuse(open, document);
    });
    this.writes.add(write);
    this.set({ writing: this.writes.size });
    return write;
  }

  /** Says that `open` was refused: now, or later while another one is said. */
  private refuse(open: Open, document: DocumentId): void {
    if (document !== this.document || this.state.failed) {
      this.refused.set(document, [...(this.refused.get(document) ?? []), open]);
      return;
    }
    const { open: other } = this.state;
    this.set({ open, failed: true });
    this.sight.open(open.stop, open.typed);
    if (other !== undefined && stopKey(other.stop) !== stopKey(open.stop)) void this.write(other);
  }

  /** The next of this document's refused fields; one mended meanwhile is none any more. */
  private waiting(): Open | undefined {
    const all = (this.document && this.refused.get(this.document)) ?? [];
    for (let next = all.shift(); next; next = all.shift()) {
      const { source, field } = next.stop;
      if (draftStore.getState().get(fieldKey(source, field.name))?.state === 'typed') return next;
    }
    return undefined;
  }

  /** Once nothing is open, the bar says the next refused field. */
  private sayNext(): void {
    const next = this.state.open === undefined ? this.waiting() : undefined;
    if (next !== undefined && this.document !== undefined) this.refuse(next, this.document);
  }
}
