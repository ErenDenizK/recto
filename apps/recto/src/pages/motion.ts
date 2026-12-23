/**
 * The grid's own motion as pages are arranged (DSN-125): the grid is a table of sheets, and every
 * change to it is a motion that can be followed. Cells moving to new places ease there on their
 * stylesheet transition (`--dur`, as delete and undo always have); what this file adds is the
 * rest, in the language of the flights between the modes (DSN-132, `flight.ts`):
 *
 * - **Turn.** A rotated sheet turns from where it stood to its new shape on the flight's spring;
 *   its pixels turn with it (`Thumb`), so it never shows blank.
 * - **Leave.** A page that goes is a leaf turned out of a book (DSN-151): it swings up on its left
 *   edge, opaque to the end, until it stands on edge and is gone, without its number and its ring;
 *   the pages after it wait until its place is nearly free, so no two sheets are ever seen through
 *   each other. Several go together. A copy whose page stays fades back into it.
 * - **Come.** A page from elsewhere (an undone delete, an insert) is turned in the reverse way, as
 *   the others make room. A copy fades in and slides to its place from the page it copies.
 * - **Wrap.** A page that goes over to another row goes on along its own, out at the end, and comes
 *   in from the other end of the next, as words do when a line is set anew: the rows are one long
 *   strip, on which the pages keep their order, so none crosses another (DSN-151). A page taken
 *   past the others, as when a reorder is undone, goes straight to its place under them.
 * - **Settle.** When pages would go farther than half a row, no eye follows them and nothing
 *   travels: every page is in its new place at once and its picture comes up there, over the one
 *   that lay there. The numbers stand still, and a leaf turned out uncovers the page under it.
 * - **Lift and land.** A dragged page lifts from its place into the preview under the pointer,
 *   and on the drop (or a cancel) the page comes down from the preview into its cell.
 *
 * Under reduced motion nothing turns or slides: a page goes and comes at once, a copy's fade stays,
 * short (app-core's reduced fade), and a turned sheet fades in its new shape.
 */
import { animateStyle, reducedMotion, solve, spring } from '@pdf-editor/app-core/motion';

import { notePainted, registerCanvas } from '../reader/canvases';
import { copyPixels, quiet } from './flight';
import styles from './pages.module.css';

/** A sheet's turn, a lift and a landing: the flight's critically damped spring. */
const MOVE = spring(0.45);
/** A copy appearing or going back: the flight's fade. */
const FADE = spring(0.3);
/**
 * A leaf turned out of the book and back into it, ms: out, it picks up speed; in, it settles. The
 * pages after it set off at `close`, which keeps the first of them just clear of the leaf's edge
 * (their transition is 160 ms, quick first), and the whole takes no longer than a fade did. Of
 * several leaves the later stand in the way of the pages after them, so these wait a little longer.
 */
const LEAF = {
  out: { duration: 180, delay: 0, easing: 'cubic-bezier(0.35, 0, 0.8, 0.75)' },
  in: { duration: 220, delay: 20, easing: 'cubic-bezier(0.2, 0.3, 0.3, 1)' },
  close: 125,
  closeSeveral: 160,
  /** How far off the eye is, px: the edge that swings up grows by about a sixth. */
  eye: 900,
  /** The light it loses as it turns away. */
  shade: 0.16,
} as const;

/** Pages settling in place, ms: over before a leaf is out; what lies under them, until one is in. */
const SETTLE = {
  come: { duration: 120, easing: 'ease-out' },
  lie: { duration: 240, easing: 'ease-out' },
} as const;

/** A box in some layer's own px. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** Anything that moves and says when it has stopped: an app-core motion, a Web Animation. */
interface Moving {
  readonly finished: Promise<unknown>;
}
type Started = (motion: Moving) => void;

/**
 * Asks the glass for a frame while any motion handed to it runs: Web Animations change no style
 * attribute, so the grid's own watch on its subtree does not see them.
 */
export function awake(wake: () => void): Started {
  let moving = 0;
  let frame = 0;
  const tick = () => {
    wake();
    frame = moving > 0 ? requestAnimationFrame(tick) : 0;
  };
  return (motion) => {
    moving += 1;
    if (frame === 0) frame = requestAnimationFrame(tick);
    const done = () => {
      moving -= 1;
    };
    void motion.finished.then(done, done);
  };
}

/** Turns a quarter-turn count of degrees into the shortest way round: (-180, 180]. */
export function shortestTurn(degrees: number): number {
  const d = ((degrees % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/** The turn's start: the sheet, now in its new box `to`, drawn in its old box `from`. */
export function turnStart(
  from: Box,
  to: Box,
  degrees: number,
): { dx: number; dy: number; angle: number; scale: number } {
  const side = Math.abs(degrees) === 90;
  const scale = to.width > 0 && to.height > 0 ? from.width / (side ? to.height : to.width) : 1;
  return {
    dx: from.left + from.width / 2 - (to.left + to.width / 2),
    dy: from.top + from.height / 2 - (to.top + to.height / 2),
    angle: -degrees,
    scale,
  };
}

const turning = new WeakMap<HTMLElement, Animation>();

/** Keyframe rate of a turn, as app-core's Web Animations. */
const FPS = 120;

/** The turn's spring from 1 to rest at 120 Hz, as a share of the way still to go. */
const TURN_CURVE: readonly number[] = (() => {
  const curve: number[] = [];
  for (let i = 0; ; i++) {
    const [x, v] = solve(MOVE, 1, 0, i / FPS);
    if (Math.abs(x) < 1e-3 && Math.abs(v) < 1e-2) break;
    curve.push(x);
  }
  curve.push(0);
  return curve;
})();

/** A sheet's own `translate`, `rotate` and `scale` as drawn now (a turn under way), or none. */
function drawnTurn(sheet: HTMLElement): { dx: number; dy: number; angle: number; scale: number } {
  const style = getComputedStyle(sheet);
  const [dx = 0, dy = 0] = style.translate.split(' ').map((v) => Number.parseFloat(v) || 0);
  const angle = Number.parseFloat(style.rotate) || 0;
  const scale = style.scale === 'none' ? 1 : Number.parseFloat(style.scale) || 1;
  return { dx, dy, angle, scale };
}

/**
 * Turns `sheet`, laid out in its new box `to`, from its old box `from` by `degrees` (clockwise,
 * the shortest way); with no turn it only moves and sizes from the old box to the new. Drawn on
 * the sheet's own `translate`, `rotate` and `scale`, which compose with its stylesheet transform
 * (a held finger's lift), as a Web Animation of the spring, so a busy main thread does not stop
 * it and nothing is left on the sheet at rest. A turn under way is turned on from where it is
 * drawn. Under reduced motion the sheet fades in its new shape instead.
 */
export function turn(
  sheet: HTMLElement,
  from: Box,
  to: Box,
  degrees: number,
  started: Started,
): void {
  const was = drawnTurn(sheet);
  turning.get(sheet)?.cancel();
  if (reducedMotion()) {
    if (degrees !== 0) started(animateStyle(sheet, 'opacity', 0, 1, { spring: FADE }));
    return;
  }
  // The old box as it was drawn: a turn under way moved, turned and sized it.
  const seen: Box = {
    left: from.left + was.dx + (from.width * (1 - was.scale)) / 2,
    top: from.top + was.dy + (from.height * (1 - was.scale)) / 2,
    width: from.width * was.scale,
    height: from.height * was.scale,
  };
  const start = turnStart(seen, to, degrees);
  start.angle += was.angle;
  const frames = TURN_CURVE.map((k) => ({
    translate: `${start.dx * k}px ${start.dy * k}px`,
    rotate: `${start.angle * k}deg`,
    scale: String(1 + (start.scale - 1) * k),
  }));
  const animation = sheet.animate(frames, {
    duration: ((frames.length - 1) * 1000) / FPS,
    easing: 'linear',
  });
  turning.set(sheet, animation);
  started(animation);
  const done = () => {
    if (turning.get(sheet) === animation) turning.delete(sheet);
  };
  void animation.finished.then(done, done);
}

/**
 * A copy that came into the grid: from the page it copies (`from`, its offset in table px) it
 * slides to its cell on the cell's own transition and fades in.
 */
export function appear(
  cell: HTMLElement,
  from: { readonly dx: number; readonly dy: number },
  started: Started,
): void {
  started(animateStyle(cell, 'opacity', 0, 1, { spring: FADE }));
  slideFrom(cell, from.dx, from.dy);
}

/**
 * Starts `cell` `dx`, `dy` px away from its place and lets its stylesheet transition carry it
 * home: the inline transform React wrote is kept, so React's next write still matches it.
 */
function slideFrom(cell: HTMLElement, dx: number, dy: number): void {
  const home = cell.style.transform;
  cell.style.transition = 'none';
  cell.style.transform = `translate(${dx}px, ${dy}px) ${home}`;
  cell.getBoundingClientRect();
  cell.style.removeProperty('transition');
  cell.style.transform = home;
}

/** The leaves now turning, by page: 0 lies in its place, 1 stands on edge. */
const leaves = new Map<string, { animation: Animation; from: number; to: number }>();

/**
 * Turns the page's leaf on its left edge, out of the book (`to` 1) or into it (0); one that is
 * turning the other way, by an undo or a redo on the way, is turned back from where it is.
 */
function turnLeaf(id: string, sheet: HTMLElement, to: 0 | 1, started: Started): Animation {
  const was = leaves.get(id);
  const done = was?.animation.effect?.getComputedTiming().progress ?? 1;
  const from = was ? was.from + (was.to - was.from) * done : 1 - to;
  was?.animation.cancel();
  const at = (open: number): Keyframe => ({
    transformOrigin: '0 50%',
    transform: `perspective(${LEAF.eye}px) rotateY(${-90 * open}deg)`,
    filter: `brightness(${1 - LEAF.shade * open})`,
  });
  const animation = sheet.animate([at(from), at(to)], {
    ...(to === 1 ? LEAF.out : LEAF.in),
    fill: to === 1 ? 'forwards' : 'backwards',
  });
  leaves.set(id, { animation, from, to });
  started(animation);
  const end = () => {
    if (leaves.get(id)?.animation === animation) leaves.delete(id);
  };
  void animation.finished.then(end, end);
  return animation;
}

/** A page from elsewhere is turned into its place; its number shows once it lies there. */
export function comeIn(id: string, cell: HTMLElement, sheet: HTMLElement, started: Started): void {
  if (reducedMotion()) return;
  cell.dataset.landing = '';
  const end = () => delete cell.dataset.landing;
  void turnLeaf(id, sheet, 0, started).finished.then(end, end);
}

/** The still copies now going out at the end of a row, by page. */
const wraps = new Map<string, HTMLElement>();

/**
 * Another document's page (`cell`), the same as one just taken off (`gone`), shows that one's
 * picture until its own is drawn: it is simply there, with no white between.
 */
export function keepPicture(cell: HTMLElement, gone: HTMLElement): void {
  const from = gone.querySelector('canvas');
  const to = cell.querySelector('canvas');
  if (!from || !to || from.width === 0) return;
  to.width = from.width;
  to.height = from.height;
  to.getContext('2d')?.drawImage(from, 0, 0);
  to.dataset.state = 'preview';
}

interface Place {
  readonly x: number;
  readonly y: number;
}

/** Where an element's transform draws it now. */
function drawnAt(el: HTMLElement): Place {
  const { e, f } = new DOMMatrixReadOnly(getComputedStyle(el).transform);
  return { x: e, y: f };
}

/** A cell's ease to a new place, if one runs. */
const slides = (cell: HTMLElement) =>
  cell
    .getAnimations()
    .filter((a) => a instanceof CSSTransition && a.transitionProperty === 'transform');

/**
 * Where a cell whose place changed from `old` is drawn. A cell that React moved among its siblings
 * (a reorder) has lost its transition, and stands in its new place already: it was at `old`.
 */
const drawnFrom = (cell: HTMLElement, old: Place): Place =>
  slides(cell).length > 0 ? drawnAt(cell) : old;

/** Lets a cell go to its place `home` from `old`, also where its transition was lost. */
export function slide(cell: HTMLElement, old: Place, home: Place): void {
  if (slides(cell).length === 0) slideFrom(cell, old.x - home.x, old.y - home.y);
}

/**
 * Many pages are given new places farther off than an eye can follow: nothing travels. Each page is
 * put in its place and its picture comes up there, over the one that lay there (`remain`).
 */
export function settle(cell: HTMLElement, sheet: HTMLElement, started: Started): void {
  if (reducedMotion()) return;
  for (const slide of slides(cell)) slide.finish();
  started(sheet.animate([{ opacity: 0 }, { opacity: 1 }], SETTLE.come));
}

/**
 * The picture a page leaves behind at `at` in `layer`, under the cells: it lies still until the one
 * that takes its place is there (`covered`), its shadow handed over to it; else it fades.
 */
export function remain(
  cell: HTMLElement,
  at: Place,
  covered: boolean,
  layer: HTMLElement,
  started: Started,
): void {
  if (reducedMotion()) return;
  const { copy, end } = still(cell, at, layer);
  copy.removeAttribute('aria-selected');
  copy.querySelector(`.${styles.number}`)?.remove();
  const sheet = copy.querySelector<HTMLElement>(`.${styles.sheet}`);
  if (!sheet) {
    end();
    return;
  }
  const going = covered
    ? sheet.animate({ boxShadow: 'none' }, SETTLE.lie)
    : sheet.animate({ opacity: 0 }, { ...SETTLE.come, fill: 'forwards' });
  started(going);
  void going.finished.then(end, end);
}

/**
 * A page whose place (table px) went from `old` to `home` in another row: a still copy goes on from where the
 * page is drawn, `by` px (left when negative), out at the grid's edge, while the cell comes in from
 * the other edge, in step with the pages beside it. A page sent back on the way comes back from
 * where that copy is. `scroll` is the grid's, before and now. Returns the copy.
 */
export function wrap(
  id: string,
  cell: HTMLElement,
  old: Place,
  home: Place,
  by: number,
  width: number,
  scroll: { readonly was: number; readonly now: number },
  layer: HTMLElement,
): HTMLElement | undefined {
  if (reducedMotion()) return undefined;
  const at = drawnFrom(cell, old);
  const own = cell.offsetWidth;
  const last = wraps.get(id);
  const back = last && drawnAt(last);
  last?.remove();
  const { copy, end } = still(cell, { x: at.x, y: at.y - scroll.was }, layer);
  wraps.set(id, copy);
  copy.getBoundingClientRect();
  copy.style.removeProperty('transition');
  const out = by < 0 ? Math.min(at.x + by, -own) : Math.max(at.x + by, width);
  copy.style.transform = `translate(${out}px, ${at.y - scroll.was}px)`;
  const from =
    back && Math.abs(back.y + scroll.now - home.y) < 1
      ? back.x
      : by < 0
        ? Math.max(home.x - by, width)
        : Math.min(home.x - by, -own);
  slideFrom(cell, from - home.x, 0);
  const done = () => {
    end();
    if (wraps.get(id) === copy) wraps.delete(id);
  };
  void Promise.all(copy.getAnimations().map((a) => a.finished)).then(done, done);
  return copy;
}

/** A page taken past the others (a reorder undone) goes to its place under them. */
export function passUnder(cell: HTMLElement): void {
  const moves = cell.getAnimations();
  if (moves.length === 0) return;
  cell.style.zIndex = '-1';
  const end = () => cell.style.removeProperty('z-index');
  void Promise.all(moves.map((a) => a.finished)).then(end, end);
}

/** Holds a cell just sent to a new place until the `count` leaves turning now are out of its way. */
export function waitForLeaves(cell: HTMLElement, count: number): void {
  const delay = count > 1 ? LEAF.closeSeveral : LEAF.close;
  for (const move of cell.getAnimations()) {
    if (move instanceof CSSTransition && !Number(move.currentTime))
      move.effect?.updateTiming({ delay });
  }
}

/** A still copy of a cell, its pixels too, standing at `at` in `layer`; `end` takes it away. */
function still(
  cell: HTMLElement,
  at: { readonly x: number; readonly y: number },
  layer: HTMLElement,
): { copy: HTMLElement; end: () => void } {
  const copy = cell.cloneNode(true) as HTMLElement;
  quiet(copy);
  copy.inert = true;
  copy.style.pointerEvents = 'none';
  copy.style.transition = 'none';
  copy.style.transform = `translate(${at.x}px, ${at.y}px)`;
  const pixels = copyPixels(cell.querySelector('canvas'));
  const blank = copy.querySelector('canvas');
  let unregister: (() => void) | undefined;
  if (pixels && blank) {
    pixels.className = blank.className;
    blank.replaceWith(pixels);
    unregister = registerCanvas(pixels, 'page');
    notePainted(pixels);
  }
  layer.append(copy);
  return {
    copy,
    end: () => {
      unregister?.();
      copy.remove();
    },
  };
}

/**
 * A page that left the grid: a still copy of its cell (`gone`, already off the page) stands at
 * `at` in `layer` and is turned out, or slides `into` the page it was a copy of and fades.
 */
export function leave(
  id: string,
  gone: HTMLElement,
  at: { readonly x: number; readonly y: number },
  into: { readonly x: number; readonly y: number } | null,
  layer: HTMLElement,
  started: Started,
): void {
  if (into === null && reducedMotion()) return;
  const { copy, end } = still(gone, at, layer);
  const sheet = copy.querySelector<HTMLElement>(`.${styles.sheet}`);
  if (into === null && sheet) {
    copy.removeAttribute('aria-selected');
    copy.querySelector(`.${styles.number}`)?.remove();
    void turnLeaf(id, sheet, 1, started).finished.then(end, end);
    return;
  }
  const fade = animateStyle(copy, 'opacity', 1, 0, { spring: FADE, keep: true });
  started(fade);
  if (into !== null) {
    copy.getBoundingClientRect();
    copy.style.removeProperty('transition');
    copy.style.transform = `translate(${into.x}px, ${into.y}px)`;
  }
  void fade.finished.then(end);
}

/**
 * The drag preview lifts from the page's place: drawn at `from` (the sheet's box, in the
 * preview's layer px) and carried on the spring to where the pointer holds it, its stylesheet
 * place (`translate`, written as the pointer moves) at its stylesheet size.
 */
export function lift(
  preview: HTMLElement,
  from: Box,
  at: { readonly x: number; readonly y: number },
  started: Started,
): void {
  const width = preview.offsetWidth;
  if (width === 0 || reducedMotion()) return;
  const scale = from.width / width;
  started(
    animateStyle(preview, 'transform', [from.left - at.x, from.top - at.y, scale], [0, 0, 1], {
      spring: MOVE,
    }),
  );
}

/**
 * The preview's place under the pointer jumped by `dy` (it goes over to the other side of the
 * pointer): it is carried there on the spring from where it is drawn, its lift included.
 */
export function swing(preview: HTMLElement, dy: number, started: Started): void {
  if (reducedMotion()) return;
  const drawn = new DOMMatrixReadOnly(getComputedStyle(preview).transform);
  started(
    animateStyle(preview, 'transform', [drawn.e, drawn.f - dy, drawn.a], [0, 0, 1], {
      spring: MOVE,
    }),
  );
}

/**
 * The dragged page comes down from the preview into its cell: the cell starts where the
 * preview's page is (its sheet at the preview's size) and both settle on the cell's transitions,
 * its number fading back in once it is home.
 */
export function land(cell: HTMLElement, sheet: HTMLElement, preview: Box, own: Box): void {
  if (reducedMotion() || own.width === 0) return;
  const scale = preview.width / own.width;
  const dx = preview.left + preview.width / 2 - (own.left + own.width / 2);
  const dy = preview.top + preview.height / 2 - (own.top + own.height / 2);
  sheet.style.transition = 'none';
  sheet.style.transform = `scale(${scale})`;
  cell.dataset.landing = '';
  slideFrom(cell, dx, dy);
  sheet.style.removeProperty('transition');
  sheet.style.removeProperty('transform');
  const done = (event: TransitionEvent) => {
    if (event.target !== cell || event.propertyName !== 'transform') return;
    cell.removeEventListener('transitionend', done);
    cell.removeEventListener('transitioncancel', done);
    delete cell.dataset.landing;
  };
  cell.addEventListener('transitionend', done);
  cell.addEventListener('transitioncancel', done);
}
