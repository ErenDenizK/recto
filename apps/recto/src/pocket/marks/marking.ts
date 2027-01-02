/**
 * Drawing and highlighting on the phone (DSN-176): one tool of the bar each, both of this one kind.
 * Loaded with the first press on Edit's choice.
 *
 * - **Strokes** are the large screen's own layer (`mark/MarkLayer.tsx`): it draws, erases, puts one
 *   step into the document a stroke, and leaves two fingers to the reader.
 * - **Words** are taken from it: a press near a word, with the highlighter in the hand, is heard
 *   here before the layer hears it. Any other press is the layer's, so a finger always leaves
 *   colour: on a picture, in a margin, on a scan. While a page's text is still being read, what the
 *   finger did is kept, and is done once it is known whose it was; nothing done meanwhile, Done
 *   included, takes that back.
 * - **A pass over marked words** adds nothing in the same colour (`words.ts`).
 * - **The bar** goes under the screen's edge as a stroke comes near it, and is back a while after
 *   the last lift, so that it does not bob between two words written there.
 * - **What was done stays.** The layers stand, deaf to the finger, until the page has painted the
 *   last stroke, so nothing flashes as the tool ends.
 */
import {
  annotationStore,
  isTextMarkup,
  markText,
  onEditFailure,
  pageKey,
  rectToCss,
  visibleAnnotations,
  whenIdle,
} from '@pdf-editor/app-core/annotations';
import {
  type Box,
  displayedSize,
  type PageText,
  rangeBoxes,
  type TextRange,
} from '@pdf-editor/app-core/viewer';
import { activeDocument, type VirtualPage, workspaceStore } from '@pdf-editor/app-core/workspace';

import { flushSync } from 'react-dom';

import { choose, getChoice, highlightStyle, pocketMarks } from '../../mark/choice';
import { SETTLE_MAX_MS, whenPainted } from '../../mark/draw';
import { markInput } from '../../mark/marker';
import { setPageOverlay, type PageOverlay } from '../../reader/overlay';
import { hurryText, knownText, pointsOf, readText } from '../../reader/text/pages';
import type { Form } from '../bar/Bar';
import { OFF, type Tool, type ToolState, type View } from '../edit/tool';
import { bare, type Point, wordNear, wordsBetween } from './words';

/** A stroke this near the bar sends it away, CSS px; one that begins twice as far brings it back. */
const NEAR = 80;
/** It is back this long after the last lift: longer than the pause between two written words. */
const BACK_MS = 800;

/** Whether `y` (window px) is near a bar `foot` high at the window's lower edge. */
export const near = (y: number, foot: number, within = NEAR): boolean =>
  y > window.innerHeight - foot - within;

/** Words being marked, or marked and not painted by the page yet. */
export interface Wash {
  readonly key: number;
  readonly pageIndex: number;
  /** One for each printed row, points of the displayed page. */
  readonly boxes: readonly Box[];
  readonly colour: string;
}

/** What the layers and the bar show. */
export interface Look {
  readonly on: boolean;
  readonly erasing: boolean;
  readonly washes: readonly Wash[];
}

/** One event of a finger, for a stroke that is the layer's after all. */
interface Touched {
  readonly type: string;
  readonly init: PointerEventInit;
}

interface Drag {
  readonly key: number;
  readonly id: number;
  readonly pointerType: string;
  readonly layer: HTMLElement;
  readonly pageIndex: number;
  readonly page: VirtualPage;
  readonly colour: string;
  readonly from: Point;
  to: Point | 'start' | 'end';
  /** Undefined while it is being read. */
  text: PageText | undefined;
  ranges: readonly TextRange[];
  readonly events: Touched[];
  /** Lifted before its page's text was read: says that it is done, one way or the other. */
  kept: (() => void) | undefined;
}

export interface Views {
  readonly form: (own: Marking, away: boolean) => Form;
  readonly failed: (own: Marking) => Form;
  readonly overlay: (own: Marking) => PageOverlay;
}

const pagesNow = (): readonly VirtualPage[] =>
  activeDocument(workspaceStore.getState().workspace)?.pages ?? [];

export class Marking implements Tool {
  private state: ToolState = OFF;
  private shown: Look = { on: false, erasing: false, washes: [] };
  private readonly listeners = new Set<() => void>();
  private view: View = { handle: null, top: 0, foot: 0 };
  /** The document it was started in. */
  private document: string | undefined;

  private away = false;
  private failed = false;
  /** Steps on their way into the document. */
  private steps = 0;
  private readonly marking = new Set<Promise<unknown>>();

  private viewport: HTMLElement | undefined;
  private ears = new AbortController();
  /** The pointers that are down on the pages, and the layer each is on. */
  private readonly down = new Map<number, HTMLElement | null>();
  /** The words under the finger that is down. */
  private drag: Drag | undefined;
  /** Of strokes kept until nothing is down: a layer draws one at a time. */
  private readonly waiting: Drag[] = [];
  /** A kept stroke is handed to the layer. */
  private handing = false;
  private key = 0;
  /** The text a page had last. A mark made on it changes no word, but it is read anew after it. */
  private readonly texts = new WeakMap<VirtualPage, PageText>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  private overlay: (() => void) | undefined;
  private deaf: (() => void) | undefined;

  constructor(
    readonly kind: 'pen' | 'highlighter',
    private readonly views: Views,
  ) {}

  readonly getState = (): ToolState => this.state;
  readonly look = (): Look => this.shown;
  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private show(next: Partial<Look>): void {
    this.shown = { ...this.shown, ...next };
    this.tell();
  }
  private tell(): void {
    for (const listener of this.listeners) listener();
  }
  /** Says anew what the shell is to know. */
  private say(): void {
    const { on } = this.shown;
    const writing = this.steps > 0;
    if (!on && !this.failed) this.state = writing ? { ...OFF, writing } : OFF;
    else {
      this.state = {
        form: this.failed ? this.views.failed(this) : this.views.form(this, this.away),
        depth: on && this.failed ? 2 : 1,
        holds: true,
        writing,
        offers: false,
      };
    }
    this.tell();
  }

  see(view: View): void {
    this.view = view;
    if (this.shown.on) this.listen();
  }

  start(): void {
    // One of the three is always in the hand: the fourth is the large screen's.
    const { pens, tints } = pocketMarks();
    const { pen, highlight } = getChoice();
    if (this.kind === 'pen' && pen >= pens.length) choose({ pen: 0 });
    if (this.kind === 'highlighter' && highlight >= tints.length) choose({ highlight: 0 });
    this.document = workspaceStore.getState().workspace.activeDocument;
    this.failed = false;
    this.away = false;
    this.overlay ??= setPageOverlay(this.views.overlay(this));
    this.deaf ??= onEditFailure((failure) => {
      if (failure === 'action') this.fail();
    });
    if (this.kind === 'highlighter') hurryText(true);
    this.shown = { ...this.shown, on: true, erasing: false };
    this.listen();
    this.say();
  }

  back(): void {
    if (!this.failed) {
      this.end();
      return;
    }
    this.failed = false;
    this.say();
  }

  async leave(): Promise<boolean> {
    this.drop();
    while (this.marking.size > 0) await Promise.all(this.marking);
    await whenIdle();
    const here = workspaceStore.getState().workspace.activeDocument === this.document;
    if (this.failed && here) return false;
    this.failed = false;
    this.end();
    return true;
  }

  /** A swatch: it is the one in the hand, and the eraser is not. */
  take(index: number): void {
    choose(this.kind === 'pen' ? { pen: index } : { highlight: index });
    if (this.shown.erasing) this.erase();
  }
  /** Takes the eraser, or gives the last colour back. */
  erase(): void {
    this.drop();
    this.show({ erasing: !this.shown.erasing });
  }

  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.drop();
    this.bringBack();
    this.say();
  }

  private end(): void {
    if (!this.shown.on) return;
    // A stroke still under the finger goes with its layer; one that was lifted is waited for.
    const cut = this.down.size > 0 && this.marking.size === 0;
    this.drop();
    this.ears.abort();
    this.viewport = undefined;
    this.down.clear();
    for (const one of this.waiting.splice(0)) this.hand(one);
    this.bringBack();
    if (this.kind === 'highlighter') hurryText(false);
    this.shown = { ...this.shown, on: false };
    this.say();
    if (cut) this.gone();
    else void this.settled().then(() => this.gone());
  }

  /** The layers are taken off the pages, unless the tool is on again. */
  private gone(): void {
    if (this.shown.on) return;
    this.overlay?.();
    this.overlay = undefined;
    this.deaf?.();
    this.deaf = undefined;
  }

  /** Once the pages show all that was made. */
  private async settled(): Promise<void> {
    const viewport = this.view.handle?.viewport;
    while (this.marking.size > 0) await Promise.all(this.marking);
    await whenIdle();
    if (viewport === undefined) return;
    const shown = () => viewport.querySelector('[data-mark-settling], [data-word-wash]') === null;
    if (shown()) return;
    await new Promise<void>((done) => {
      const finish = () => {
        clearTimeout(timer);
        observer.disconnect();
        done();
      };
      const observer = new MutationObserver(() => {
        if (shown()) finish();
      });
      observer.observe(viewport, { childList: true, subtree: true });
      // The document may be gone by then, and its pages with it.
      const timer = setTimeout(finish, SETTLE_MAX_MS);
    });
  }

  /** A step is on its way into the document until `made`, and until all before it are in it. */
  private wrote(made?: Promise<unknown>): void {
    this.steps += 1;
    if (this.steps === 1) this.say();
    void Promise.resolve(made)
      .then(whenIdle)
      .finally(() => {
        this.steps -= 1;
        if (this.steps === 0) this.say();
      });
  }

  // --- The bar out of the way ----------------------------------------------------------------------
  private hide(): void {
    clearTimeout(this.timer);
    if (this.away) return;
    this.away = true;
    this.say();
  }
  private bringBack(): void {
    clearTimeout(this.timer);
    if (!this.away) return;
    this.away = false;
    this.say();
  }
  private room(event: PointerEvent, begins: boolean): void {
    const { foot } = this.view;
    if (near(event.clientY, foot)) this.hide();
    else if (begins && !near(event.clientY, foot, 2 * NEAR)) this.bringBack();
    else if (begins) clearTimeout(this.timer);
  }

  // --- The fingers ---------------------------------------------------------------------------------
  private listen(): void {
    const viewport = this.view.handle?.viewport;
    if (viewport === undefined || viewport === this.viewport) return;
    this.ears.abort();
    this.ears = new AbortController();
    this.viewport = viewport;
    const { signal } = this.ears;
    // Before the layer hears it. The reader's own ears are on the same element and hear it too.
    viewport.addEventListener('pointerdown', (e) => this.pressed(e), { capture: true, signal });
    // No touch here is a scroll or a click of the browser's, and none starts a click that would take
    // that of the next tap in the bar.
    viewport.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false, signal });
    window.addEventListener('pointermove', (e) => this.moved(e), { signal });
    // After the layer: its stroke is on its way by then.
    window.addEventListener('pointerup', (e) => this.lifted(e), { signal });
    window.addEventListener('pointercancel', (e) => this.lifted(e), { signal });
  }

  private pressed(event: PointerEvent): void {
    if (this.handing) return;
    const { target } = event;
    const layer =
      target instanceof Element ? target.closest<HTMLElement>('[data-mark-layer]') : null;
    this.down.set(event.pointerId, layer);
    const pen = event.pointerType === 'pen';
    if (pen || this.down.size === 1) this.room(event, true);
    if (layer === null) {
      // A second finger beside the pages takes them too.
      if (event.pointerType === 'touch' && this.drag?.pointerType === 'touch') this.drop();
      return;
    }
    if (this.kind !== 'highlighter' || this.shown.erasing) return;
    // A stroke of the layer's is under way: whose this one is, is the layer's to say. A pen is
    // heard beside the hand that rests on the page.
    const active = [...this.down].find(([id]) => id !== event.pointerId && markInput.owns(id));
    if (this.drag === undefined && active !== undefined && !pen) return;
    const pageIndex = Number(layer.dataset.markLayer);
    const page = pagesNow()[pageIndex];
    if (page?.ref.kind !== 'source') return;
    const text = this.textOf(page);
    const from = pointIn(layer, page, event);
    const onText = text === undefined || wordNear(text, from) !== undefined;
    if (this.drag === undefined && !onText) return;
    const { role, drop } = markInput.press(event, 'highlighter', performance.now());
    if (drop && this.drag !== undefined) this.drop();
    else if (drop && active !== undefined) this.cancel(active);
    if (role !== 'draw' || !onText) return;
    event.stopPropagation();
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    this.key += 1;
    const drag: Drag = {
      key: this.key,
      id: event.pointerId,
      pointerType: event.pointerType,
      layer,
      pageIndex,
      page,
      colour: highlightStyle().color,
      from,
      to: from,
      text,
      ranges: [],
      events: [touched(event)],
      kept: undefined,
    };
    this.drag = drag;
    if (text !== undefined) this.wash(drag, text);
    else {
      void readText(page).then(
        (read) => this.known(drag, read),
        () => this.known(drag, undefined),
      );
    }
  }

  private moved(event: PointerEvent): void {
    if (this.handing || !this.down.has(event.pointerId)) return;
    if (event.pointerType === 'pen' || this.down.size === 1) this.room(event, false);
    const { drag } = this;
    if (drag?.id !== event.pointerId) return;
    const at = pointIn(drag.layer, drag.page, event);
    const { height } = displayedSize(pointsOf(drag.page));
    drag.to = at.y < 0 ? 'start' : at.y > height ? 'end' : at;
    if (drag.text !== undefined) this.wash(drag, drag.text);
    else drag.events.push(touched(event));
  }

  private lifted(event: PointerEvent): void {
    if (this.handing || !this.down.delete(event.pointerId)) return;
    if (this.away && this.down.size === 0) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.bringBack(), BACK_MS);
    }
    if (this.down.size === 0) for (const one of this.waiting.splice(0)) this.hand(one);
    const { drag } = this;
    if (drag?.id !== event.pointerId) {
      if (event.type === 'pointerup') this.wrote();
      return;
    }
    markInput.release(event.pointerId, performance.now());
    if (event.type === 'pointercancel') this.drop();
    else if (drag.text !== undefined) this.mark(drag, drag.text);
    else {
      drag.events.push(touched(event));
      this.drag = undefined;
      const done = new Promise<void>((resolve) => (drag.kept = resolve)).finally(() =>
        this.marking.delete(done),
      );
      this.marking.add(done);
      this.wrote(done);
    }
  }

  /** The layer's own stroke ends as if the browser had taken its pointer. */
  private cancel([pointerId, layer]: [number, HTMLElement | null]): void {
    this.handing = true;
    layer?.dispatchEvent(new PointerEvent('pointercancel', { pointerId, pointerType: 'touch' }));
    this.handing = false;
  }

  /** Nothing is kept of the words under the finger. */
  private drop(): void {
    const { drag } = this;
    if (drag === undefined) return;
    this.drag = undefined;
    markInput.release(drag.id, performance.now());
    this.unwash(drag.key);
  }

  // --- The words -----------------------------------------------------------------------------------
  private textOf(page: VirtualPage): PageText | undefined {
    const text = knownText(page) ?? this.texts.get(page);
    if (text !== undefined) this.texts.set(page, text);
    return text;
  }

  /** The text of the page under the finger has come; one that could not be read is a picture. */
  private known(drag: Drag, text: PageText | undefined): void {
    if (this.drag !== drag && drag.kept === undefined) return;
    if (text !== undefined) this.texts.set(drag.page, text);
    if (text === undefined || wordNear(text, drag.from) === undefined) {
      if (drag.kept !== undefined && this.down.size > 0) this.waiting.push(drag);
      else this.hand(drag);
    } else {
      drag.text = text;
      this.wash(drag, text);
      if (drag.kept !== undefined) this.mark(drag, text);
    }
  }

  /** What the finger did was on no text: the layer draws it, from where it began. */
  private hand(drag: Drag): void {
    if (this.drag === drag) this.drag = undefined;
    const { layer } = drag;
    // It was made with the highlighter, whatever is in the hand by now.
    const { erasing } = this.shown;
    if (erasing) flushSync(() => this.show({ erasing: false }));
    this.handing = true;
    // The finger is the layer's already, or has been lifted and cannot be.
    Object.defineProperty(layer, 'setPointerCapture', {
      configurable: true,
      value: () => undefined,
    });
    try {
      for (const { type, init } of drag.events) layer.dispatchEvent(new PointerEvent(type, init));
    } finally {
      Reflect.deleteProperty(layer, 'setPointerCapture');
      this.handing = false;
      if (erasing) flushSync(() => this.show({ erasing: true }));
      drag.kept?.();
    }
  }

  /** The boxes of the page's highlights in `colour`, those on their way into it too. */
  private worn({ page, pageIndex, colour, key }: Drag): Box[] {
    if (page.ref.kind !== 'source') return [];
    const frame = pointsOf(page);
    const entry = annotationStore.getState().pages[pageKey(page.ref.source, page.ref.index)];
    const same = (other: string | undefined) => other?.toUpperCase() === colour.toUpperCase();
    return [
      ...visibleAnnotations(entry).flatMap((a) =>
        isTextMarkup(a) && a.kind === 'highlight' && same(a.color)
          ? a.quads.map((quad) => rectToCss(frame, quad))
          : [],
      ),
      ...this.shown.washes.flatMap((wash) =>
        wash.key !== key && wash.pageIndex === pageIndex && same(wash.colour) ? wash.boxes : [],
      ),
    ];
  }

  private wash(drag: Drag, text: PageText): void {
    const range = wordsBetween(text, drag.from, drag.to);
    drag.ranges = range === undefined ? [] : bare(text, range, this.worn(drag));
    const boxes = drag.ranges.flatMap((part) => rangeBoxes(text, part));
    const { key, pageIndex, colour } = drag;
    const others = this.shown.washes.filter((wash) => wash.key !== key);
    this.show({ washes: [...others, { key, pageIndex, boxes, colour }] });
  }
  private unwash(key: number): void {
    this.show({ washes: this.shown.washes.filter((wash) => wash.key !== key) });
  }

  /** The words go into the document as one mark, one step; the wash is there until the page is. */
  private mark(drag: Drag, text: PageText): void {
    const { key, layer, page, pageIndex, colour, ranges } = drag;
    if (this.drag === drag) this.drag = undefined;
    // What is made of it is waited for in its place.
    queueMicrotask(() => drag.kept?.());
    if (ranges.length === 0 || page.ref.kind !== 'source') {
      this.unwash(key);
      return;
    }
    const target = {
      source: page.ref.source,
      pageIndex: page.ref.index,
      pageId: page.id,
      position: pageIndex + 1,
    };
    const frame = pointsOf(page);
    const sheet = layer.parentElement?.querySelector(`[data-page-index="${pageIndex}"]`) ?? null;
    const made = markText(
      'highlight',
      ranges.map((range) => ({ target, frame, text, range })),
      colour,
    )
      .then((marked) => {
        if (marked.length === 0) throw new Error('No mark was made');
        whenPainted(sheet, () => this.unwash(key));
      })
      .catch((error: unknown) => {
        console.warn('Marking the words failed', error);
        this.unwash(key);
        this.fail();
      })
      .finally(() => this.marking.delete(made));
    this.marking.add(made);
    this.wrote(made);
  }
}

/** A point of the window on the page, points of the page as it is displayed. */
function pointIn(layer: HTMLElement, page: VirtualPage, at: PointerEvent): Point {
  const { left, top, width } = layer.getBoundingClientRect();
  const k = width > 0 ? displayedSize(pointsOf(page)).width / width : 1;
  return { x: (at.clientX - left) * k, y: (at.clientY - top) * k };
}

function touched(event: PointerEvent): Touched {
  const { type, pointerId, pointerType, isPrimary, clientX, clientY } = event;
  const { button, buttons, pressure, width, height } = event;
  const from = { pointerId, pointerType, isPrimary, clientX, clientY };
  return { type, init: { ...from, button, buttons, pressure, width, height } };
}
