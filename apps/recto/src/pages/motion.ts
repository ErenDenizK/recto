/**
 * The grid's own motion as pages are arranged (DSN-125): the grid is a table of sheets, and every
 * change to it is a motion that can be followed. Cells moving to new places ease there on their
 * stylesheet transition (`--dur`, as delete and undo always have); what this file adds is the
 * rest, in the language of the flights between the modes (DSN-119, `flight.ts`):
 *
 * - **Turn.** A rotated sheet turns from where it stood to its new shape on the flight's spring;
 *   its pixels turn with it (`Thumb`), so it never shows blank.
 * - **Appear.** A page that comes (a copy, an insert, an undone delete) fades in; a copy takes
 *   off from the page it copies and slides to its place, a page from elsewhere grows in place.
 * - **Leave.** A page that goes fades where it stood, as a still copy over the grid; a copy whose
 *   page stays goes back into it.
 * - **Lift and land.** A dragged page lifts from its place into the preview under the pointer,
 *   and on the drop (or a cancel) the page comes down from the preview into its cell.
 *
 * Under reduced motion nothing turns, slides or grows: the fades stay, short (app-core's
 * reduced fade), and a turned sheet fades in its new shape.
 */
import { animateStyle, reducedMotion, solve, spring } from '@pdf-editor/app-core/motion';

import { notePainted, registerCanvas } from '../reader/canvases';
import { copyPixels, quiet } from './flight';
import styles from './pages.module.css';

/** A sheet's turn, a lift and a landing: the flight's critically damped spring. */
const MOVE = spring(0.45);
/** A page appearing or leaving: the flight's fade. */
const FADE = spring(0.3);
/** How small a page that appears in place starts, and a page that leaves ends. */
const SHRUNK = 0.96;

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
 * A page that came into the grid: from `from` (a page it copies, offset in table px) it slides
 * to its cell on the cell's own transition and fades in; with no `from` it fades in and grows
 * where it stands.
 */
export function appear(
  cell: HTMLElement,
  sheet: HTMLElement | null,
  from: { readonly dx: number; readonly dy: number } | null,
  started: Started,
): void {
  started(animateStyle(cell, 'opacity', 0, 1, { spring: FADE }));
  if (from !== null) {
    slideFrom(cell, from.dx, from.dy);
  } else if (sheet !== null) {
    started(animateStyle(sheet, 'transform', [0, 0, SHRUNK], [0, 0, 1], { spring: FADE }));
  }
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

/**
 * A page that left the grid: a still copy of its cell (`gone`, already off the page) stands at
 * `at` in `layer` and fades, shrinking a little, or slides `into` the page it was a copy of.
 */
export function leave(
  gone: HTMLElement,
  at: { readonly x: number; readonly y: number },
  into: { readonly x: number; readonly y: number } | null,
  layer: HTMLElement,
  started: Started,
): void {
  const copy = gone.cloneNode(true) as HTMLElement;
  quiet(copy);
  copy.inert = true;
  copy.style.pointerEvents = 'none';
  copy.style.transition = 'none';
  copy.style.transform = `translate(${at.x}px, ${at.y}px)`;
  const pixels = copyPixels(gone.querySelector('canvas'));
  const blank = copy.querySelector('canvas');
  let unregister: (() => void) | undefined;
  if (pixels && blank) {
    pixels.className = blank.className;
    blank.replaceWith(pixels);
    unregister = registerCanvas(pixels, 'page');
    notePainted(pixels);
  }
  layer.append(copy);
  const fade = animateStyle(copy, 'opacity', 1, 0, { spring: FADE, keep: true });
  started(fade);
  if (into !== null) {
    copy.getBoundingClientRect();
    copy.style.removeProperty('transition');
    copy.style.transform = `translate(${into.x}px, ${into.y}px)`;
  } else {
    const sheet = copy.querySelector<HTMLElement>(`.${styles.sheet}`);
    if (sheet) {
      started(
        animateStyle(sheet, 'transform', [0, 0, 1], [0, 0, SHRUNK], { spring: FADE, keep: true }),
      );
    }
  }
  void fade.finished.then(() => {
    unregister?.();
    copy.remove();
  });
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
