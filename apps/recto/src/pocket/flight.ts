/**
 * From the home page into a document and back (DSN-141, DSN-155): the sheet that was pressed grows
 * into the page being read, and that page goes back into its sheet on the way home. It is one body
 * all the way: a piece of paper with the picture the sheet has, over the home page, which fades.
 *
 * - **At once.** It sets off in the press, before the file is asked for, and heads for where the
 *   first page will stand. When the document is laid out it heads for the page that is there.
 *   Until that page is drawn the paper stands in its place: with its cover, or white (a locked
 *   file, one not drawn yet).
 * - **No cut.** The page is out of sight until the paper lies on it, and so is the sheet the paper
 *   left (`onAway`). On the way home the paper has the picture of the page and passes into the
 *   cover; a cover still being drawn finds it lying on the sheet.
 * - **Turned back** at any point, it goes with the speed it has: one spring, retargeted, on the
 *   compositor. No file is waited for and no work of the page's stops it.
 *
 * A document with no sheet (a file just chosen) comes nearer as the home page fades. Under reduced
 * motion that is all there ever is.
 */
import {
  animateStyle,
  type Motion,
  nextFrame,
  reducedMotion,
  spring,
} from '@pdf-editor/app-core/motion';

import { whenPainted } from '../reader';
import { comeIn, FLY, goOut } from './motion';
import styles from './pocket.module.css';

/** The home page fades quicker than the sheet grows, and is there again before it lands. */
const FADE = spring(0.24);
/** A document that has no sheet comes from a little further away. */
const FAR = 'scale(.94)';
/** The home page stands this long at most for a page still being drawn, */
const PATIENCE_MS = 900;
/** and the paper lies on it this long at most. */
const HOLD_MS = 6000;
/** The paper has passed into what it lies on. */
const PASS_MS = 140;
/** A sheet's cover is drawn again as its document is left: the page lies on it until then. */
const COVER_MS = 4000;
/** The picture of a page on its way has this many pixels per CSS px at most. */
const SHARP = 2;
/** What the bar takes at the foot of the home page. */
const UNDER = 96;

const UNLOCK = { opacity: [1, 0] };

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Body {
  /** The sheet it belongs to. */
  readonly id: string;
  readonly el: HTMLElement;
  /** Where it lies untransformed: a page's place. */
  readonly at: Box;
  motion: Motion<readonly number[]> | undefined;
  to: readonly number[];
  /** When it last set off for somewhere else. */
  since: number;
}

export class Flight {
  /** Lies over the home page and the document, under the bar. */
  private air: HTMLElement | undefined;
  private body: Body | undefined;
  private fading: { readonly el: HTMLElement; readonly motion: Motion } | undefined;
  /** The page that was left: its paper is on its way, and it is not under it any more. */
  private left: HTMLElement | null = null;
  /** What waits for the present way to end; another one ends it. */
  private stop: () => void = () => undefined;

  constructor(
    /** The sheet whose paper is on its way, and so not in its place. */
    private readonly onAway: (id: string | undefined) => void,
  ) {}

  /** Begins over `air`; what it returns ends it. */
  over(air: HTMLElement): () => void {
    this.air = air;
    return () => {
      this.stop();
      this.drop();
    };
  }

  /** The sheet `id` was pressed: its paper sets off for a first page `top` px down. */
  up(id: string, top: number): void {
    const paper = this.paperOf(id);
    if (paper === null || reducedMotion()) return;
    this.stop();
    if (this.body?.id !== id) {
      this.drop();
      const from = paper.getBoundingClientRect();
      const width = window.innerWidth;
      const at = { x: 0, y: top, width, height: (width * from.height) / from.width };
      const picture = pictureOf(paper);
      const el = this.leaf(at, picture);
      const scale = from.width / width;
      const start = [from.x, from.y - top, scale, scale];
      this.body = { id, el, at, motion: undefined, to: start, since: 0 };
    }
    this.head([0, 0, 1, 1]);
    this.fade(0);
    this.onAway(id);
  }

  /** Once the paper that has just set off is seen to move; at once where none has. */
  async seen(): Promise<void> {
    if (this.body === undefined) return;
    await nextFrame();
    await nextFrame();
  }

  /**
   * A document is to be read, at page `index`. `first`: the page starts with it. It is
   * told by `onArrive` once it is on its way in: the bar and the sky are its own then. Returns
   * what ends it early.
   */
  read(index: number, first: boolean, onArrive: () => void): (() => void) | undefined {
    const layer = this.layer();
    const home = this.home();
    if (first || !layer) {
      // Brought back to the document it was left in: the home page was never there.
      if (home) home.style.visibility = 'hidden';
      onArrive();
      return undefined;
    }
    this.stop();
    layer.style.opacity = '0';
    this.meet(layer, index);
    let page: HTMLElement | null = null;
    const show = () => {
      if (page && page !== this.left) page.style.visibility = '';
    };
    // The hand is on the document already: the page is what it moves.
    const landed = () => {
      ends();
      show();
      if (home) home.style.visibility = 'hidden';
      this.pass();
      this.onAway(undefined);
    };
    let timer = 0;
    let drawn: () => void = () => undefined;
    const lie = whenPainted(layer, undefined, PATIENCE_MS, () => {
      layer.style.opacity = '';
      if (this.body === undefined) {
        comeIn(layer, { opacity: 0, transform: FAR }, FLY);
        this.fade(0);
        onArrive();
        return;
      }
      page = this.meet(layer, index);
      if (page) page.style.visibility = 'hidden';
      comeIn(layer, { opacity: 0 });
      layer.addEventListener('pointerdown', landed, { capture: true, passive: true });
      layer.addEventListener('wheel', landed, { capture: true, passive: true });
      drawn = whenPainted(layer, index, HOLD_MS, () => {
        const flown = performance.now() - (this.body?.since ?? 0);
        timer = window.setTimeout(landed, Math.max(0, FLY.ms - flown));
      });
      onArrive();
    });
    const ends = () => {
      lie();
      drawn();
      window.clearTimeout(timer);
      layer.removeEventListener('pointerdown', landed, { capture: true });
      layer.removeEventListener('wheel', landed, { capture: true });
    };
    this.stop = () => {
      ends();
      show();
    };
    return this.stop;
  }

  /** The document is left at page `index`, for the sheet `id`. */
  leave(index: number, id: string | undefined): Animation | undefined {
    this.stop();
    const layer = this.layer();
    if (!layer) return undefined;
    const page = layer.querySelector<HTMLCanvasElement>(
      `[data-page-index="${index}"] canvas[data-layer="page"]:not([data-state="placeholder"])`,
    );
    const own = this.body !== undefined && this.body.id === id;
    if (!own) {
      this.drop();
      if (id !== undefined && page && page.width > 0 && !reducedMotion()) {
        const at = page.getBoundingClientRect();
        const el = this.leaf(at, copyOf(page, at.width));
        this.body = { id, el, at, motion: undefined, to: [0, 0, 1, 1], since: 0 };
      }
    }
    if (this.body) {
      this.left = layer.querySelector<HTMLElement>(`[data-page-index="${index}"]`);
      if (this.left) this.left.style.visibility = 'hidden';
    }
    return goOut(layer, this.body === undefined ? { transform: FAR } : {}, 200);
  }

  /** The home page is there again, and the paper that is on its way goes back into its sheet. */
  toHome(first = false): void {
    const home = this.home();
    if (!home) return;
    home.style.visibility = '';
    if (first) {
      comeIn(home, { opacity: 0 }, FLY);
      return;
    }
    this.fade(1);
    this.down();
  }

  /** Heads for its sheet, wherever that stands by now; nothing where no paper is on its way. */
  down(): void {
    const { body } = this;
    if (body === undefined) return;
    const paper = this.paperOf(body.id);
    if (paper === null) {
      this.stop();
      this.pass();
      this.onAway(undefined);
      return;
    }
    const to = this.restOf(paper);
    const { at } = body;
    const scale = Math.max(to.width / at.width, to.height / at.height);
    const target = [to.x - at.x, to.y - at.y, scale, scale];
    if (same(target, body.to)) return;
    this.stop();
    this.fade(1);
    this.onAway(body.id);
    become(body.el, paper, { width: to.width / scale, height: to.height / scale }, at);
    this.head(target);
    let over = false;
    this.stop = () => {
      over = true;
    };
    void body.motion?.finished.then(() => {
      if (over || this.body !== body) return;
      this.body = undefined;
      this.onAway(undefined);
      void lay(body.el, () => this.paperOf(body.id));
    });
  }

  /** Nothing is on its way any more. */
  drop(): void {
    this.body?.motion?.stop();
    this.body?.el.remove();
    this.body = undefined;
  }

  /** Heads for page `index` of `layer`, where it is laid out; answers the page. */
  private meet(layer: HTMLElement, index: number): HTMLElement | null {
    const page = layer.querySelector<HTMLElement>(`[data-page-index="${index}"]`);
    const { body } = this;
    if (!page || !body) return page;
    const { x, y, width, height } = page.getBoundingClientRect();
    const { at } = body;
    const [across, down] = [width / at.width, height / at.height];
    // A cover may be the beginning of its page alone; bare paper takes the page's own shape, and
    // the lock on it is open now.
    const least = Math.min(across, down);
    const bare = body.el.querySelector('canvas') === null;
    const to = [x - at.x, y - at.y, bare ? across : least, bare ? down : least];
    if (!same(to, body.to)) this.head(to);
    body.el.querySelector(':scope > svg')?.animate(UNLOCK, { duration: 200, fill: 'forwards' });
    return page;
  }

  private head(to: readonly number[]): void {
    const { body } = this;
    if (body === undefined) return;
    const from = body.to;
    body.to = to;
    body.since = performance.now();
    if (body.motion) body.motion.retarget(to);
    else {
      body.motion = animateStyle(body.el, 'transform', from, to, {
        spring: FLY.spring,
        keep: true,
      });
    }
  }

  private fade(to: 0 | 1): void {
    const el = this.home();
    if (!el) return;
    if (this.fading?.el === el) this.fading.motion.retarget(to);
    else {
      const motion = animateStyle(el, 'opacity', 1 - to, to, { spring: FADE, keep: true });
      this.fading = { el, motion };
    }
  }

  /** The paper passes into the page that lies under it. */
  private pass(): void {
    const { body } = this;
    if (body === undefined) return;
    this.body = undefined;
    vanish(body.el);
  }

  private leaf(at: Box, picture: Element | undefined): HTMLElement {
    const el = document.createElement('div');
    el.className = styles.leaf ?? '';
    el.dataset.leaf = '';
    el.style.left = `${at.x}px`;
    el.style.top = `${at.y}px`;
    el.style.width = `${at.width}px`;
    el.style.height = `${at.height}px`;
    if (picture) el.append(picture);
    this.air?.append(el);
    return el;
  }

  /** Where `paper` stands, brought into view, without what a finger on it does. */
  private restOf(paper: HTMLElement): Box {
    paper.style.transition = 'none';
    paper.style.transform = 'none';
    let box = paper.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight - UNDER) {
      // Not `scrollIntoView`: it scrolls the document as well, which stands still (DSN-161).
      this.home()?.scrollBy({ top: (box.top + box.bottom - window.innerHeight) / 2 });
      box = paper.getBoundingClientRect();
    }
    paper.style.transform = '';
    paper.style.transition = '';
    return box;
  }

  private home(): HTMLElement | null {
    return this.air?.parentElement?.querySelector<HTMLElement>('[data-pocket-home]') ?? null;
  }

  private layer(): HTMLElement | null {
    return this.air?.parentElement?.querySelector<HTMLElement>('[data-pocket-read]') ?? null;
  }

  private paperOf(id: string): HTMLElement | null {
    const sheet = this.home()?.querySelector(`[data-sheet="${CSS.escape(id)}"]`);
    return sheet?.querySelector<HTMLElement>('[data-paper]') ?? null;
  }
}

/** Closer than can be seen. */
const same = (a: readonly number[], b: readonly number[]): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] ?? 0)) < (i < 2 ? 0.5 : 0.001));

function vanish(el: HTMLElement): void {
  const gone = () => el.remove();
  el.animate({ opacity: [1, 0] }, { duration: PASS_MS, fill: 'forwards' }).finished.then(
    gone,
    gone,
  );
}

/** `source` as it is now, `width` CSS px wide. */
function copyOf(source: HTMLCanvasElement | HTMLImageElement, width: number): HTMLCanvasElement {
  const own = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const tall = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const scale = Math.min(1, (width * Math.min(SHARP, window.devicePixelRatio)) / own);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(own * scale));
  canvas.height = Math.max(1, Math.round(tall * scale));
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** What a sheet shows, in the first frame: its cover, its lock, or nothing on white. */
function pictureOf(paper: HTMLElement): Element | undefined {
  const img = paper.querySelector('img');
  // Drawn, as an image element made anew would show nothing until it is decoded again.
  if (img?.complete === true && img.naturalWidth > 0) return copyOf(img, img.naturalWidth);
  const left = paper.querySelector('canvas');
  if (left) return copyOf(left, left.width);
  const lock = paper.querySelector('svg')?.cloneNode(true) as SVGElement | undefined;
  if (lock) lock.style.width = `${(3000 / paper.offsetWidth).toFixed(2)}%`;
  return lock;
}

/** A page on its way into its sheet passes into what the sheet shows, and takes its shape. */
function become(
  el: HTMLElement,
  paper: HTMLElement,
  shape: { readonly width: number; readonly height: number },
  at: Box,
): void {
  if (el.querySelector('[data-cover]') !== null) return;
  const cover = pictureOf(paper);
  if (cover) {
    const over = document.createElement('div');
    over.className = styles.cover ?? '';
    over.dataset.cover = '';
    over.style.width = `${shape.width}px`;
    over.style.height = `${shape.height}px`;
    over.append(cover);
    el.append(over);
    over.animate({ opacity: [0, 1] }, { duration: FLY.ms * 0.7, easing: 'ease-in-out' });
  }
  const right = at.width - shape.width;
  const bottom = at.height - shape.height;
  if (right < 1 && bottom < 1) return;
  el.animate(
    { clipPath: ['inset(0)', `inset(0 ${right}px ${bottom}px 0)`] },
    { duration: FLY.ms * 0.7, easing: 'ease-out', fill: 'forwards' },
  );
}

/** The paper has landed: it lies on its sheet, and moves with it, until the sheet has its cover. */
async function lay(el: HTMLElement, find: () => HTMLElement | null): Promise<void> {
  const until = performance.now() + COVER_MS;
  // The sheet's own paper is back once the shell has drawn it.
  let paper = find();
  while (paper && getComputedStyle(paper).visibility === 'hidden') {
    await nextFrame();
    paper = find();
    if (performance.now() > until) break;
  }
  const picture = el.querySelector('[data-cover] > *') ?? el.querySelector('canvas');
  const covered = () => {
    const img = paper?.querySelector('img');
    return paper?.querySelector('svg') != null || (img?.complete === true && img.naturalWidth > 0);
  };
  if (!paper || covered() || !(picture instanceof HTMLCanvasElement)) {
    vanish(el);
    return;
  }
  picture.className = styles.left ?? '';
  paper.append(picture);
  el.remove();
  while (picture.isConnected && !covered() && performance.now() < until) {
    await new Promise((done) => setTimeout(done, 60));
  }
  vanish(picture);
}
