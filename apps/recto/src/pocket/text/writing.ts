/**
 * Changing text on the phone (DSN-178): a pressed paragraph is in the bar, where the phone's own
 * field takes the words, and on its page as it will stand. The editor itself is the desktop's
 * (`edit/state.ts`); this is what lies between it, the field and the screen.
 *
 * - **The press brings the keyboard.** A phone does so only for a field focused in the press itself,
 *   and the engine takes a moment to open the paragraph. So the field has the words the page's
 *   targets know at once, and what is typed meanwhile is put into the paragraph when it is there.
 * - **The field** says only that its text is another; the least change goes into the paragraph
 *   (`change.ts`). The field is written back only where the core made the text another one (a letter
 *   composed, a line break), and never while a letter is being composed in it.
 * - **In sight.** The paragraph is brought over the bar once as it opens and once as the keyboard
 *   comes, never while one types. As it closes the page goes back to where it was, unless a finger
 *   has moved it since.
 */
import {
  type ParagraphSession,
  replaceRange,
  type RunSession,
  selectionOf,
  setRunText,
  type TextRange,
  updateParagraph,
} from '@pdf-editor/app-core/text-edit';
import type { LocatedRun, ParagraphBlock, ParagraphRestyle } from '@pdf-editor/engine';
import { flushSync } from 'react-dom';

import {
  cancelEditing,
  changeLine,
  changeParagraph,
  clearRefusal,
  commit,
  type Editor,
  editStore,
  finishEditing,
  openAt,
  type Place,
  refuse,
  resetEditing,
  styleParagraph,
} from '../../edit/state';
import type { Target } from '../../edit/targets';
import type { Choice } from '../../edit/words';
import type { ReaderPlace } from '../../reader/Reader';
import type { Form } from '../bar/Bar';
import { BAR } from '../bar/Bar';
import { OFF, type Tool, type ToolState, type View } from '../edit/tool';
import { nearAt } from '../read/column';
import { changeOf } from './change';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Text that was pressed and is not open yet. */
export interface Coming {
  readonly place: Place;
  readonly kind: Target['kind'];
  readonly key: string;
  /** The words the field was given. */
  readonly text: string;
}

/** What it is made of (`index.tsx`): its two forms of the bar, and the layer over the pages. */
export interface Parts {
  readonly form: (open: boolean) => Form;
  readonly lay: () => () => void;
}

/** A finger that moved less than this pressed. */
const SLOP = 10;

/** The height of a line in the field, CSS px (`text.module.css`). */
const LINE = 24;

/** The whole text of a target. */
const wordsOf = (target: Target): string =>
  target.kind === 'paragraph' ? target.block.text : target.run.text;
const textOf = ({ session }: Editor): string => ('laid' in session ? session.state : session).text;
const rangeOf = ({ session }: Editor): TextRange =>
  'laid' in session ? selectionOf(session.state) : session.selection;
/** The piece of the page that is open. */
const pieceOf = ({ session }: Editor): ParagraphBlock | LocatedRun =>
  'laid' in session ? session.block : session.run;

/** `text` in the place of `range`, in the open editor. */
function put({ session }: Editor, { start, end }: TextRange, text: string): void {
  if ('laid' in session) changeParagraph(typedIn(session, { start, end }, text));
  else changeLine(typedOn(session, { start, end }, text));
}
const typedIn = (session: ParagraphSession, range: TextRange, text: string) =>
  updateParagraph(session, replaceRange(session.state, range, text));
function typedOn(session: RunSession, { start, end }: TextRange, text: string): RunSession {
  const caret = start + text.length;
  const next = session.text.slice(0, start) + text + session.text.slice(end);
  return setRunText(session, next, { start: caret, end: caret });
}

export class Writing implements Tool {
  coming: Coming | undefined;

  private state: ToolState = OFF;
  private readonly heard = new Set<() => void>();
  private on = false;
  private view: View = { handle: null, top: 0, foot: 0 };
  private field: HTMLTextAreaElement | undefined;
  private composing = false;
  /** The text is open, and waits for the word that was begun before it was. */
  private late: (() => void) | undefined;
  /** Resolves once the page shows the open paragraph as typed. */
  private ready: (() => Promise<void>) | undefined;
  private lets: (() => void)[] = [];
  /** The last press on text; a newer one makes the older stale. */
  private run = 0;
  /** The pressed text is open, or is not to be. */
  private opened: Promise<void> = Promise.resolve();

  constructor(private readonly parts: Parts) {}

  readonly getState = (): ToolState => this.state;
  readonly subscribe = (heard: () => void): (() => void) => {
    this.heard.add(heard);
    return () => this.heard.delete(heard);
  };

  /** Text is in the bar. */
  private get open(): boolean {
    const { editor } = editStore.getState();
    return this.coming !== undefined || (editor !== null && !editor.settling);
  }

  private readonly tell = (): void => {
    const { editor } = editStore.getState();
    const { open } = this;
    const depth = !this.on ? 0 : open ? 2 : 1;
    const writing = editor !== null && (editor.busy || editor.settling);
    const was = this.state.depth;
    if (depth === 0) this.state = OFF;
    else if (depth !== was || writing !== this.state.writing) {
      const form = depth === was ? this.state.form : this.parts.form(open);
      this.state = { form, depth, holds: true, writing, offers: !open };
    }
    if (was === 2 && depth < 2) this.goBack(depth === 1);
    for (const heard of this.heard) heard();
  };

  start(): void {
    if (this.on) return;
    this.on = true;
    this.lets = [this.parts.lay(), editStore.subscribe(this.tell)];
    this.tell();
  }

  back(): void {
    if (this.state.depth === 2) void this.finish();
    else void this.leave();
  }

  /**
   * Writes the open text and closes it, once the page shows it as typed; `choice` makes it fit
   * first. False when it cannot be written: it stays open and says why (TXT-31).
   */
  async finish(choice?: Choice): Promise<boolean> {
    const { run } = this;
    await this.opened;
    if (this.late !== undefined) this.compose(false);
    await this.ready?.();
    // Other text was pressed meanwhile: that press writes this one.
    if (run !== this.run) return !this.open;
    return choice === undefined ? finishEditing() : commit(choice);
  }

  async leave(): Promise<boolean> {
    if (!this.on) return true;
    // Nothing is to glide under whatever comes now.
    const { from } = this;
    this.from = undefined;
    if (!(await this.finish())) {
      this.from = from;
      return false;
    }
    this.on = false;
    this.run += 1;
    this.coming = undefined;
    for (const let_ of this.lets) let_();
    this.lets = [];
    resetEditing();
    this.tell();
    return true;
  }

  /** Changes the look of the paragraph in the bar, though its page may still be opening it. */
  async style(change: ParagraphRestyle): Promise<void> {
    const { run } = this;
    await this.opened;
    if (this.late !== undefined) this.compose(false);
    if (run === this.run) await styleParagraph(change);
  }

  /** Closes the open text without writing it. */
  discard(): void {
    cancelEditing();
  }

  /** A press on a page, beside its text. */
  beside(): void {
    clearRefusal();
    if (this.open) void this.finish();
  }

  /**
   * A press on text, at `on` in its page's user space and `at` in the window. Called in the press
   * itself.
   */
  press(place: Place, target: Target, on: Point, at: Point): void {
    if (target.kind === 'line' && target.refusal !== undefined) {
      const { run, refusal } = target;
      void this.finish().then((closed) => {
        if (closed && this.on) refuse(place, run, refusal);
      });
      return;
    }
    if (this.late !== undefined) this.compose(false);
    const run = ++this.run;
    const { editor } = editStore.getState();
    const was = editor === null ? undefined : pieceOf(editor);
    const shown = this.ready?.() ?? Promise.resolve();
    if (this.state.depth < 2 || this.moved) this.keepPlace();
    const text = wordsOf(target);
    flushSync(() => {
      this.coming = { place, kind: target.kind, key: target.key, text };
      this.tell();
    });
    // A word still being composed in the field is in the text it was typed in.
    this.composing = false;
    this.fill(text, { start: text.length, end: text.length });
    this.field?.focus({ preventScroll: true });
    this.spot = this.view.handle?.under(at);
    this.typed = false;
    void this.aim();
    const index = target.kind === 'paragraph' ? target.block.ref.index : undefined;
    this.opened = shown.then(() => openAt(place, on, index)).then(() => this.arrived(run, was));
  }

  /** What was pressed is open, or cannot be: the field is the open editor's from here on. */
  private arrived(run: number, was: ParagraphBlock | LocatedRun | undefined): void {
    const { coming, field } = this;
    if (run !== this.run || coming === undefined) return;
    if (this.composing && editStore.getState().editor !== null) {
      this.late = () => this.arrived(run, was);
      return;
    }
    this.coming = undefined;
    const { editor } = editStore.getState();
    const typed = field === undefined ? undefined : changeOf(coming.text, field.value);
    if (editor !== null && !editor.settling && pieceOf(editor) !== was && typed !== undefined) {
      const caret = rangeOf(editor).end;
      const { length } = coming.text;
      // At the field's end, where the caret waited: it was meant for where the text was pressed.
      const there = typed.end === length;
      const range =
        textOf(editor) !== coming.text
          ? { start: caret, end: caret }
          : there
            ? { start: Math.max(0, caret - (typed.end - typed.start)), end: caret }
            : typed;
      put(editor, range, typed.text);
    }
    this.refill();
    this.tell();
  }

  // --- The field ----------------------------------------------------------------------------------
  /** The bar's field is there, until the returned function. */
  readonly attach = (field: HTMLTextAreaElement): (() => void) => {
    this.field = field;
    this.composing = false;
    this.refill();
    // A press on a control leaves the field its focus, so the keyboard stays.
    const form = field.closest('[data-form]');
    const keep = (event: Event) => {
      if (event.target !== field) event.preventDefault();
    };
    form?.addEventListener('mousedown', keep);
    // Beside Done, over a note or on a phone just turned, its lines are of another length.
    let wide = field.clientWidth;
    const widths = new ResizeObserver(() => {
      if (field.clientWidth === wide) return;
      wide = field.clientWidth;
      this.size();
    });
    widths.observe(field);
    return () => {
      widths.disconnect();
      form?.removeEventListener('mousedown', keep);
      if (this.field === field) this.field = undefined;
    };
  };

  /** The open paragraph is on its page, until the returned function. */
  draws(ready: () => Promise<void>): () => void {
    this.ready = ready;
    return () => {
      if (this.ready === ready) this.ready = undefined;
    };
  }

  compose(on: boolean): void {
    this.composing = on;
    if (on) return;
    const { late } = this;
    this.late = undefined;
    if (late === undefined) this.input();
    else {
      this.size();
      late();
    }
  }

  /** The field's text is another. */
  input(): void {
    const { field } = this;
    this.size();
    // Not open yet: it is put in then.
    if (field === undefined || this.coming !== undefined) return;
    this.typed = true;
    const { editor } = editStore.getState();
    if (editor === null) return;
    const change = changeOf(textOf(editor), field.value);
    if (change === undefined) return;
    put(editor, change, change.text);
    const now = editStore.getState().editor;
    if (now !== null && textOf(now) !== field.value) this.refill();
  }

  /** The open text and its caret, in the field. */
  private refill(): void {
    const { editor } = editStore.getState();
    if (editor !== null && this.coming === undefined) this.fill(textOf(editor), rangeOf(editor));
  }

  private fill(text: string, { start, end }: TextRange): void {
    const { field } = this;
    if (field === undefined || this.composing) return;
    if (field.value !== text) field.value = text;
    field.setSelectionRange(start, end);
    this.size();
    // Nothing brings a caret that was set into sight; its lines are all as long.
    const over = field.scrollHeight - field.clientHeight;
    const line = (end / Math.max(1, text.length)) * field.scrollHeight;
    if (over > 0) field.scrollTop = line - field.clientHeight / 2;
    this.settle();
  }

  /** Puts the caret at `offset` of the open paragraph, where its page was pressed. */
  caret(offset: number): void {
    this.field?.setSelectionRange(offset, offset);
    this.field?.focus({ preventScroll: true });
  }

  /** The field is as high as its text, up to what its style allows. */
  private size(): void {
    const { field } = this;
    if (field === undefined) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
    this.settle();
  }

  /** Its lines stand whole: none is cut at its edges. */
  private settle(): void {
    const { field } = this;
    if (field !== undefined) field.scrollTop = Math.round(field.scrollTop / LINE) * LINE;
  }

  // --- The page -----------------------------------------------------------------------------------
  /** Where the page was as the text was pressed. */
  private from: ReaderPlace | undefined;
  /** A finger has moved the page since. */
  private moved = false;
  /** Something was typed: the page is let stand. */
  private typed = false;
  /** Where on its page the text was pressed. */
  private spot: { readonly page: number; readonly x: number; readonly y: number } | undefined;
  /** What the bar and the keyboard took as the text was last brought over them. */
  private foot = 0;
  private unwatch: (() => void) | undefined;

  see(view: View): void {
    this.view = view;
    if (this.state.depth < 2) return;
    if (view.foot > this.foot && !this.typed) void this.aim();
  }

  private keepPlace(): void {
    const { handle } = this.view;
    if (handle === null) return;
    const at = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.from = { ...handle.under(at), at, times: handle.times() };
    this.moved = false;
    this.unwatch?.();
    const given = new AbortController();
    const how = { signal: given.signal, passive: true } as const;
    this.unwatch = () => given.abort();
    let first: Touch | undefined;
    handle.viewport.addEventListener(
      'touchstart',
      ({ touches }) => {
        first = touches[0];
      },
      how,
    );
    handle.viewport.addEventListener(
      'touchmove',
      ({ touches: [touch, second] }) => {
        const [x, y] = [touch?.clientX ?? 0, touch?.clientY ?? 0];
        const by = first === undefined ? 0 : Math.hypot(x - first.clientX, y - first.clientY);
        if (second !== undefined || by > SLOP) this.moved = true;
      },
      how,
    );
    handle.viewport.addEventListener('wheel', () => (this.moved = true), how);
  }

  private goBack(glide: boolean): void {
    const { from } = this;
    this.unwatch?.();
    this.unwatch = undefined;
    this.from = undefined;
    if (glide && !this.moved && from !== undefined) this.view.handle?.show(from);
  }

  /** Brings the pressed line to the middle of what is free over the bar, its column in full. */
  private async aim(): Promise<void> {
    const { spot, run } = this;
    this.foot = this.view.foot;
    if (spot === undefined) return;
    const near = await nearAt(spot.page, spot.x, spot.y, window.innerWidth);
    if (run !== this.run || !this.open || this.moved || this.typed) return;
    // As wide as the page, or no column: the whole width shows it all.
    const { times, middle } = Number.isNaN(near.middle) ? { times: 1, middle: 0.5 } : near;
    const { handle, top, foot } = this.view;
    const bar = this.field?.closest<HTMLElement>('[data-form]')?.offsetHeight ?? BAR;
    const over = window.innerHeight - (foot - BAR + bar);
    const at = { x: window.innerWidth / 2, y: (top + over) / 2 };
    handle?.show({ page: spot.page, x: middle, y: spot.y, at, times });
  }
}
