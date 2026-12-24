/**
 * The lasso's pointer on one page (DSN-131), without React: a press on empty paper that travels
 * draws a loop, and its release tells the owner the closed loop. The line is drawn in the pointer
 * event itself, as the pen's is. A finger that may not draw (a stylus has been seen) scrolls the
 * pages instead, and a second finger drops the loop (`mark/input.ts`, the pen's rule).
 */
import { velocityTracker } from '@pdf-editor/app-core/motion';

import styles from '../edit/edit.module.css';
import { fling } from '../mark/fling';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Points closer than this to the last are dropped, CSS px. */
const STEP = 2;
/** Travel up to which a press is a tap and past which it draws, CSS px: a fingertip rolls. */
export const tapSlop = (event: PointerEvent) => (event.pointerType === 'mouse' ? 4 : 10);
/** How long the closed loop's fade is given before it goes (ms). */
const FADE_MS = 200;

/** The loop or the scroll under way, on whichever page: what drops it. */
let under: (() => void) | null = null;

/** Drops the loop or the scroll under way; one that has ended is not changed. */
export function dropFollowing(): void {
  under?.();
  under = null;
}

/** Follows `pointerId` on the window until it lifts, is taken away or is dropped (`dropFollowing`). */
function follow(
  pointerId: number,
  on: {
    readonly move: (event: PointerEvent) => void;
    readonly up: (event: PointerEvent) => void;
    readonly drop?: () => void;
  },
): void {
  const mine = (run: (event: PointerEvent) => void) => (event: PointerEvent) => {
    if (event.pointerId === pointerId) run(event);
  };
  const move = mine(on.move);
  const up = mine((event) => {
    stop();
    on.up(event);
  });
  const cancel = mine(() => drop());
  const stop = () => {
    if (under === drop) under = null;
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
  };
  const drop = () => {
    stop();
    on.drop?.();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  under = drop;
}

/** Scrolls the pages of `el` with the finger of `press`. */
export function followScroll(el: Element, press: PointerEvent): void {
  const viewport = el.closest('[data-reader-viewport]');
  const track = velocityTracker();
  track.add(press.timeStamp, press.clientX, press.clientY);
  let { clientX: x, clientY: y } = press;
  follow(press.pointerId, {
    move: (event) => {
      track.add(event.timeStamp, event.clientX, event.clientY);
      viewport?.scrollBy(x - event.clientX, y - event.clientY);
      x = event.clientX;
      y = event.clientY;
    },
    up: (event) => {
      if (viewport) fling(viewport, track.velocity(event.timeStamp));
    },
  });
}

/**
 * Draws a loop in `layer` from `press`; `at` gives an event's place in the layer's own px.
 * `began` is told when the press becomes a loop, `closed` the loop at its release; a press that
 * never travels tells neither.
 */
export function followLasso(
  layer: Element,
  press: PointerEvent,
  at: (event: PointerEvent) => Point,
  on: { readonly began: () => void; readonly closed: (loop: readonly Point[]) => void },
): void {
  const points: Point[] = [at(press)];
  const start = points[0] as Point;
  let svg: SVGSVGElement | null = null;
  let path: SVGPathElement | null = null;
  let d = `M${start.x.toFixed(1)} ${start.y.toFixed(1)}`;
  const add = (event: PointerEvent) => {
    const p = at(event);
    const last = points[points.length - 1] as Point;
    if (Math.hypot(p.x - last.x, p.y - last.y) < STEP) return;
    points.push(p);
    d += `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  };
  follow(press.pointerId, {
    move: (event) => {
      const samples = event.getCoalescedEvents?.() ?? [];
      for (const sample of samples.length > 0 ? samples : [event]) add(sample);
      if (svg === null) {
        if (!points.some((p) => Math.hypot(p.x - start.x, p.y - start.y) > tapSlop(event))) return;
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('class', styles.lasso ?? '');
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');
        svg.setAttribute('aria-hidden', 'true');
        svg.dataset.lassoLine = '';
        path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        svg.append(path);
        layer.append(svg);
        on.began();
      }
      path?.setAttribute('d', d);
    },
    up: (event) => {
      if (svg === null) return;
      add(event);
      path?.setAttribute('d', `${d}Z`);
      const line = svg;
      line.dataset.done = '';
      window.setTimeout(() => line.remove(), FADE_MS);
      on.closed(points);
    },
    drop: () => svg?.remove(),
  });
}
