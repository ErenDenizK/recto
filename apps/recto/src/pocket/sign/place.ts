/**
 * Where a held signature may be (DSN-156), worked out in the window's px: inside its page, in
 * what is seen of it, and never under the bar. Kept as fractions of its page, so it stays where
 * it is on the paper while the paper is brought nearer or the phone is turned.
 */

/** A signature's middle and width on a page, as fractions of the page's width and height. */
export interface Place {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

export interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** A signature's middle and width in the window, px; its height is `ratio` widths. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

const clamp = (v: number, from: number, to: number) =>
  // Where there is no room for it, the middle.
  from > to ? (from + to) / 2 : Math.min(to, Math.max(from, v));

/** The part of `page` that is seen in `window`; it has no size, or less, when none of it is. */
export const seenOf = (page: Edges, window: Edges): Edges => ({
  left: Math.max(page.left, window.left),
  top: Math.max(page.top, window.top),
  right: Math.min(page.right, window.right),
  bottom: Math.min(page.bottom, window.bottom),
});

/**
 * Whether what is seen of `page` has room for a signature of this size. One larger than the
 * screen, on a page brought near, has it wherever the page fills the screen.
 */
export function fits(w: number, h: number, page: Edges, window: Edges): boolean {
  const seen = seenOf(page, window);
  const wide = Math.min(w, window.right - window.left) - 1;
  const high = Math.min(h, window.bottom - window.top) - 1;
  return seen.right - seen.left >= wide && seen.bottom - seen.top >= high;
}

/**
 * The room of a signature of this size: what is `seen` of its page. One larger than that reaches
 * beyond it on both sides, but never beyond the page.
 */
export function roomFor(w: number, h: number, seen: Edges, page: Edges): Edges {
  const wide = w > seen.right - seen.left;
  const high = h > seen.bottom - seen.top;
  return {
    left: wide ? Math.max(page.left, seen.right - w) : seen.left,
    right: wide ? Math.min(page.right, seen.left + w) : seen.right,
    top: high ? Math.max(page.top, seen.bottom - h) : seen.top,
    bottom: high ? Math.min(page.bottom, seen.top + h) : seen.bottom,
  };
}

/** `spot` brought inside `room`, no wider than it and no higher. */
export function inside(spot: Spot, ratio: number, room: Edges): Spot {
  const w = Math.min(spot.w, room.right - room.left, (room.bottom - room.top) / ratio);
  const h = w * ratio;
  return {
    w,
    x: clamp(spot.x, room.left + w / 2, room.right - w / 2),
    y: clamp(spot.y, room.top + h / 2, room.bottom - h / 2),
  };
}

/** Pulled by its lower right corner to `at`: the upper left one stays, and so does its shape. */
export function pulled(
  from: Spot,
  ratio: number,
  at: { x: number; y: number },
  room: Edges,
  least: number,
): Spot {
  const h = from.w * ratio;
  const left = from.x - from.w / 2;
  const top = from.y - h / 2;
  const along = ((at.x - left) * from.w + (at.y - top) * h) / (from.w * from.w + h * h);
  const most = Math.min(room.right - left, (room.bottom - top) / ratio);
  const w = Math.max(Math.min(least, most), Math.min(most, along * from.w));
  return { w, x: left + w / 2, y: top + (w * ratio) / 2 };
}

export const spotOf = (place: Place, page: Edges): Spot => ({
  x: page.left + place.x * (page.right - page.left),
  y: page.top + place.y * (page.bottom - page.top),
  w: place.w * (page.right - page.left),
});

export const placeOf = (spot: Spot, index: number, page: Edges): Place => ({
  page: index,
  x: (spot.x - page.left) / (page.right - page.left),
  y: (spot.y - page.top) / (page.bottom - page.top),
  w: spot.w / (page.right - page.left),
});
