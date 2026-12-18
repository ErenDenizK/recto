/**
 * A finger's scroll under a drawing tool, carried on once the finger lifts (DSN-122). The reader
 * scrolls natively, with the platform's momentum; under the pen, the highlighter and the eraser
 * the layer takes every pointer (`touch-action: none`) and moves the pages itself (`marker.ts`),
 * so it hands the finger's release on as the platform would, with app-core's momentum: the
 * release velocity (`velocityTracker`), how far it carries (`project` at UIScrollView's normal
 * rate), and a critically damped spring (`animate`) whose rate is that deceleration's, so the
 * glide leaves at the finger's speed and slows as a native fling does. A press or a wheel
 * anywhere stops it where it is; under reduced motion there is none.
 */
import { animate, type Motion, project, spring } from '@pdf-editor/app-core/motion';

/** UIScrollView's normal deceleration, per millisecond (research 18 §9). */
const RATE = 0.998;
/** The glide: critically damped at the deceleration's rate, ω = −ln(RATE) per millisecond. */
const GLIDE = spring((2 * Math.PI) / (-Math.log(RATE) * 1000));

let glide: Motion<readonly number[]> | null = null;
let watching = false;

/** Stops the glide under way where it is. */
export function stopFling(): void {
  glide?.stop();
  glide = null;
}

/**
 * Carries `el`'s scroll on from a finger lifted at `velocity` (client px per second, the
 * finger's; the pages move against it), up to the ends of what it can scroll.
 */
export function fling(el: Element, velocity: { readonly x: number; readonly y: number }): void {
  stopFling();
  if (!watching) {
    watching = true;
    const passive = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', stopFling, passive);
    window.addEventListener('wheel', stopFling, passive);
  }
  const v = [-velocity.y, -velocity.x];
  const from = [el.scrollTop, el.scrollLeft];
  const most = [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth];
  const to = from.map((at, i) =>
    Math.min(Math.max(0, most[i] ?? 0), Math.max(0, at + project(v[i] ?? 0, RATE))),
  );
  if (Math.hypot((to[0] ?? 0) - (from[0] ?? 0), (to[1] ?? 0) - (from[1] ?? 0)) < 1) return;
  glide = animate(from, to, {
    spring: GLIDE,
    velocity: v,
    onUpdate: ([top = 0, left = 0]) => {
      el.scrollTop = top;
      el.scrollLeft = left;
    },
    // Only the glide under way comes to rest: a stopped one never does.
    onComplete: () => {
      glide = null;
    },
  });
}
