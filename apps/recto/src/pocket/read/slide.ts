/**
 * The page number is also a handle (DSN-141): slid sideways, the document's pages go by over the
 * thumb, and the reader is taken to the one it rests on. The slide begins where the thumb is,
 * and its steps are as small as the document is long, so from anywhere on the screen the first
 * and the last page are both in reach. The ruler is the same slide on a way of its own.
 *
 * - **A flick keeps going**: its speed falls as e^(-3t). The page it lands on is chosen as it is
 *   let go and the curve is fitted to end there; the last part settles on a spring.
 * - **The ends give**: past them the handle follows at half the finger, a little way, and returns.
 * - **One jump**: the document moves once, when the handle rests. A press on the handle catches
 *   it; a press anywhere else lands it at once. A touch the browser takes away goes nowhere.
 */
import {
  clamp,
  reducedMotion,
  solve,
  type Spring,
  velocityTracker,
  type VelocityTracker,
} from '@pdf-editor/app-core/motion';
import { type PointerEvent, useEffect, useRef, useState } from 'react';

import { tick } from '../motion';

/** Movement that makes a press a slide. */
const SLOP = 9;
/** The largest step between two pages, and the room kept at the screen's edges. */
const STEP = 26;
const EDGE = 20;
/** Past an end the handle goes three steps at most, and in a long document this many px. */
const GIVE_STEPS = 3;
const GIVE = 24;

/** Slower than this (px per second) a release is no flick: it lands on the page it shows. */
const FLICK = 140;
/** How fast a flick loses its speed, per second. */
const FRICTION = 3;
/** Fitted to a page nearer than the flick would go, the curve is never steeper than this. */
const STEEPEST = 12;
/** The end of the way, which the spring takes over: half a page, or this many px. */
const NEAR_PX = 10;
/** Natural frequency 17.5, damping ratio 1.04. */
const SETTLE: Spring = { stiffness: 17.5 ** 2, damping: 2 * 1.04 * 17.5 };

/** How the thumb's place answers to the document's pages. A place is a page, or between two. */
export interface Way {
  /** The thumb at `from`, CSS px from the left, is on place `at`. */
  readonly from: number;
  readonly at: number;
  readonly last: number;
  /** CSS px for a page, backwards and onwards from there. */
  readonly back: number;
  readonly on: number;
  /** How far past an end the handle goes, CSS px. */
  readonly give: number;
}

/** The way of a slide that begins under the thumb: both ends are within the screen. */
export function wayFrom(from: number, at: number, count: number, width: number): Way {
  const last = Math.max(0, count - 1);
  const step = (room: number, pages: number) =>
    pages <= 0 ? STEP : Math.min(STEP, Math.max(1, room) / pages);
  const back = step(from - EDGE, at);
  const on = step(width - EDGE - from, last - at);
  return { from, at, last, back, on, give: Math.max(GIVE, GIVE_STEPS * Math.min(back, on)) };
}

/** The place under a thumb at `x`. Past an end it is past the end, by half of how far x is. */
export function placeAt(way: Way, x: number): number {
  const moved = x - way.from;
  const step = moved < 0 ? way.back : way.on;
  const room = (moved < 0 ? way.at : way.last - way.at) * step;
  const past = Math.abs(moved) - room;
  if (past <= 0) return way.at + moved / step;
  const over = reducedMotion() ? 0 : Math.min(way.give, past / 2);
  return moved < 0 ? -over / step : way.last + over / step;
}

/** Where the handle is for a place, CSS px from the left. */
const xOf = (way: Way, place: number): number =>
  way.from + (place - way.at) * (place < way.at ? way.back : way.on);

/** The page a release lands on, at `speed` pages per second. */
export const landing = (place: number, speed: number, last: number): number =>
  clamp(Math.round(place + speed / FRICTION), 0, last);

/** The place `t` seconds after a release on the way to page `to`, and whether it rests. */
export function rollAt(
  place: number,
  speed: number,
  to: number,
  near: number,
  t: number,
): readonly [place: number, rests: boolean] {
  const way = to - place;
  const k = way === 0 ? 0 : speed / way;
  let left = -way;
  let v = speed;
  let since = t;
  if (k > 0 && k <= STEEPEST && Math.abs(way) > near) {
    const until = Math.log(Math.abs(way) / near) / k;
    if (t < until) return [to - way * Math.exp(-k * t), false];
    left = -Math.sign(way) * near;
    v = -left * k;
    since = t - until;
  }
  const [x, vx] = solve(SETTLE, left, v, since);
  // Near enough that the number is its own already, however small a page is on the screen.
  const still = Math.abs(x) < Math.min(0.4, 0.04 * near) && Math.abs(vx) < near;
  return still ? [to, true] : [to + x, false];
}

export interface Slide {
  readonly page: number;
  /** The page and how far to the next; past the ends while they give. */
  readonly place: number;
  /** Where the handle is, CSS px from the left. */
  readonly x: number;
}

interface Press {
  /** The pointer that holds it; null once it is let go and rolls. */
  id: number | null;
  readonly el: HTMLElement;
  way: Way;
  x: number;
  place: number;
  /** The page the slide began on. */
  readonly began: number;
  on: boolean;
  readonly track: VelocityTracker;
  /** Ends a roll where it is, or on its page. */
  stop: (() => void) | undefined;
}

interface SlideOptions {
  readonly page: number;
  readonly count: number;
  readonly onPage: (page: number) => void;
  /** Its own way, on which any press is a slide already (the ruler). */
  readonly way?: (el: HTMLElement) => Way;
}

/** The handle's listeners, and where the slide is while one runs. */
export function useSlide({ page, count, onPage, way }: SlideOptions) {
  const [slide, setSlide] = useState<Slide | undefined>(undefined);
  const press = useRef<Press | null>(null);
  /** The press was a slide: the click that ends it presses nothing. */
  const slid = useRef(false);
  const live = useRef(onPage);
  useEffect(() => {
    live.current = onPage;
  });
  useEffect(
    () => () => {
      press.current?.stop?.();
      press.current = null;
    },
    [],
  );

  const show = (own: Press, place: number) => {
    const last = own.way.last;
    const next = clamp(Math.round(place), 0, last);
    if (next !== clamp(Math.round(own.place), 0, last)) tick();
    own.place = place;
    setSlide({ page: next, place, x: xOf(own.way, place) });
  };
  const rest = (own: Press, to: number) => {
    own.stop?.();
    if (press.current === own) press.current = null;
    setSlide(undefined);
    if (to !== own.began) live.current(to);
  };
  /** Ends the slide without going anywhere. */
  const drop = () => {
    const own = press.current;
    if (own) rest(own, own.began);
  };
  const end = (event: PointerEvent, taken: boolean) => {
    const own = press.current;
    if (own?.id !== event.pointerId) return;
    own.id = null;
    if (!own.on || !taken) {
      rest(own, own.began);
      return;
    }
    const { last, back, on, give } = own.way;
    const v = own.track.velocity(event.timeStamp).x;
    const step = v < 0 ? back : on;
    const speed = Math.abs(v) < FLICK || reducedMotion() ? 0 : v / step;
    const from = own.place;
    const to = landing(from, speed, last);
    if (speed === 0) {
      rest(own, to);
      return;
    }
    const near = Math.max(0.5, NEAR_PX / step);
    let rested = false;
    own.stop = roll(
      (t) => {
        const [place, rests] = rollAt(from, speed, to, near, t);
        if (rested) rest(own, to);
        else show(own, clamp(place, -give / back, last + give / on));
        // Seen on its page for a frame before the document goes there.
        rested = rests;
      },
      (target) => {
        if (!own.el.contains(target)) rest(own, to);
      },
    );
  };
  return {
    slide,
    drop,
    /** Whether the click now ending belongs to a slide. */
    wasSlide: () => slid.current,
    handle: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const rolling = press.current;
        if (rolling && rolling.id !== null) return;
        slid.current = false;
        if (count < 2 || !event.isPrimary || event.button !== 0) return;
        rolling?.stop?.();
        const x = event.clientX;
        const el = event.currentTarget;
        const at = rolling ? clamp(rolling.place, 0, count - 1) : page;
        const own: Press = {
          id: event.pointerId,
          el,
          way: way ? way(el) : wayFrom(x, at, count, window.innerWidth),
          x,
          place: at,
          began: rolling?.began ?? page,
          on: rolling !== null || way !== undefined,
          track: velocityTracker(),
          stop: undefined,
        };
        own.track.add(event.timeStamp, x, 0);
        press.current = own;
        slid.current = own.on;
        el.setPointerCapture(event.pointerId);
        if (own.on) show(own, placeAt(own.way, x));
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const own = press.current;
        if (own?.id !== event.pointerId) return;
        own.track.add(event.timeStamp, event.clientX, 0);
        if (!own.on && Math.abs(event.clientX - own.x) <= SLOP) return;
        own.on = true;
        slid.current = true;
        show(own, placeAt(own.way, event.clientX));
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
    },
  };
}

/** Calls `step` each frame with the seconds gone, and says where else the screen is pressed. */
function roll(step: (t: number) => void, onPress: (target: Node) => void): () => void {
  const began = performance.now();
  let frame = 0;
  const next = (now: number) => {
    frame = requestAnimationFrame(next);
    step(Math.max(0, now - began) / 1000);
  };
  const pressed = (event: Event) => {
    if (event.target instanceof Node) onPress(event.target);
  };
  frame = requestAnimationFrame(next);
  window.addEventListener('pointerdown', pressed, { capture: true });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('pointerdown', pressed, { capture: true });
  };
}
