/**
 * The text view at work (DSN-180): which pages are set, and that the line being read never moves.
 *
 * - **A page at a time.** The page at the top of the view is read first, then the two after it and
 *   the one before; what the reading has left behind is given up. A page that was set stays set.
 * - **The line holds.** A page over the view takes its height only while the view rests, and the
 *   scroll position is put right in the same frame. A page not read yet is as high as those read
 *   are on average, so the scroll bar is about right.
 * - **A place asked for** (the way in, the ruler) holds until the person moves the text, however
 *   the pages around it grow meanwhile.
 */
import { type Article, type ArticlePage, createArticle } from '@pdf-editor/app-core/article';
import { getEngineService } from '@pdf-editor/app-core/engine';
import { pageFrame, userRectToCss, viewStore } from '@pdf-editor/app-core/viewer';
import {
  activeDocument,
  type DocumentId,
  pageGeometry,
  type PageId,
  workspaceStore,
} from '@pdf-editor/app-core/workspace';
import { flushSync } from 'react-dom';

import { type Mark, moved, pieceAt, type Place, standingAt } from './place';

/** Without a scroll for this long, and no finger on it, the text rests, ms. */
const REST_MS = 150;
/** The page being read is the one this far down the view: the end of one over it is read already. */
const READ_AT = 0.3;
/** Around the page in view, the nearest first. */
const WANTED = [0, 1, 2, -1];
/** How the person takes hold of the text. */
const THEIRS = ['pointerdown', 'wheel', 'keydown'] as const;

/** A page as text; `undefined` when it could not be read. */
type Known = ArticlePage | undefined;

export interface Shown {
  readonly pages: ReadonlyMap<PageId, Known>;
  /** What a page not read yet is given, px. */
  readonly height: number | undefined;
  /** The scanned page that says it is one: once in a document is enough. */
  readonly scan: PageId | undefined;
}

/** Where on its page a piece starts, and how much of the page's height a picture is of. */
const startOf = (el: HTMLElement) => Number(el.dataset.piece);
const tallOf = (el: HTMLElement) => Number(el.dataset.tall ?? 0);

export class Reading {
  private shown: Shown = { pages: new Map(), height: undefined, scan: undefined };
  private readonly heard = new Set<() => void>();
  private view: HTMLElement | undefined;
  private article: Article | undefined;
  private readonly jobs = new Map<PageId, AbortController>();
  /** Read, and waiting for the text to rest. */
  private readonly arrived = new Map<PageId, Known>();
  /** Set, and to be asked for again: the document changed. */
  private readonly stale = new Set<PageId>();
  /** The place asked for, until the person moves the text. */
  private asked: Place | undefined;
  /** A hand is or was on the text since: the next scroll is its own. */
  private held = false;
  private page: number;
  private marks: readonly Mark<Element>[] = [];
  private resting = true;
  private touching = false;
  private timer = 0;
  private frame = 0;
  private ready = false;
  private detach = (): void => undefined;

  constructor(
    private readonly document: DocumentId,
    start: Place,
    /** Where the text's top line stands, px from the view's top. */
    private readonly line: number,
    private readonly onReady: () => void,
  ) {
    this.asked = start;
    this.page = start.page;
  }

  readonly subscribe = (heard: () => void): (() => void) => {
    this.heard.add(heard);
    return () => this.heard.delete(heard);
  };
  readonly getState = (): Shown => this.shown;

  attach(view: HTMLElement): () => void {
    const engine = getEngineService();
    this.view = view;
    this.article = createArticle(engine);
    const end = new AbortController();
    const on = { passive: true, signal: end.signal } as const;
    const touches = (event: TouchEvent) => {
      this.touching = event.touches.length > 0;
      this.stir();
    };
    view.addEventListener('scroll', this.scrolled, on);
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) {
      view.addEventListener(type, touches, on);
    }
    for (const type of THEIRS) view.addEventListener(type, () => (this.held = true), on);
    const changed = () => {
      for (const id of this.shown.pages.keys()) this.stale.add(id);
      this.want();
    };
    let workspace = workspaceStore.getState().workspace;
    const unwatch = [
      engine.subscribeRevisions(changed),
      workspaceStore.subscribe((now) => {
        if (now.workspace === workspace) return;
        workspace = now.workspace;
        changed();
        // A page came or went over the line.
        requestAnimationFrame(() => this.land(this.marks));
      }),
      viewStore.subscribe((now, was) => {
        const { scrollRequest, currentPage } = now;
        if (scrollRequest !== null && scrollRequest !== was.scrollRequest) {
          const page = this.pages().findIndex(({ id }) => id === scrollRequest.pageId);
          if (page >= 0) this.show({ page, y: this.down(page, scrollRequest.at) });
        }
        // The pages under the text are laid out too, and say where they stand themselves.
        if (currentPage !== this.page) this.say();
      }),
    ];
    // The lines are set anew at another width.
    const observer = new ResizeObserver(() => this.land(this.marks));
    observer.observe(view);
    this.want();
    this.detach = () => {
      if (this.view === undefined) return;
      end.abort();
      observer.disconnect();
      for (const stop of unwatch) stop();
      window.clearTimeout(this.timer);
      cancelAnimationFrame(this.frame);
      this.jobs.clear();
      this.article?.dispose();
      this.article = undefined;
      this.view = undefined;
    };
    return () => this.detach();
  }

  /** The text stands as it is from here on, and says no page any more. Answers where it stood. */
  leave(): Place {
    const place = this.place();
    this.detach();
    return place;
  }

  /** The place of the top line, or the one asked for while nobody has moved from it. */
  place(): Place {
    const { view } = this;
    if (this.asked !== undefined || !view) return this.asked ?? { page: this.page, y: 0 };
    const page = this.topPage();
    const pieces = this.piecesOf(page);
    const line = this.lineAt() + 1;
    // Down one page the pieces stand in reading order.
    const last = pieces.findLast((el) => el.getBoundingClientRect().top <= line);
    if (last === undefined) return { page, y: 0 };
    const { top, height } = last.getBoundingClientRect();
    const within = Math.min(1, Math.max(0, (line - top) / Math.max(1, height)));
    return { page, y: startOf(last) + within * tallOf(last) };
  }

  show(place: Place): void {
    this.asked = place;
    this.held = false;
    this.go(place);
    this.follow();
  }

  /** Whether the text stands where it was asked to, and not where a hand moved it. */
  still(): boolean {
    return this.asked !== undefined;
  }

  // --- Where things are ------------------------------------------------------------------------
  private pages() {
    const doc = activeDocument(workspaceStore.getState().workspace);
    return doc?.id === this.document ? doc.pages : [];
  }

  private sheets(): readonly HTMLElement[] {
    return [...(this.view?.querySelectorAll<HTMLElement>('[data-text-page]') ?? [])];
  }

  private piecesOf(page: number): readonly HTMLElement[] {
    return [...(this.sheets()[page]?.querySelectorAll<HTMLElement>('[data-piece]') ?? [])];
  }

  /** The top line, px from the window's top. */
  private lineAt(): number {
    return (this.view?.getBoundingClientRect().top ?? 0) + this.line;
  }

  /** The page that stands at the top line, or `below` it, px. */
  private topPage(below = 1): number {
    const sheets = this.sheets();
    const line = this.lineAt() + below;
    return standingAt(sheets.length, (i) => sheets[i]?.getBoundingClientRect().top ?? 0, line);
  }

  /** What stands at the top line and what follows it, for the line to hold by. */
  private look(): readonly Mark<Element>[] {
    const page = this.topPage();
    const line = this.lineAt();
    const pieces = this.piecesOf(page);
    const first = pieces.findIndex((el) => el.getBoundingClientRect().bottom > line);
    const sheet = this.sheets()[page];
    const kept = first < 0 ? [] : pieces.slice(first, first + 2);
    return [...kept, ...(sheet ? [sheet] : [])].map((el) => ({
      el,
      top: el.getBoundingClientRect().top - this.lineAt(),
    }));
  }

  /** How far down page `page` a point of it lies. */
  private down(page: number, at: { readonly x: number; readonly y: number } | undefined): number {
    const { workspace } = workspaceStore.getState();
    const shown = this.pages()[page];
    if (at === undefined || shown?.ref.kind !== 'source') return 0;
    const { size, rotation } = pageGeometry(workspace, shown);
    const { source: sourceId, index: sourceIndex } = shown.ref;
    const box = userRectToCss(
      pageFrame({ sourceId, sourceIndex, sizePt: size, rotation, cssScale: 1, page: shown }),
      { ...at, width: 0, height: 0 },
    );
    return box.top / size.height;
  }

  // --- Moving ----------------------------------------------------------------------------------
  private go({ page, y }: Place): void {
    const { view } = this;
    if (!view) return;
    const pieces = this.piecesOf(page);
    const at = pieceAt(pieces.map(startOf), y);
    const piece = pieces[at];
    const within =
      piece && tallOf(piece) > 0 ? Math.min(1, (y - startOf(piece)) / tallOf(piece)) : 0;
    // At its first piece it is the page itself, and on the first page the document's top.
    const isTop = at <= 0 && within === 0;
    const el = isTop ? this.sheets()[page] : piece;
    if (!el) return;
    const { top, height } = el.getBoundingClientRect();
    view.scrollTop =
      page === 0 && isTop ? 0 : view.scrollTop + top + within * height - this.lineAt();
  }

  private land(marks: readonly Mark<Element>[]): void {
    const { view } = this;
    if (!view) return;
    if (this.asked !== undefined) this.go(this.asked);
    else {
      const line = this.lineAt();
      const by = moved(marks, (el) =>
        el.isConnected ? el.getBoundingClientRect().top - line : undefined,
      );
      if (Math.abs(by) >= 0.5) view.scrollTop += by;
    }
    this.follow();
  }

  private readonly scrolled = () => {
    if (this.held) this.asked = undefined;
    this.stir();
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.follow();
    });
  };

  private stir(): void {
    this.resting = false;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (this.touching) return;
      this.resting = true;
      this.settle();
    }, REST_MS);
  }

  /** After a move: which page it is, what is read next, and what the line holds by. */
  private follow(): void {
    const { view } = this;
    if (!view) return;
    this.marks = this.look();
    const last = this.pages().length - 1;
    const atEnd = view.scrollTop > 0 && view.scrollTop + view.clientHeight >= view.scrollHeight - 2;
    // A short last page never comes up to the top line.
    this.page = this.asked?.page ?? (atEnd ? last : this.topPage(view.clientHeight * READ_AT));
    this.say();
    this.want();
  }

  private say(): void {
    if (this.ready) viewStore.getState().setCurrentPage(this.page);
  }

  // --- Reading ---------------------------------------------------------------------------------
  private want(): void {
    const { article } = this;
    if (!article) return;
    const pages = this.pages();
    const near = (this.ready ? WANTED : [0]).map((by) => this.page + by);
    const wanted = near.flatMap((index) => {
      const id = pages[index]?.id;
      return id === undefined ? [] : [{ id, index }];
    });
    for (const [id, job] of this.jobs) {
      if (wanted.some((one) => one.id === id)) continue;
      job.abort();
      this.jobs.delete(id);
      if (this.shown.pages.has(id)) this.stale.add(id);
    }
    for (const { id, index } of wanted) {
      const known = this.shown.pages.has(id) || this.arrived.has(id);
      if (this.jobs.has(id) || (known && !this.stale.has(id))) continue;
      const job = new AbortController();
      this.jobs.set(id, job);
      this.stale.delete(id);
      void article
        .read(index, { signal: job.signal, inView: index === this.page })
        .then((result) => {
          if (this.jobs.get(id) !== job) return;
          this.jobs.delete(id);
          if (!result.ok && result.error.code === 'aborted') return;
          this.arrived.set(id, result.ok ? result.value : undefined);
          this.settle();
          if (this.stale.has(id)) this.want();
        });
    }
  }

  /** Sets what has arrived: below the line at once, over it only while the text rests. */
  private settle(): void {
    if (!this.view) return;
    const pages = this.pages();
    const top = this.topPage();
    const next = new Map(this.shown.pages);
    let scan = this.shown.scan;
    for (const [id, page] of this.arrived) {
      const index = pages.findIndex((one) => one.id === id);
      if (index >= 0 && index < top && !this.resting) continue;
      this.arrived.delete(id);
      if (index < 0 || (next.has(id) && next.get(id) === page)) continue;
      next.set(id, page);
      if (page?.scan === true) scan ??= id;
      else if (scan === id) scan = undefined;
    }
    const isNew =
      next.size !== this.shown.pages.size ||
      [...next].some(([id, page]) => this.shown.pages.get(id) !== page);
    if (isNew) this.put({ ...this.shown, pages: next, scan });
    if (this.resting) this.measure();
    if (this.ready || next.size === 0) return;
    this.ready = true;
    this.say();
    this.onReady();
    this.want();
  }

  /** What a page not read yet is given: the others' average. */
  private measure(): void {
    const { pages } = this.shown;
    const sheets = this.sheets();
    const all = this.pages();
    const read = all.flatMap(({ id }, i) => (pages.has(id) ? [sheets[i]?.offsetHeight ?? 0] : []));
    if (read.length === 0 || read.length === all.length) return;
    const height = Math.round(read.reduce((sum, one) => sum + one, 0) / read.length);
    if (height !== this.shown.height) this.put({ ...this.shown, height });
  }

  /** The text as it is now, in this frame, and what was being read where it was. */
  private put(shown: Shown): void {
    const marks = this.look();
    this.shown = shown;
    flushSync(() => {
      for (const heard of this.heard) heard();
    });
    this.land(marks);
  }
}
