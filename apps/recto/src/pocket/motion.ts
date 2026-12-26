/**
 * How things move on the phone (DSN-141). What changes place or fades does so on the browser's
 * own animations, on a spring sampled into an easing: they run beside the main thread, so a page
 * being drawn cannot make them stutter. Only the bar's body is moved by script (`bar/Bar.tsx`).
 * Under reduced motion nothing travels: what comes in fades in.
 */
import { reducedMotion, solve, spring, type Spring } from '@pdf-editor/app-core/motion';

/** A screen or a sheet on its way. */
export const FLY = { ms: 460, spring: spring(0.42, 0.14) } as const;
/** Something small that comes in: a control of the bar, the page over the thumb. */
export const SOFT = { ms: 380, spring: spring(0.3, 0.22) } as const;

const POINTS = 36;
const easings = new Map<Spring, string>();

function easingOf({ ms, spring: s }: { readonly ms: number; readonly spring: Spring }): string {
  let easing = easings.get(s);
  if (easing === undefined) {
    if (!CSS.supports('transition-timing-function', 'linear(0, 1)')) {
      easing = 'cubic-bezier(.2, .9, .25, 1)';
    } else {
      const at = Array.from({ length: POINTS + 1 }, (_, i) =>
        i === POINTS ? 1 : 1 + solve(s, -1, 0, ((i / POINTS) * ms) / 1000)[0],
      );
      easing = `linear(${at.map((v) => v.toFixed(4)).join(',')})`;
    }
    easings.set(s, easing);
  }
  return easing;
}

/** Brings `el` from `from` to how it stands; `opacity` is what it has there. */
export function comeIn(
  el: Element,
  from: { readonly opacity?: number; readonly transform?: string },
  how: typeof FLY | typeof SOFT = SOFT,
  delay = 0,
  opacity = 1,
): Animation {
  const still = reducedMotion();
  const start = still ? { opacity: from.opacity ?? opacity } : from;
  const end = Object.fromEntries(
    Object.keys(start).map((key) => [key, key === 'opacity' ? opacity : 'none']),
  );
  return el.animate([start, end], {
    duration: still ? 120 : how.ms,
    delay: still ? 0 : delay,
    easing: still ? 'ease' : easingOf(how),
    fill: 'backwards',
  });
}

/** Takes `el` away, and holds it so until the animation is cancelled. */
export function goOut(el: Element, to: { readonly transform?: string }, ms: number): Animation {
  const still = reducedMotion();
  return el.animate(
    {
      opacity: [1, 0],
      ...(still || to.transform === undefined ? {} : { transform: ['none', to.transform] }),
    },
    { duration: still ? 120 : ms, easing: 'ease-out', fill: 'forwards' },
  );
}

/** A light tick under the finger, where the phone has one. */
export function tick(ms = 4): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Not here.
  }
}
