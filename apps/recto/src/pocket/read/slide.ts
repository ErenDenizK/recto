/**
 * The page number is also a handle (DSN-141): slid sideways, the document's pages go by over the
 * thumb, and the reader is taken to the one it is lifted on. The slide begins where the thumb is,
 * and its steps are as small as the document is long, so from anywhere on the screen the first
 * and the last page are both in reach.
 */
import { type PointerEvent, useRef, useState } from 'react';

import { tick } from '../motion';

/** Movement that makes a press a slide. */
const SLOP = 9;
/** The largest step between two pages, and the room kept at the screen's edges. */
const STEP = 26;
const EDGE = 20;

/** The page under a thumb that pressed at `from`, on page `at`, and is now at `x`. */
export function slidePage(
  x: number,
  from: number,
  at: number,
  count: number,
  width: number,
): number {
  const back = x < from;
  const pages = back ? at : count - 1 - at;
  if (pages <= 0) return at;
  const room = Math.max(1, back ? from - EDGE : width - EDGE - from);
  const step = Math.min(STEP, room / pages);
  const moved = Math.min(pages, Math.round(Math.abs(x - from) / step));
  return at + (back ? -moved : moved);
}

export interface Slide {
  readonly page: number;
  /** Where the thumb is, CSS px from the left. */
  readonly x: number;
}

/** The handle's listeners, and where the slide is while one runs. */
export function useSlide(at: number, count: number, onPage: (page: number) => void) {
  const [slide, setSlide] = useState<Slide | undefined>(undefined);
  const press = useRef<{ id: number; x: number; at: number; page: number; on: boolean } | null>(
    null,
  );
  /** The press was a slide: the click that ends it presses nothing. */
  const slid = useRef(false);
  const end = (event: PointerEvent, taken: boolean) => {
    const own = press.current;
    if (own?.id !== event.pointerId) return;
    press.current = null;
    if (!own.on) return;
    setSlide(undefined);
    if (taken && own.page !== own.at) onPage(own.page);
  };
  return {
    slide,
    /** Whether the click now ending belongs to a slide. */
    wasSlide: () => slid.current,
    handle: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        slid.current = false;
        if (count < 2 || !event.isPrimary || event.button !== 0) return;
        press.current = { id: event.pointerId, x: event.clientX, at, page: at, on: false };
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        const own = press.current;
        if (own?.id !== event.pointerId) return;
        if (!own.on && Math.abs(event.clientX - own.x) <= SLOP) return;
        own.on = true;
        slid.current = true;
        const page = slidePage(event.clientX, own.x, own.at, count, window.innerWidth);
        if (page !== own.page) tick();
        own.page = page;
        setSlide({ page, x: event.clientX });
      },
      onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
      onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
    },
  };
}
