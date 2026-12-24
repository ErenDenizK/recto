/**
 * Selecting and copying the document's text while reading (DSN-162).
 *
 * - **Two marks.** A selection is two places in the document's text (`marks.ts`), and the
 *   system's own selection shows the part of it whose pages are laid: a page scrolled away takes
 *   its lines with it, never the selection. What a finger's handles, a screen reader or the
 *   keyboard change on the system's selection is read back into the marks.
 * - **A mouse** is followed here, because over the room between lines, columns and pages the
 *   browsers guess, each in its own way: the nearest text in the column under the pointer is
 *   taken. One press sets the start, two take the word, three the printed line, and a drag goes
 *   on in the same measure; Shift takes the selection on from where it began. Held at the
 *   window's edge the pages scroll. A finger or a pen is the system's alone.
 * - **Mod+A** is the whole document, as good readers have it.
 * - **Copying** gives the page's text between the marks. Pages of a long selection that were not
 *   read yet are read then, and the clipboard is filled once they are; a copy made meanwhile is
 *   the one that stays. One whose text cannot be read, or that the clipboard refuses, leaves the
 *   clipboard as it was and is said.
 * - **What can be done to it** stands beside it once it rests (`resting.ts`, DSN-164), told of
 *   every change of the selection and of the pages laid (`watch`).
 */
import { rangeBoxes, rowAt, type TextRange, textNear, wordAt } from '@pdf-editor/app-core/viewer';
import type { VirtualPage } from '@pdf-editor/app-core/workspace';
import { createContext, use } from 'react';

import { textFailed } from './failed';
import { compareMarks, type Laid, laidText, type Mark, markOf, placeOf } from './marks';
import { hurryText, knownText, readText } from './pages';

/** Nearer to the window's edge than this a drag scrolls the pages, by at most so much a frame. */
const EDGE = 28;
const FASTEST = 28;
/** Further from any text than this a second press takes no word, CSS px. */
const REACH = 12;
/** Pages are parted by a new line when they are copied. */
const PAGE_BREAK = '\n';

const EDITABLE = 'input, textarea, [contenteditable]';
/** What is pressed for itself. */
const PRESSED = `a, button, label, [role="listbox"], [role="link"], [role="button"], ${EDITABLE}`;

interface Marks {
  readonly anchor: Mark;
  readonly focus: Mark;
}

interface Press {
  /** Where it began, and where the pointer is now, in the window. */
  readonly start: { readonly x: number; readonly y: number };
  now: { x: number; y: number };
  /** 1 a letter, 2 a word, 3 a line. */
  readonly count: number;
  /** What it began on; not known before that page's text is. */
  origin: readonly [Mark, Mark] | undefined;
  /** The page pressed, while its text is waited for. */
  readonly page: number | undefined;
  readonly held: boolean;
}

/** Told that the selection is another (`changed`), or only that the pages under it were laid. */
type Watcher = (changed: boolean) => void;

/** A box in the window, CSS px. */
export interface ClientBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export class TextSelection {
  private marks: Marks | undefined;
  private readonly laid = new Map<number, Laid>();
  /** The system's selection as it was last set here. */
  private shown: readonly [Node, number, Node, number] | undefined;
  private press: Press | undefined;
  private frame = 0;
  private queued = false;
  private copies = 0;
  private readonly watchers = new Set<Watcher>();

  private viewport: HTMLElement | undefined;
  private pages: () => readonly VirtualPage[] = () => [];
  private most = 3;

  /**
   * Follows the pointer over `viewport`, the keys and the clipboard until the returned function.
   * Without `words` a second press is not a word: on a phone it is a double tap (DSN-141).
   */
  attach(
    viewport: HTMLElement,
    pages: () => readonly VirtualPage[],
    { words }: { readonly words: boolean },
  ): () => void {
    this.viewport = viewport;
    this.pages = pages;
    this.most = words ? 3 : 1;
    const own = new AbortController();
    const { signal } = own;
    let mouse = false;
    viewport.addEventListener('pointerdown', (e) => void (mouse = e.pointerType === 'mouse'), {
      capture: true,
      signal,
    });
    // A tap sends a mouse's events after its own: those are the system's to read.
    viewport.addEventListener('mousedown', (e) => mouse && this.down(e), { signal });
    window.addEventListener('mousemove', (e) => this.move(e), { signal });
    window.addEventListener('mouseup', () => this.up(), { signal });
    window.addEventListener('blur', () => this.up(), { signal });
    window.addEventListener('keydown', (e) => this.key(e), { signal });
    document.addEventListener('selectionchange', () => this.changed(), { signal });
    document.addEventListener('copy', (e) => this.copy(e), { signal });
    viewport.addEventListener(
      'click',
      (e) => {
        // A tap on other text is the system's to read; beside any, on what takes no selection,
        // it would leave the text selected, and one whose lines are all out of sight.
        const text = e.target instanceof Element && e.target.closest('[data-line]') !== null;
        if (!mouse && (!text || this.shown === undefined)) this.clear();
      },
      { signal },
    );
    return () => {
      own.abort();
      this.press = undefined;
      this.up();
      this.clear();
      this.viewport = undefined;
    };
  }

  /** What is selected, its first place first; undefined when nothing is. */
  get range(): readonly [Mark, Mark] | undefined {
    if (!this.marks) return undefined;
    const { anchor, focus } = this.marks;
    const order = compareMarks(anchor, focus);
    return order === 0 ? undefined : order < 0 ? [anchor, focus] : [focus, anchor];
  }

  /** Lets this selection go when the returned function is called, unless it is another by then. */
  hold(): () => void {
    const held = this.marks;
    return () => {
      const { marks } = this;
      if (!held || !marks) return;
      if (compareMarks(held.anchor, marks.anchor) || compareMarks(held.focus, marks.focus)) return;
      this.clear();
    };
  }

  /** The printed rows selected on the pages laid, in the window. */
  rows(): ClientBox[] {
    const { range } = this;
    if (!range) return [];
    const [from, to] = range;
    return [...this.laid].flatMap(([page, { el, text, width }]) => {
      if (page < from.page || page > to.page) return [];
      const at = el.getBoundingClientRect();
      const scale = at.width / width;
      return rangeBoxes(text, [
        page === from.page ? from.offset : 0,
        page === to.page ? to.offset : Infinity,
      ]).map((box) => ({
        x: at.left + box.left * scale,
        y: at.top + box.top * scale,
        w: box.width * scale,
        h: box.height * scale,
      }));
    });
  }

  /** Tells `watcher` of the selection until the returned function. */
  watch(watcher: Watcher): () => void {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  }

  private tell(changed: boolean): void {
    for (const watcher of this.watchers) watcher(changed);
  }

  /** A page's text is laid in `el`, until the returned function. */
  lay(page: number, laid: Laid): () => void {
    this.laid.set(page, laid);
    laidText.set(laid.el, laid.text);
    this.soon();
    return () => {
      if (this.laid.get(page) === laid) this.laid.delete(page);
      this.soon();
    };
  }

  clear(): void {
    this.set(undefined);
  }

  // -- The mouse ------------------------------------------------------------

  private down(event: MouseEvent): void {
    const { viewport } = this;
    const target = event.target as Element;
    // With Ctrl a press is a Mac's right one.
    if (!viewport || event.button !== 0 || event.ctrlKey || event.defaultPrevented) return;
    if (target.closest(PRESSED)) return;
    const box = viewport.getBoundingClientRect();
    const { clientX: x, clientY: y } = event;
    // The scroll bars.
    if (x - box.left >= viewport.clientWidth || y - box.top >= viewport.clientHeight) {
      return;
    }
    event.preventDefault();
    viewport.focus({ preventScroll: true });
    const sheet = target.closest<HTMLElement>('[data-page-index]');
    this.press = {
      start: { x, y },
      now: { x, y },
      count: Math.min(this.most, event.detail),
      origin: event.shiftKey && this.marks ? [this.marks.anchor, this.marks.anchor] : undefined,
      page: sheet ? Number(sheet.dataset.pageIndex) : undefined,
      held: true,
    };
    if (!event.shiftKey) this.clear();
    hurryText(true);
    this.follow();
  }

  private move(event: MouseEvent): void {
    const { press } = this;
    if (!press?.held) return;
    if (event.buttons % 2 === 0) {
      this.up();
      return;
    }
    press.now = { x: event.clientX, y: event.clientY };
    this.follow();
    if (this.frame === 0) this.frame = requestAnimationFrame(this.scroll);
  }

  private up(): void {
    // One whose page is still being read takes its word when it comes.
    if (this.press)
      this.press = this.waits(this.press) ? { ...this.press, held: false } : undefined;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.press === undefined) hurryText(false);
  }

  /** Held near the window's edge, the pages scroll under the pointer. */
  private readonly scroll = (): void => {
    this.frame = 0;
    const { press, viewport } = this;
    if (!press?.held || !viewport) return;
    const box = viewport.getBoundingClientRect();
    const by = (at: number, from: number, to: number) => {
      const past = at < from + EDGE ? at - from - EDGE : at > to - EDGE ? at - to + EDGE : 0;
      return Math.max(-FASTEST, Math.min(FASTEST, past / 2));
    };
    const [x, y] = [by(press.now.x, box.left, box.right), by(press.now.y, box.top, box.bottom)];
    if (x === 0 && y === 0) return;
    viewport.scrollBy(x, y);
    this.follow();
    this.frame = requestAnimationFrame(this.scroll);
  };

  /** Whether the text of the page pressed is still on its way: `lay` comes back here with it. */
  private waits({ origin, page }: Press): boolean {
    if (origin || page === undefined || this.laid.has(page)) return false;
    return this.pages()[page] !== undefined;
  }

  /** Takes the selection from what was pressed to where the pointer is. */
  private follow(): void {
    const { press } = this;
    if (!press || this.waits(press)) return;
    press.origin ??= this.unitAt(press.start, press.count);
    const at = this.unitAt(press.now, press.count);
    if (press.origin && at) {
      const [from, to] = press.origin;
      if (compareMarks(at[0], from) < 0) this.set({ anchor: to, focus: at[0] });
      else this.set({ anchor: from, focus: compareMarks(at[1], to) < 0 ? to : at[1] });
    }
    if (!press.held) this.up();
  }

  /** The letter's edge, the word or the line at a point of the window. */
  private unitAt(at: { x: number; y: number }, count: number): [Mark, Mark] | undefined {
    let page = -1;
    let nearest: { readonly laid: Laid; readonly box: DOMRect } | undefined;
    let least = Infinity;
    for (const [index, laid] of this.laid) {
      if (laid.text.lines.length === 0) continue;
      const box = laid.el.getBoundingClientRect();
      const d = Math.hypot(
        Math.max(box.left - at.x, 0, at.x - box.right),
        Math.max(box.top - at.y, 0, at.y - box.bottom),
      );
      if (d < least) [page, nearest, least] = [index, { laid, box }, d];
    }
    if (nearest === undefined) return undefined;
    const { laid, box } = nearest;
    const scale = box.width / laid.width;
    const point = { x: (at.x - box.left) / scale, y: (at.y - box.top) / scale };
    const near = textNear(laid.text, point);
    if (near === undefined) return undefined;
    let range: TextRange = [near.offset, near.offset];
    if (count > 1 && near.away * scale <= REACH) {
      range =
        count === 2 ? wordAt(laid.text, near.line.start + near.char) : rowAt(laid.text, near.line);
    }
    return [
      { page, offset: range[0] },
      { page, offset: range[1] },
    ];
  }

  // -- The keys -------------------------------------------------------------

  private key(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    if (event.key.toLowerCase() !== 'a' || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
    event.preventDefault();
    this.all();
  }

  private all(): void {
    const last = this.pages().length - 1;
    this.set({ anchor: { page: 0, offset: 0 }, focus: { page: last, offset: Infinity } });
  }

  // -- The system's selection -----------------------------------------------

  private set(marks: Marks | undefined): void {
    const had = this.marks !== undefined;
    this.marks = marks;
    this.show();
    if (had || marks) this.tell(true);
  }

  /** Shows the selection once this turn's pages have come and gone. */
  private soon(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.follow();
      this.show();
      this.tell(false);
    });
  }

  /** Puts the system's selection on the part of the marks whose pages are laid. */
  private show(): void {
    const selection = document.getSelection();
    if (!selection) return;
    const { marks } = this;
    const back = marks !== undefined && compareMarks(marks.focus, marks.anchor) < 0;
    const from = back ? marks.focus : marks?.anchor;
    const to = back ? marks.anchor : marks?.focus;
    const pages = [...this.laid.keys()]
      .filter((page) => from && to && this.range && page >= from.page && page <= to.page)
      .sort((a, b) => a - b);
    const first = this.laid.get(pages[0] ?? -1);
    const last = this.laid.get(pages.at(-1) ?? -1);
    if (!first || !last || !from || !to) {
      if (this.shown !== undefined) selection.removeAllRanges();
      this.shown = undefined;
      return;
    }
    const start = placeOf(first, pages[0] === from.page ? from.offset : 0, 'from');
    const end = placeOf(last, pages.at(-1) === to.page ? to.offset : Infinity, 'to');
    const [a, f] = back ? [end, start] : [start, end];
    const now = [...a, ...f] as const;
    if (this.isShown(selection, now)) return;
    selection.setBaseAndExtent(...now);
    this.shown = now;
  }

  private isShown(
    selection: Selection,
    shown: readonly [Node, number, Node, number] | undefined,
  ): boolean {
    return (
      selection.anchorNode === shown?.[0] &&
      selection.anchorOffset === shown[1] &&
      selection.focusNode === shown[2] &&
      selection.focusOffset === shown[3]
    );
  }

  /** The system's selection changed: by what is shown here, or by a hand that is not a mouse. */
  private changed(): void {
    const selection = document.getSelection();
    if (this.press || !selection || this.isShown(selection, this.shown)) return;
    this.take(selection);
    this.tell(true);
  }

  private take(selection: Selection): void {
    const { anchorNode, focusNode } = selection;
    if (selection.isCollapsed || !anchorNode || !focusNode) {
      if (this.shown !== undefined) this.marks = undefined;
      this.shown = undefined;
      return;
    }
    const { marks, shown } = this;
    // An end left where it was keeps its place, though its page may be out of sight.
    const keeps = (at: 0 | 2, node: Node, offset: number) =>
      shown?.[at] === node && shown[at + 1] === offset;
    const anchor =
      marks && keeps(0, anchorNode, selection.anchorOffset)
        ? marks.anchor
        : markOf(anchorNode, selection.anchorOffset);
    const focus =
      marks && keeps(2, focusNode, selection.focusOffset)
        ? marks.focus
        : markOf(focusNode, selection.focusOffset);
    if (anchor && focus) {
      this.marks = { anchor, focus };
      this.shown = [anchorNode, selection.anchorOffset, focusNode, selection.focusOffset];
      return;
    }
    // The system's own "select all" ends outside the pages; another place's selection is its own.
    const ours = [...this.laid.values()].some(({ el }) => selection.containsNode(el));
    this.shown = undefined;
    if (ours) this.all();
    else this.marks = undefined;
  }

  // -- The clipboard ----------------------------------------------------------

  private copy(event: ClipboardEvent): void {
    const { range } = this;
    if (!range || event.defaultPrevented) return;
    if (event.target instanceof Element && event.target.closest(EDITABLE)) return;
    event.preventDefault();
    const known = this.pagesOf(range).map((page) => knownText(page)?.text);
    if (known.every((text) => text !== undefined)) {
      this.copies += 1;
      event.clipboardData?.setData('text/plain', joined(known, range));
      delete this.viewport?.dataset.copying;
    } else this.toClipboard();
  }

  private pagesOf([from, to]: readonly [Mark, Mark]): readonly VirtualPage[] {
    return this.pages().slice(from.page, to.page + 1);
  }

  /** Copies what is selected, reading the pages that were not in view yet. */
  toClipboard(): void {
    const { range, viewport } = this;
    if (!range) return;
    const pages = this.pagesOf(range);
    this.copies += 1;
    const own = this.copies;
    const read = async () => {
      const texts: string[] = [];
      for (const page of pages) {
        if (own !== this.copies) throw new DOMException('Copied again', 'AbortError');
        const text = await readText(page, false);
        if (text === undefined) throw new Error('A page could not be read');
        texts.push(text.text);
      }
      return new Blob([joined(texts, range)], { type: 'text/plain' });
    };
    if (viewport) viewport.dataset.copying = '';
    const write = async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': read() })]);
      } catch (error) {
        // Another copy took its place.
        if (own === this.copies) textFailed('copy', error);
      }
      if (own === this.copies) delete viewport?.dataset.copying;
    };
    void write();
  }
}

/** The part of the pages' texts between two places, the first page's from its place on. */
function joined(texts: readonly string[], [from, to]: readonly [Mark, Mark]): string {
  return texts
    .map((text, n) =>
      text.slice(
        n === 0 ? from.offset : 0,
        n === texts.length - 1 && to.offset !== Infinity ? to.offset : undefined,
      ),
    )
    .filter((text) => text !== '')
    .join(PAGE_BREAK);
}

const SelectionContext = createContext<TextSelection | null>(null);
export const TextSelectionProvider = SelectionContext.Provider;
export const useTextSelection = (): TextSelection | null => use(SelectionContext);
